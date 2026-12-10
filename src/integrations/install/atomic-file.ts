import { randomUUID } from "node:crypto";
import { lstat, mkdir, open, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Atomically replaces one UTF-8 text file while preserving existing mode bits.
 *
 * @param filePath - Absolute destination path.
 * @param content - Complete replacement content.
 * @param defaultMode - Mode used when the destination does not yet exist.
 */
export async function writeTextAtomic(
  filePath: string,
  content: string,
  defaultMode: number = 0o644,
): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  const existing = await lstat(filePath).catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return undefined;
    }
    throw error;
  });
  const mode = existing ? existing.mode & 0o777 : defaultMode;
  const temporary = path.join(
    path.dirname(filePath),
    `.${path.basename(filePath)}.${randomUUID()}.tmp`,
  );

  const file = await open(temporary, "wx", mode);
  try {
    try {
      await writeFile(file, content, "utf8");
      // Creation applies the umask to the mode copied from the original file.
      if (existing?.isFile()) await file.chmod(mode);
    } finally {
      await file.close();
    }
    await rename(temporary, filePath);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => undefined);
    throw error;
  }
}
