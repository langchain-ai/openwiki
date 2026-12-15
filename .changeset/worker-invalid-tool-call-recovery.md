---
"openwiki": patch
---

Recover from truncated or malformed tool calls in repository planning and page workers instead of exiting silently before `submit_plan` or `submit_page`, and surface the underlying output-limit or parse failure when retries are exhausted.
