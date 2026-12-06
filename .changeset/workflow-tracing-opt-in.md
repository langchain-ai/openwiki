---
"openwiki": patch
---

Only turn on LangSmith tracing in the generated scheduled-update workflow when tracing is enabled locally, so a repository secret named `LANGSMITH_API_KEY` no longer uploads every run's prompts after tracing was declined.
