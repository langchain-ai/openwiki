---
"openwiki": patch
---

The LangSmith connector reads runs through the v2 runs query (`/api/v2/runs/query`) instead of the deprecated `POST /runs/query`, which stops working on LangSmith Cloud on 2027-01-31. When no ingestion window is set it looks back 14 days, since the v2 query would otherwise default to the last 24 hours.
