---
"openwiki": minor
---

Adopt Open Knowledge Format (OKF) v0.3. The bundle-root `index.md` now declares `okf_version: "0.3"` and keeps the keys and values of any existing root front matter, such as `title`, `description`, `license`, and extension keys, when indexes are regenerated. Front-matter repair now keeps date-only (`YYYY-MM-DD`) timestamps, RFC 3339 date-times with a lowercase `t` or `z` or a leap second, and any `status` value outside `draft`, `stable`, and `deprecated`, and normalizes a single `tags` value or `sources` entry to a one-item list. Search treats any `status` value outside `draft`, `stable`, and `deprecated` as not current and excludes it like `deprecated`.
