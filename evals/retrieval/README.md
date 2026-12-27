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

## Chinese question headings

Run this separate suite to measure how often a generic question heading
outranks evidence. It leaves the 570-query suite and 18 issue probes intact.

```sh
node --import tsx evals/retrieval/run.mjs --split headings --out /tmp/headings.json
node --import tsx evals/retrieval/run.mjs --split headings --reverse
```

The 30 Chinese questions run in four environments. Each adds the same nine
notes with identical bodies, filenames and page titles. Only their section
headings change.

| Form    | Competing headings                                                            |
| ------- | ----------------------------------------------------------------------------- |
| neutral | Short topic labels                                                            |
| bare    | Standalone question words such as 为什么                                      |
| long    | Full headings with question words at the start, in the middle or near the end |
| mixed   | Seven long headings and two standalone words                                  |

The mixed layout follows [the contributor's observation](https://github.com/langchain-ai/openwiki/issues/1280#issuecomment-8087933815).
The fixtures are authored examples, not the contributor's Qwen Code sample.
An additional ten control queries search a separate FAQ where question
headings or names such as 十万个为什么 are the correct evidence.
Two more groups each have their own page and six new questions. The
`topic` group tests unrelated long headings that share the interrogative
or part of the phrase. The `faq` group covers genuine question headings,
an implicit subject, a literal name and quoted or ambiguous queries.

Compare `report.forms` across environments. For each `task`, compare the
ordered references and evidence in `rows`. The headings suite adds `firstHit`
for a supporting section at rank one. `complete5` requires **all** supporting
sections in the first five. Check the controls separately to catch losses
from filtering question words. Check individual ranks too. A valid answer
can slip from second to fifth without changing either headline metric.
There are 142 runs across 52 tasks, so the
overall macro score gives each original question the same weight as one
control. A ranking miss is a measurement, not a broken fixture.

## Chinese question regressions

Run the six isolated scenarios in both section orders. Each uses four
phrasings. The 24 runs include literal names, single-character topics,
a setup question competing with troubleshooting, and two variants of
a cancellation FAQ. Each answer must rank first. The runner writes the
requested JSON before checking ranks so failures can be inspected.

```sh
node --import tsx evals/retrieval/run.mjs --split questions --out /tmp/questions.json
node --import tsx evals/retrieval/run.mjs --split questions --reverse
```

Four additional questions target two real design sections in a local
[Qwen Code checkout](https://github.com/QwenLM/qwen-code/tree/165a77199976d1eaa028bc61650bb60abc80550e).
This optional check needs the listed revision and reads only the files
named in `qwen-files.txt`. The list fixes the order of the 170 documents
in the second distractor sample. The script checks their combined digest,
adds the same five Chinese fixture pages, reads the expected sections and
compares their ranks with eafcc25. It also checks that the default result
list is the prefix of the first twenty hits.

```sh
node --import tsx evals/retrieval/qwen.mjs /path/to/qwen-code
```

Keep these targeted regressions separate from the general benchmark.
They were selected to reproduce failures and cannot estimate their frequency.

## Chinese question context

Two opt-in splits cover cases where a partial topic match or page title can
promote the wrong section. Run both section orders. Each run writes its JSON
before reporting ranking failures. A nonzero exit on a known failing snapshot
is expected. Keep the original `questions` checks as a separate regression gate.

```sh
node --import tsx evals/retrieval/run.mjs --split context --out /tmp/context.json
node --import tsx evals/retrieval/run.mjs --split context --reverse --out /tmp/context-reverse.json
node --import tsx evals/retrieval/run.mjs --split context-mixed --out /tmp/context-mixed.json
node --import tsx evals/retrieval/run.mjs --split context-mixed --reverse --out /tmp/context-mixed-reverse.json
```

- `context` requires rank one on 17 phrasings across six isolated scenarios.
  These include five competing titles that share a question fragment, different
  services that all handle orders, and a backup FAQ whose shared
  title fits the query even when its individual sections do not.
- `context-mixed` adds a competing page to each of eight scenarios, including
  two cancellation FAQs from `questions`. Its 19 queries require a top-five
  hit. The extra page can change term frequencies and the relevance of other
  sections. Inspect individual ranks before accepting a change.
- Both splits read every section and compare the default references with the
  prefix of a 20-result search. `rows[].rank20` gives the one-based rank of
  the expected section or `null` if the section is missing from those results.

The optional real-document check uses the same Qwen Code revision as above.
It covers five phrasings targeting three sections, including two short headings
that rely on their parent page for context. The manifests `qwen-context-2.txt`
and `qwen-context-4.txt` preserve the paths and order of two additional
170-document samples. Each sample has its own digest and temporary wiki.
Run the original four checks as well.

```sh
node --import tsx evals/retrieval/qwen.mjs /path/to/qwen-code --context
```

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
