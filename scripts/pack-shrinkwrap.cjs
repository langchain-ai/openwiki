const { execSync } = require("node:child_process");
const {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { parse } = require("yaml");

const cwd = mkdtempSync(join(tmpdir(), "openwiki-shrinkwrap-"));
try {
  for (const file of [
    "package.json",
    "pnpm-workspace.yaml",
    "pnpm-lock.yaml",
  ]) {
    copyFileSync(file, join(cwd, file));
  }
  const options = { cwd, stdio: ["ignore", 2, 2] };
  execSync(
    "pnpm install --prod --offline --frozen-lockfile --ignore-scripts --node-linker=hoisted",
    options,
  );
  execSync("npm shrinkwrap --offline", options);

  const lock = parse(readFileSync("pnpm-lock.yaml", "utf8"));
  const urls = new Map();
  const tree = execSync(
    "pnpm list --prod --lockfile-only --depth=Infinity --json",
    {
      encoding: "utf8",
    },
  );
  JSON.parse(tree, (_, pkg) => {
    if (pkg?.from) urls.set(`${pkg.from}@${pkg.version}`, pkg.resolved);
    return pkg;
  });
  const shrinkwrap = JSON.parse(
    readFileSync(join(cwd, "npm-shrinkwrap.json"), "utf8"),
  );
  delete shrinkwrap.packages[""].devDependencies;
  const missing = new Set(urls.keys());
  for (const [path, pkg] of Object.entries(shrinkwrap.packages)) {
    if (!path) continue;
    const name = path.split("node_modules/").at(-1);
    const id = `${name}@${pkg.version}`;
    pkg.integrity = lock.packages[id]?.resolution.integrity;
    pkg.resolved = urls.get(id);
    if (
      !pkg.integrity ||
      !pkg.resolved?.startsWith("https://registry.npmjs.org/") ||
      pkg.link
    ) {
      throw new Error(`Expected a locked npm registry package: ${id}`);
    }
    missing.delete(id);
  }
  if (missing.size) {
    throw new Error(
      `Incomplete production shrinkwrap: ${[...missing].join(", ")}`,
    );
  }
  writeFileSync(
    "npm-shrinkwrap.json",
    `${JSON.stringify(shrinkwrap, null, 2)}\n`,
    { flag: "wx" },
  );
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
