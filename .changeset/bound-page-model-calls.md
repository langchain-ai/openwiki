---
"openwiki": patch
---

Skip duplicate searches and reads by native page workers. If a worker spends half its budget without writing, disable broad searches and then restrict the final quarter to writing, editing, inspecting Claims, and submitting the page. Limit each attempt to 100 model calls by default, configurable with `OPENWIKI_MAX_PAGE_MODEL_CALLS`.
