---
"openwiki": patch
---

Preserve tool calls when an OpenAI-compatible gateway omits the assistant role or returns it as `null` in non-streaming Chat Completions. Repository workers can now submit plans and pages without forcing streaming on these gateways.
