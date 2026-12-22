---
"openwiki": patch
---

Count tool-call arguments once when estimating worker prompt size, so `OPENWIKI_MAX_INPUT_TOKENS` no longer cuts earlier tool results too soon on Anthropic and Gemini runs.
