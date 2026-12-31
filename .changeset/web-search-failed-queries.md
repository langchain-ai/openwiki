---
"openwiki": patch
---

Report failed Tavily searches during web search ingestion. A failed query, for example with an expired API key, is now a warning and stays out of the raw dump, and a run where every query fails is an error instead of a successful ingestion that hands error text to the wiki update.
