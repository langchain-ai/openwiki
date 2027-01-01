import type { BackendProtocolV2, FileInfo } from "deepagents";
import { marked, type Token } from "marked";
import path from "node:path";
import {
  DEFAULT_REPOSITORY_WIKI_DIRECTORY,
  RepositoryWikiPaths,
} from "../repository-wiki/paths.js";
import type { OpenWikiOutputMode } from "./types.js";

/**
 * Unchanged repository wiki policy used by compatibility callers.
 */
const DEFAULT_LINK_VALIDATOR_WIKI_PATHS = new RepositoryWikiPaths(
  DEFAULT_REPOSITORY_WIKI_DIRECTORY,
);

/**
 * Reserved or control files that never carry agent-authored concept links.
 */
const EXCLUDED_FILES = new Set(["index.md", "log.md", "INSTRUCTIONS.md"]);

/**
 * Matches a Markdown inline link, capturing its text and destination. Image
 * links (`![alt](src)`) are rejected by the caller via the preceding `!`.
 */
const MARKDOWN_LINK_PATTERN = /\[([^\]]*)\]\(([^)]+)\)/gu;

/**
 * Matches the opening or closing marker of a fenced code block (three or more
 * backticks or tildes), capturing the marker itself.
 */
const FENCE_PATTERN = /^\s*(`{3,}|~{3,})/u;

/**
 * Matches an inline code span: a backtick run closed by a run of the same
 * length on the same line.
 */
const INLINE_CODE_PATTERN = /(?<!`)(`+)(?!`).*?(?<!`)\1(?!`)/gu;

/**
 * Matches an ATX heading, capturing its hashes and trimmed title source. The
 * title's rendered text feeds anchor-slug generation.
 */
