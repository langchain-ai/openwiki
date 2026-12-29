---
"openwiki": patch
---

Update `@langchain/anthropic` so page workers on Claude Opus 5.6 use the model's real context window. They no longer shorten earlier file writes after 20 messages, which can fail a page with a 400 "bound to a different conversation" error.
