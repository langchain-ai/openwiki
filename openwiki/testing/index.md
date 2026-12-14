# Files

- [Evaluation Systems (LEDGER and DeepSWE)](evals.md) - How LEDGER scores wiki claim health across an evolving Git trace and how the DeepSWE paired harness compares a Codex baseline against an OpenWiki-augmented condition.
- [Testing Guide](overview.md) - How the OpenWiki test suite is laid out, the vitest and ink-testing-library tooling it uses, the pnpm test pipeline, how to scope the narrowest validation that proves a change per subsystem (including the repository-runner parallel-worker and retry-before-skip tests, the composite-backend glob/grep safety and conversation-history offload tests, and the GitLab CI example security test), and where the separate evals/ledger and evals/deepswe evaluation suites live.
