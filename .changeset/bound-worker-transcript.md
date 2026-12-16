---
"openwiki": patch
---

Add `OPENWIKI_MAX_INPUT_TOKENS`, an estimated prompt budget for repository planner and page workers on update and init. When a worker's transcript exceeds it, tool results from earlier turns are cut to their first 2,000 characters, oldest first, until it fits half the budget, so later turns can reuse the provider's prompt cache.
