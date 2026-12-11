---
"openwiki": patch
---

Directory-only `.openwikiignore` rules such as `build/` no longer match a nested file that merely shares the directory's name (`src/build`), and a negated directory rule no longer re-includes such a file.
