---
"openwiki": patch
---

Check repository-mode writes, edits, deletes and uploads against the path they really touch, so a symlink under `openwiki/` (or `openwiki/` itself being a symlink) can no longer redirect them to `.git/`, workflow files or other source files. Hard-linked files and `.git` path components are refused, and Claims paths are matched case-insensitively the way APFS matches names.
