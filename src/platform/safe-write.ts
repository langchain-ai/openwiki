import { constants as fsConstants } from "node:fs";
import { randomUUID } from "node:crypto";
import { lstat, mkdir, open, realpath, rm } from "node:fs/promises";
import path from "node:path";
import { renameAtomicFile } from "./atomic-rename.js";
import { isFileNotFoundError } from "./fs-errors.js";

const NOFOLLOW_FLAG = fsConstants.O_NOFOLLOW ?? 0;

function isInsideRoot(canonicalRoot: string, candidate: string): boolean {
  return (
    candidate === canonicalRoot ||
    candidate.startsWith(`${canonicalRoot}${path.sep}`)
  );
}

/**
 * Verifies that `targetPath` stays inside `root` and that no existing component
 * below `root` (including `targetPath` itself) is a symbolic link.
 */
export async function assertNoSymlinkPath(
  root: string,
  targetPath: string,
): Promise<{ canonicalRoot: string; resolvedTarget: string }> {
  const canonicalRoot = await realpath(root);
  const absRoot = path.resolve(root);
  const absTarget = path.resolve(targetPath);

  let rel: string;
  if (isInsideRoot(canonicalRoot, absTarget)) {
    rel = path.relative(canonicalRoot, absTarget);
  } else if (isInsideRoot(absRoot, absTarget)) {
    rel = path.relative(absRoot, absTarget);
  } else {
    throw new Error(`Refusing to access path outside root: ${targetPath}`);
  }

  if (rel === "" || rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(`Refusing to access path outside root: ${targetPath}`);
  }

  const segments = rel.split(path.sep).filter(Boolean);
  let current = canonicalRoot;
  for (let i = 0; i < segments.length; i += 1) {
    current = path.join(current, segments[i]);
    try {
      const entry = await lstat(current);
      if (entry.isSymbolicLink()) {
        throw new Error(`Refusing to follow symbolic link: ${current}`);
      }
      if (i < segments.length - 1 && !entry.isDirectory()) {
        throw new Error(`Expected directory while writing: ${current}`);
      }
    } catch (error) {
      if (isFileNotFoundError(error)) {
        break;
      }
      throw error;
    }
  }

  return {
    canonicalRoot,
    resolvedTarget: path.join(canonicalRoot, ...segments),
  };
}

/**
 * Atomically writes a UTF-8 file inside `root` without following symbolic links.
 * Uses an lstat walk, realpath parent containment check, O_NOFOLLOW temp-file
 * creation, and atomic rename.
 */
export async function writeTextFileSafely(
  root: string,
  targetPath: string,
  content: string,
  options?: { mode?: number },
): Promise<void> {
  const { canonicalRoot, resolvedTarget } = await assertNoSymlinkPath(
    root,
    targetPath,
  );
  const parentDir = path.dirname(resolvedTarget);
  await mkdir(parentDir, { recursive: true });

  const canonicalParent = await realpath(parentDir);
  if (!isInsideRoot(canonicalRoot, canonicalParent)) {
    throw new Error(
      `Refusing to write outside root through symbolic link: ${targetPath}`,
    );
  }

  // Re-verify the destination itself is not a symlink after mkdir.
  try {
    const existing = await lstat(resolvedTarget);
    if (existing.isSymbolicLink()) {
      throw new Error(
        `Refusing to write through symbolic link: ${resolvedTarget}`,
      );
    }
  } catch (error) {
    if (!isFileNotFoundError(error)) {
      throw error;
    }
  }

  const mode = options?.mode ?? 0o644;
  const tempPath = path.join(
    canonicalParent,
    `.${path.basename(resolvedTarget)}.${process.pid}.${randomUUID()}.tmp`,
  );
  const flags =
    fsConstants.O_CREAT |
    fsConstants.O_EXCL |
    fsConstants.O_WRONLY |
    NOFOLLOW_FLAG;

  try {
    const handle = await open(tempPath, flags, mode);
    try {
      await handle.writeFile(content, "utf8");
    } finally {
      await handle.close();
    }
    // Guard against destination symlink race immediately prior to rename.
    try {
      const destStat = await lstat(resolvedTarget);
      if (destStat.isSymbolicLink()) {
        throw new Error(`Refusing to replace symbolic link: ${resolvedTarget}`);
      }
    } catch (error) {
      if (!isFileNotFoundError(error)) {
        throw error;
      }
    }
    await renameAtomicFile(tempPath, resolvedTarget);
  } catch (error) {
    await rm(tempPath, { force: true }).catch(() => undefined);
    throw error;
  }
}
