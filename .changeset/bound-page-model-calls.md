---
"openwiki": patch
---

Limit each native page worker to 100 model calls per attempt by default and prompt it to write and submit before it runs out. Set `OPENWIKI_MAX_PAGE_MODEL_CALLS` to adjust the limit.
