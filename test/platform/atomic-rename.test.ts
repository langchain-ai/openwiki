import {
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { platform, tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { writeTextAtomic } from "../../src/integrations/install/atomic-file.ts";

vi.mock("node:fs/promises", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs/promises")>();
  return { ...fs, rename: vi.fn(fs.rename) };
});
vi.mock("node:os", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:os")>()),
  platform: vi.fn(() => "win32"),
}));
vi.mock("node:timers/promises", () => ({ setTimeout: vi.fn() }));

let root: string;
let file: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "openwiki-rename-"));
  file = path.join(root, ".last-update.json");
  await writeFile(file, "old");
});

afterEach(async () => {
  vi.resetAllMocks();
  await rm(root, { recursive: true, force: true });
});

function failure(code: string) {
  return Object.assign(new Error(code), { code });
}

test.each(["EPERM", "EBUSY"])(
  "retries the same temporary file after Windows %s",
  async (code) => {
    vi.mocked(rename).mockRejectedValueOnce(failure(code));
    await writeTextAtomic(file, "new");

    const [first, second] = vi.mocked(rename).mock.calls;
    expect(second).toEqual(first);
    expect(delay).toHaveBeenCalledTimes(1);
    expect(await readFile(file, "utf8")).toBe("new");
    expect(await readdir(root)).toEqual([".last-update.json"]);
  },
);

test("a persistent Windows lock preserves the destination and reports the last error", async () => {
  const last = failure("EBUSY");
  vi.mocked(rename)
    .mockRejectedValueOnce(failure("EPERM"))
    .mockRejectedValue(last);
  await expect(writeTextAtomic(file, "new")).rejects.toBe(last);

  expect(vi.mocked(delay).mock.calls.map(([ms]) => ms)).toEqual([
    10, 20, 40, 80, 160,
  ]);
  expect(rename).toHaveBeenCalledTimes(6);
  expect(await readFile(file, "utf8")).toBe("old");
  expect(await readdir(root)).toEqual([".last-update.json"]);
});

test.each([
  ["linux", "EPERM"],
  ["darwin", "EBUSY"],
  ["win32", "ENOENT"],
  ["win32", "EACCES"],
] as const)("fails immediately on %s for %s", async (os, code) => {
  vi.mocked(platform).mockReturnValue(os);
  const error = failure(code);
  vi.mocked(rename).mockRejectedValue(error);
  await expect(writeTextAtomic(file, "new")).rejects.toBe(error);
  expect(rename).toHaveBeenCalledTimes(1);
  expect(delay).not.toHaveBeenCalled();
});
