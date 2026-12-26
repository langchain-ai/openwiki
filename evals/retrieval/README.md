# Multilingual section retrieval

This offline suite asks whether the first five results of `openwiki_search` lead
to the evidence needed for a task. It calls the repository's `searchWiki` and
`readWikiSections` functions directly. It creates isolated Markdown fixtures
and a temporary workspace registry. No API key, generation run, or model is
needed. The [DeepSWE harness](../deepswe/README.md) measures agent task outcomes.
[LEDGER](../ledger/README.md) evaluates factual grounding over time.

## Run

From the repository root with project dependencies installed, run:

```sh
node evals/retrieval/check.mjs
node --import tsx evals/retrieval/run.mjs --split regression
node --import tsx evals/retrieval/run.mjs --split dev --out /tmp/retrieval-dev.json
node --import tsx evals/retrieval/run.mjs --split validation
node --import tsx evals/retrieval/run.mjs --split test
node --import tsx evals/retrieval/run.mjs --split all --reverse
```

The default split is dev. The optional output file contains the report and each
query, expected passages, ranked refs, excerpts, complete reads and metrics.
Choose a new output path to keep an earlier run. Reverse changes section order
within pages. Scores are descriptive. Invalid data, broken refs, unexpected
passages or execution errors fail the run. Never count an error as abstention.

## Corpus and partitions

These are hand-authored miniature wikis based on OpenWiki at
[a4c3d67](https://github.com/langchain-ai/openwiki/tree/a4c3d673659239fa8a77f7022b3bd153d7e712b5).
The source locations in `sources.tsv` refer to that revision. They are provenance
for the dataset and are not passed as query hints. The tool sees only the
localized Markdown and the query. Each language has five pages. Queries with
mixed scripts reuse Chinese or Korean pages.

| Group    | Localized tasks | Answerable queries | Absent queries |
| -------- | --------------: | -----------------: | -------------: |
| Chinese  |              30 |                120 |             10 |
| Korean   |              30 |                120 |             10 |
| English  |              30 |                120 |             10 |
| Japanese |              20 |                 80 |             10 |
| Mixed    |              20 |                 80 |             10 |

There are 30 underlying topic-specific tasks, not 130 independent product
scenarios. Each localized task has a literal cue, keywords, a full question and
a rewrite. Short cues can be ambiguous. Judge them against the intended task
and inspect alternate hits before attributing failures to tokenization.
A task may require two sections. Translations and paraphrases stay together.

| Split      | Topics                        | Queries including negatives |
| ---------- | ----------------------------- | --------------------------: |
| dev        | Search, reading, graph viewer |                         342 |
| validation | Linked workspaces             |                         114 |
| test       | Maintenance                   |                         114 |

All splits search the same pages within a language. The split holds out topics
and queries, not repositories. Keep test out of tuning. The full suite has 570
queries. The standalone regression split adds 18 probes adapted from
[issue 1280](https://github.com/langchain-ai/openwiki/issues/1280) and
[its follow-up examples](https://github.com/langchain-ai/openwiki/issues/1280#issuecomment-8047567429).
Each probe searches an isolated single-section page. This measures recall only.

## Editing fixtures

- `sources.tsv` maps a two-digit task ID to a topic, split and source location.
- Each language row uses `id|heading|passage|literal|keywords|question|rewrite`.
  Append `^second heading|second passage` just before the literal cue for the
  final task in each six-task topic. Both passages are required. Use plain
  alphanumeric headings with spaces so the expected slug is unambiguous.
- `mixed.txt` uses `id|corpus|literal|keywords|question|rewrite`.
- `absent.txt` uses `language group|corpus|split|query`. These queries have
  no supporting passage. Some intentionally share identifiers with the corpus.
- Keep a cue present in its passage or heading. Review the query and the
  complete evidence against the source before adding a case.

## Scoring

Each fact in this version has one designated supporting section. A hit needs
the right page and anchor plus the expected content on read. Duplicates gain
no further credit. Empty results on positive tasks score zero. For positives,
Complete@5 and Complete@2 indicate that all designated passages occur within
the first five or two ranks. Coverage@5 measures the fraction found. RR@5 uses
the first supporting rank. Useful share divides unique supporting hits by
actual result count. For nDCG@5 a sole sufficient section earns grade 3,
each required part of a pair earns 2, and other sections earn 0. Gain is
2 to the power of grade minus 1, discounted by log2(rank + 1). For negatives
only, correctEmpty measures the fraction with no results.

Each metric averages queries per task, tasks per language group, then groups
equally. The form breakdown uses the same weighting. Report counts alongside
macro scores. The issue probes have different group sizes, so use per-group
counts for that split. This suite does not measure model behavior, summary
selection, latency, cross-repository routing or semantic equivalence. It needs
independent language review and real project queries before broad claims.
