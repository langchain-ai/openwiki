import { lstat, mkdir, readFile } from "node:fs/promises";
import { isFileNotFoundError } from "../platform/fs-errors.js";
import {
  assertNoSymlinkPath,
  writeTextFileSafely,
} from "../platform/safe-write.js";
import path from "node:path";
import { buildGraph, type WikiGraph } from "./graph.js";
import { STATIC_PAGE } from "./page.js";

/** Browser assets emitted alongside the server and copied into static exports. */
export interface VisualizerAssets {
  clientJs: string;
  clientLibJs: string;
  /** Stylesheet served verbatim and copied into static exports. */
  stylesCss: string;
}

/** Inputs for writing a self-contained static visualizer directory. */
export interface StaticVisualizerExportOptions {
  /** Absolute path to the generated wiki that supplies graph data. */
  wikiRoot: string;

  /** Absolute path to the directory receiving the static app. */
  outputDir: string;

  /** Test seam; production callers load the compiled browser modules. */
  assets?: VisualizerAssets;
}

/** Summary of the graph captured by one static export. */
export interface StaticVisualizerExportResult {
  outputDir: string;
  graph: WikiGraph;
}

/** Read the browser assets that ship beside this module in dist. */
export async function loadVisualizerAssets(): Promise<VisualizerAssets> {
  const [clientJs, clientLibJs, stylesCss] = await Promise.all([
    readFile(new URL("./client.js", import.meta.url), "utf8"),
    readFile(new URL("./client-lib.js", import.meta.url), "utf8"),
    readFile(new URL("./styles.css", import.meta.url), "utf8"),
  ]);
  return { clientJs, clientLibJs, stylesCss };
}

/**
 * Write the visualizer as sibling static files. The client reads ./graph.json and
 * never opens an SSE connection, so the output can be hosted without OpenWiki.
 */
export async function exportStaticVisualizer(
  options: StaticVisualizerExportOptions,
): Promise<StaticVisualizerExportResult> {
  const [graph, assets] = await Promise.all([
    buildGraph(options.wikiRoot),
    options.assets ? Promise.resolve(options.assets) : loadVisualizerAssets(),
  ]);

  try {
    const outStat = await lstat(options.outputDir);
    if (outStat.isSymbolicLink()) {
      throw new Error(
        `Refusing to export through symbolic link: ${options.outputDir}`,
      );
    }
  } catch (error) {
    if (!isFileNotFoundError(error)) {
      throw error;
    }
  }
  await mkdir(options.outputDir, { recursive: true });
  const files: ReadonlyArray<readonly [string, string]> = [
    [path.join(options.outputDir, "index.html"), STATIC_PAGE],
    [path.join(options.outputDir, "client.js"), assets.clientJs],
    [path.join(options.outputDir, "client-lib.js"), assets.clientLibJs],
    [path.join(options.outputDir, "styles.css"), assets.stylesCss],
    [
      path.join(options.outputDir, "graph.json"),
      `${JSON.stringify(graph, null, 2)}\n`,
    ],
  ];
  await Promise.all(
    files.map(([filePath]) => assertNoSymlinkPath(options.outputDir, filePath)),
  );
  await Promise.all(
    files.map(([filePath, content]) =>
      writeTextFileSafely(options.outputDir, filePath, content),
    ),
  );

  return { outputDir: options.outputDir, graph };
}
