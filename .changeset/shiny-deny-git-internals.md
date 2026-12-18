---
"openwiki": patch
---

Deny the agent access to Git internals and credential files (.git, .gitconfig, .ssh and friends) so a prompt can't read repository or auth state, including through repository-controlled symlinks that resolve into them or outside the repository root.