const HEADING_PATTERN = /^(#{1,6})\s+(.+?)\s*#*\s*$/u;

/**
 * Matches a GitHub line anchor (`L10`, `L10-L20`, `L10C2-L20C8`). GitHub
 * resolves these against a file's source lines, not its headings.
 */
const LINE_ANCHOR_PATTERN = /^L\d+(?:C\d+)?(?:-L\d+(?:C\d+)?)?$/u;

/**
 * Matches a previously inserted broken-link stamp line, so stamps can be
 * cleared before each pass and never accumulate across runs.
 */
const BROKEN_LINK_STAMP_PATTERN =
  /^\s*<!--\s*openwiki:\s*broken internal link\b.*?-->\s*$/u;

/**
 * One broken internal link found during a validation pass.
 */
export interface WikiLinkIssue {
  /**
   * The link destination exactly as written in the source Markdown.
   */
  href: string;

  /**
   * 1-based line number of the link within its source file.
   */
  line: number;

  /**
   * Human-readable reason the link is broken (missing file, anchor, etc.).
   */
  message: string;

  /**
   * Wiki-absolute path of the file the broken link was found in.
   */
  sourcePath: string;
}

/**
 * Summary of one internal-link validation pass over a generated wiki.
 */
export interface WikiLinkReport {
  /**
   * How many Markdown files were scanned.
   */
  filesScanned: number;

  /**
   * How many relative internal links were checked.
   */
  linksChecked: number;

  /**
   * How many broken links were found (and stamped).
   */
  issuesFound: number;

  /**
   * Wiki-root-relative paths of files that were rewritten with stamps.
   */
  stampedFiles: string[];
}

/**
 * Converts repository-root Markdown destinations before validating the generated wiki.
 *
 * @param backend - Active generated-wiki filesystem.
 * @param wikiPaths - Actual repository wiki path policy.
 */
export async function normalizeRepositoryWikiLinks(
  backend: BackendProtocolV2,
  wikiPaths: RepositoryWikiPaths = DEFAULT_LINK_VALIDATOR_WIKI_PATHS,
): Promise<void> {
  const pages = await collectMarkdownFiles(backend, wikiPaths.canonicalRoot, {
    includeIndexes: true,
  });
  for (const sourcePath of pages) {
    const original = await readText(backend, sourcePath);
    const normalized = normalizePageLinks(sourcePath, original);
    if (normalized === original) continue;

    const result = await backend.edit(sourcePath, original, normalized);
    if (result.error) {
      throw new Error(`Unable to rewrite ${sourcePath}: ${result.error}`);
    }
  }
}

/** Rewrites only the path, right to left so earlier destination offsets stay valid. */
function normalizePageLinks(sourcePath: string, content: string): string {
  const directory = path.posix.dirname(sourcePath);
  const lines = content.split("\n");
  const links = extractMarkdownLinks(content);
  for (const { href, line, column } of links.reverse()) {
    const text = lines[line - 1];
    const destination = text.slice(column, column + href.length);
    const { path: linkPath } = parseLinkDestination(destination.trim());
    const target = linkPath.replace(/^repo:\/\//u, "/");
    if (!path.posix.isAbsolute(target) || isExternalHref(target)) continue;

    const relative = path.posix.relative(directory, target);
    const replacement = relative
      ? relative + (target.endsWith("/") ? "/" : "")
      : "./";
    const start = column + destination.indexOf(linkPath);
    lines[line - 1] =
      text.slice(0, start) + replacement + text.slice(start + linkPath.length);
  }
  return lines.join("\n");
}

/**
 * Validates relative wiki links and GitHub-style heading anchors after
 * generation, stamping broken links in place instead of failing the run.
 *
 * Each broken link is preceded by an HTML comment so a later update run can
 * find it inline and repair the href. Existing stamps are cleared first, so a
 * fixed link leaves no residual comment.
 *
 * @param backend - Active generated-wiki filesystem.
 * @param outputMode - Current wiki target.
 * @param wikiPaths - Actual repository wiki path policy.
 * @returns Link validation counts and rewritten page paths.
 */
export async function validateWikiInternalLinks(
  backend: BackendProtocolV2,
  outputMode: OpenWikiOutputMode,
  wikiPaths: RepositoryWikiPaths = DEFAULT_LINK_VALIDATOR_WIKI_PATHS,
): Promise<WikiLinkReport> {
  const wikiRoot = outputMode === "local-wiki" ? "/" : wikiPaths.canonicalRoot;
  const report: WikiLinkReport = {
    filesScanned: 0,
    linksChecked: 0,
    issuesFound: 0,
    stampedFiles: [],
  };

  for (const sourcePath of await collectMarkdownFiles(backend, wikiRoot)) {
    report.filesScanned += 1;
    const original = await readText(backend, sourcePath);
    const cleaned = stripBrokenLinkStamps(original);
    const headingAnchors = buildHeadingAnchors(extractHeadings(cleaned));
    const issues: WikiLinkIssue[] = [];

    for (const { href, line } of extractMarkdownLinks(cleaned)) {
      report.linksChecked += 1;
      const issue = await validateLink(
        backend,
        sourcePath,
        href,
        line,
        headingAnchors,
        outputMode,
      );
      if (issue) {
        issues.push(issue);
      }
    }

    report.issuesFound += issues.length;
    const stamped = stampBrokenLinks(cleaned, issues);
    if (stamped === original) {
      continue;
    }

    const result = await backend.edit(sourcePath, original, stamped);
    if (result.error) {
      throw new Error(`Unable to rewrite ${sourcePath}: ${result.error}`);
    }

    report.stampedFiles.push(path.posix.relative(wikiRoot, sourcePath));
  }

  return report;
}

/**
 * Formats link issues into a single actionable diagnostic message.
 */
export function formatWikiLinkIssues(issues: WikiLinkIssue[]): string {
  const lines = issues.map(
    (issue) =>
      `${issue.sourcePath}:${issue.line} [${issue.href}] ${issue.message}`,
  );
  return `OpenWiki internal link validation found broken links:\n${lines.join("\n")}`;
}

/**
 * Builds the HTML comment stamp placed above a broken internal link.
 */
export function formatBrokenLinkStamp(href: string, message: string): string {
  return (
    `<!-- openwiki: broken internal link [${href}] ${message}. ` +
    `Fix the href or restore the target, then delete this comment. -->`
  );
}

/**
 * Removes prior broken-link stamps so revalidation starts from clean content.
 */
export function stripBrokenLinkStamps(content: string): string {
  return content
    .split(/\r?\n/u)
    .filter((line) => !BROKEN_LINK_STAMP_PATTERN.test(line))
    .join("\n");
}

/**
 * Inserts broken-link stamps above each failing link line (bottom-up).
 */
export function stampBrokenLinks(
  content: string,
  issues: WikiLinkIssue[],
): string {
  if (issues.length === 0) {
    return content;
  }

  const lines = content.split(/\r?\n/u);
  const byLine = new Map<number, WikiLinkIssue[]>();
  for (const issue of issues) {
    const group = byLine.get(issue.line) ?? [];
    group.push(issue);
    byLine.set(issue.line, group);
  }

  for (const lineNumber of [...byLine.keys()].sort((a, b) => b - a)) {
    const stamps = (byLine.get(lineNumber) ?? []).map((issue) =>
      formatBrokenLinkStamp(issue.href, issue.message),
    );
    lines.splice(lineNumber - 1, 0, ...stamps);
  }

  return lines.join("\n");
}

/**
 * Validates one link, returning an issue when the target file, directory, or
 * heading anchor cannot be resolved. External links and bare (empty) hrefs are
 * ignored.
 *
 * Targets are checked by existence against the whole repository, not just the
 * wiki subtree: a wiki page may legitimately link out to a repo file (a design
 * doc, source file, etc.), but must not climb above the backend root.
 *
 * In `repository` mode, a root-absolute path below the configured wiki root is
 * flagged outright, before existence is even checked: it happens to resolve
 * against this validator's repo-rooted backend, but no real consumer reads it
 * that way. A coding agent reading the page relative to its own directory,
 * GitHub's Markdown renderer (which treats a leading `/` as relative to the
 * `github.com` domain, not the repository), and local Markdown viewers all
 * fail to follow it. In `local-wiki` mode the backend root already *is* the
 * wiki root, so a root-absolute path there can be the consumer's own
 * intended convention and is left unflagged.
 */
async function validateLink(
  backend: BackendProtocolV2,
  sourcePath: string,
  rawHref: string,
  line: number,
  sourceAnchors: Set<string>,
  outputMode: OpenWikiOutputMode,
): Promise<WikiLinkIssue | null> {
  const href = rawHref.trim();
  if (!href || isExternalHref(href)) {
    return null;
  }

  const { anchor, path: linkPath } = parseLinkDestination(href);
  if (!linkPath) {
    if (!anchor) {
      return null;
    }
    if (!sourceAnchors.has(decodeAnchor(anchor))) {
      return {
        href,
        line,
        message: `heading anchor "${anchor}" does not exist in ${sourcePath}`,
        sourcePath,
      };
    }
    return null;
  }

  if (outputMode === "repository" && linkPath.startsWith("/")) {
    return {
      href,
      line,
      message:
        `link "${linkPath}" is root-absolute, which no real consumer resolves ` +
        "against the repository root (not a coding agent reading the page, " +
        "not GitHub's Markdown renderer, not a local viewer); use a path " +
        "relative to this file instead",
      sourcePath,
    };
  }

  const resolvedPath = resolveRepoLinkPath(sourcePath, linkPath);
  if (resolvedPath === ABOVE_ROOT) {
    const root = outputMode === "repository" ? "repository" : "wiki";
    return {
      href,
      line,
      message: `link "${linkPath}" climbs above the ${root} root`,
      sourcePath,
    };
  }
  if (!resolvedPath) {
    return {
      href,
      line,
      message: `link "${linkPath}" cannot be resolved`,
      sourcePath,
    };
  }

  const isDirectory = resolvedPath.endsWith("/");
  const targetPath = isDirectory
    ? resolvedPath.replace(/\/+$/u, "")
    : resolvedPath;

  if (!(await pathExists(backend, targetPath, isDirectory))) {
    return {
      href,
      line,
      message: isDirectory
        ? `directory "${linkPath}" does not exist`
        : `file "${linkPath}" does not exist`,
      sourcePath,
    };
  }

  // Heading anchors are only validated against Markdown targets. Anchors on
  // directories, and GitHub line anchors (e.g. `#L10` or `#L10-L20`), are out
  // of scope and must not be flagged as broken, even on Markdown targets.
  if (
    !anchor ||
    isDirectory ||
    path.posix.extname(targetPath).toLowerCase() !== ".md" ||
    LINE_ANCHOR_PATTERN.test(anchor)
  ) {
    return null;
  }

  const targetContent = await readText(backend, targetPath);
  const targetAnchors = buildHeadingAnchors(extractHeadings(targetContent));
  if (!targetAnchors.has(decodeAnchor(anchor))) {
    return {
      href,
      line,
      message: `heading anchor "${anchor}" does not exist in "${linkPath}"`,
      sourcePath,
    };
  }

  return null;
}

/**
 * Recursively collects wiki-absolute paths of every non-excluded Markdown
 * file under a directory, skipping dotfiles and reserved control files.
 */
async function collectMarkdownFiles(
  backend: BackendProtocolV2,
  directoryPath: string,
  options: { includeIndexes?: boolean } = {},
): Promise<string[]> {
  const result = await backend.ls(directoryPath);
  if (result.error) {
    return [];
  }

  const files: string[] = [];
  for (const entry of result.files ?? []) {
    const name = entryName(entry);
    if (!name || name.startsWith(".")) {
      continue;
    }

    const entryPath = path.posix.join(directoryPath, name);
    if (entry.is_dir) {
      files.push(...(await collectMarkdownFiles(backend, entryPath, options)));
      continue;
    }

    if (
      path.posix.extname(name).toLowerCase() === ".md" &&
      (!EXCLUDED_FILES.has(name) ||
        (options.includeIndexes && name === "index.md"))
    ) {
      files.push(entryPath);
    }
  }

  return files.sort();
}

/**
 * Splits a document into lines with code blanked out, so link and heading
 * syntax that only appears inside code is never treated as Markdown. Lines of
 * a fenced code block (fences included) become empty strings. Inline code spans
 * can be replaced by spaces of the same length, which keeps line numbers and
 * column positions stable for the image-link check and for stamping. Heading
 * extraction preserves inline code text because it contributes to anchor slugs.
 */
function maskMarkdownCode(content: string, maskInlineCode = true): string[] {
  let fence: { character: string; length: number } | undefined;

  return content.split(/\r?\n/u).map((line) => {
    const marker = FENCE_PATTERN.exec(line)?.[1];
    if (fence) {
      if (
        marker?.[0] === fence.character &&
        marker.length >= fence.length &&
        line.trim() === marker
      ) {
        fence = undefined;
      }
      return "";
    }
    if (marker) {
      fence = { character: marker[0], length: marker.length };
      return "";
    }
    return maskInlineCode
      ? line.replace(INLINE_CODE_PATTERN, (span) => " ".repeat(span.length))
      : line;
  });
}

/**
 * Extracts every inline Markdown link with its 1-based line number, skipping
 * image links and anything inside code.
 */
function extractMarkdownLinks(content: string) {
  const links: Array<{ href: string; line: number; column: number }> = [];
  const lines = maskMarkdownCode(content);

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    for (const match of line.matchAll(MARKDOWN_LINK_PATTERN)) {
      if (match.index !== undefined && line[match.index - 1] === "!") {
        continue;
      }
      links.push({
        href: match[2],
        line: index + 1,
        column: match.index + match[1].length + 3,
      });
    }
  }

  return links;
}

/**
 * Extracts the rendered title text of every ATX heading in a document. Inline
 * Markdown in the title is resolved first, so a heading such as
 * ``## [`createAgent`](../src/agent.ts)`` yields `createAgent`, matching the
 * anchor GitHub derives from the heading's visible text.
 */
function extractHeadings(content: string): string[] {
  const headings: string[] = [];
  for (const line of maskMarkdownCode(content, false)) {
    const match = HEADING_PATTERN.exec(line);
    if (match) {
      headings.push(inlineText(marked.Lexer.lexInline(match[2])));
    }
  }
  return headings;
}

/**
 * Concatenates the visible text of inline Markdown tokens: link and emphasis
 * tokens contribute their inner text, and raw HTML tags are dropped. Mirrors
 * the heading slugger in `src/retrieval/wiki.ts`.
 */
function inlineText(tokens: readonly Token[]): string {
  return tokens
    .map((token) => {
      if (token.type === "html") return "";
      if ("tokens" in token && Array.isArray(token.tokens)) {
        return inlineText(token.tokens);
      }
      if ("text" in token && typeof token.text === "string") {
        return token.text;
      }
      return token.type === "br" ? " " : "";
    })
    .join("");
}

/**
 * Builds the set of GitHub-style anchor slugs a document exposes, appending
 * `-1`, `-2`, ... to duplicate slugs exactly as GitHub does.
 */
function buildHeadingAnchors(headings: string[]): Set<string> {
  const counts = new Map<string, number>();
  const anchors = new Set<string>();

  for (const heading of headings) {
    const base = slugifyHeading(heading);
    if (!base) {
      continue;
    }

    const count = counts.get(base) ?? 0;
    counts.set(base, count + 1);
    anchors.add(count === 0 ? base : `${base}-${count}`);
  }

  return anchors;
}

/**
 * Converts heading text to a GitHub-style anchor slug: lowercased, punctuation
 * removed, each whitespace character replaced by a single hyphen. Unicode
 * letters, numbers, and combining marks are kept (matching GitHub), so anchors
 * on non-English headings resolve correctly.
 *
 * The kept-character class mirrors `github-slugger` exactly: `\p{M}` retains
 * combining marks so a decomposed (NFD) accent like `e` + U+0301 slugs to `é`
 * rather than a bare `e`, matching how GitHub renders the anchor.
 *
 * Whitespace is replaced per-character, not collapsed, because GitHub does the
 * same: stripping punctuation between two words (e.g. `&` in "A & B") leaves
 * two spaces that become two hyphens (`a--b`). Collapsing them would compute
 * `a-b` and falsely flag the valid `#a--b` anchor as broken.
 */
function slugifyHeading(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, "")
    .replace(/\s/gu, "-");
}

