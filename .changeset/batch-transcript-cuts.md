---
"openwiki": patch
---

Cut an over-budget worker transcript down to half of `OPENWIKI_MAX_INPUT_TOKENS` in one round, so the following turns resend the same prompt and reuse the provider's prompt cache instead of missing it on nearly every turn.
