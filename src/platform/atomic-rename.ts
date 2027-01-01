import { rename } from "node:fs/promises";
import { platform } from "node:os";
import { setTimeout as delay } from "node:timers/promises";

const WINDOWS_RETRY_DELAYS_MS = [10, 20, 40, 80, 160];

/** Retry only the atomic replacement when Windows briefly locks a file. */
export async function renameAtomicFile(
  temporary: string,
  destination: string,
): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(temporary, destination);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code;
      const wait = WINDOWS_RETRY_DELAYS_MS[attempt];
      if (
        platform() !== "win32" ||
        (code !== "EPERM" && code !== "EBUSY") ||
        wait === undefined
      ) {
        throw error;
      }
      await delay(wait);
    }
  }
}