/**
 * Splits a link destination into its path and optional `#anchor`, dropping any
 * trailing Markdown link title (e.g. `path "Title"`).
 */
function parseLinkDestination(rawHref: string): {
  anchor?: string;
  path: string;
} {
  const withoutTitle = rawHref.replace(/\s+(["']).*\1\s*$/u, "").trim();
  const hashIndex = withoutTitle.indexOf("#");
  if (hashIndex === -1) {
    return { path: withoutTitle };
  }

  return {
    anchor: withoutTitle.slice(hashIndex + 1),
    path: withoutTitle.slice(0, hashIndex),
  };
}

/**
 * Percent-decodes a heading anchor for comparison against heading slugs. A
 * malformed escape (e.g. `#100%-coverage`) is kept as-is so it fails the
 * membership check and is stamped, rather than throwing a `URIError` that
 * would fail the whole run.
 */
function decodeAnchor(anchor: string): string {
  try {
    return decodeURIComponent(anchor);
  } catch {
    return anchor;
  }
}

const ABOVE_ROOT = Symbol("above root");

/** Resolve relative paths before adding the leading slash so excess `..` segments survive normalization. */
function resolveRepoLinkPath(
  sourcePath: string,
  linkPath: string,
): string | typeof ABOVE_ROOT | null {
  if (path.posix.isAbsolute(linkPath)) {
    return path.posix.normalize(linkPath);
  }
  if (!path.posix.isAbsolute(sourcePath)) {
    return null;
  }

  const directory = path.posix.dirname(sourcePath).slice(1);
  const relative = path.posix.join(directory, linkPath);
  if (relative === ".." || relative.startsWith("../")) {
    return ABOVE_ROOT;
  }
  return path.posix.join("/", relative);
}

/**
 * True when a href points outside the wiki (has a URI scheme or is protocol-
 * relative), so external links are skipped by validation.
 */
function isExternalHref(href: string): boolean {
  return /^(?:[a-z][a-z\d+.-]*:|\/\/)/iu.test(href);
}

/**
 * True when a wiki-absolute path resolves to an existing file or directory on
 * the backend. Any read error is treated as "does not exist".
 */
async function pathExists(
  backend: BackendProtocolV2,
  targetPath: string,
  isDirectory: boolean,
): Promise<boolean> {
  try {
    if (isDirectory) {
      const result = await backend.ls(targetPath);
      return !result.error;
    }

    const result = await backend.readRaw(targetPath);
    return !result.error;
  } catch {
    return false;
  }
}

/**
 * Reads a backend file as text, joining array content into a string and
 * throwing when the file is missing or not text.
 */
async function readText(
  backend: BackendProtocolV2,
  filePath: string,
): Promise<string> {
  const result = await backend.readRaw(filePath);
  if (result.error) {
    throw new Error(`Unable to read ${filePath}: ${result.error}`);
  }

  const content = result.data?.content;
  if (Array.isArray(content)) {
    return content.join("\n");
  }
  if (typeof content === "string") {
    return content;
  }

  throw new Error(`${filePath} is not a text file.`);
}

/**
 * Returns the base file name of a directory entry, tolerating a trailing slash.
 */
function entryName(entry: FileInfo): string {
  return path.posix.basename(entry.path.replace(/\/$/u, ""));
}
