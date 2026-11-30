---
"openwiki": patch
---

fix: skip symlinks when reading repository control files to prevent path traversal via planted symlinks in INSTRUCTIONS.md, .openwikiignore, or .last-update.json
