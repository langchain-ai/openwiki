---
"openwiki": patch
---

Retry atomic file renames on Windows when a brief file lock causes `EPERM` or `EBUSY`, so generation can finish without skipping a page or interrupting the run.
