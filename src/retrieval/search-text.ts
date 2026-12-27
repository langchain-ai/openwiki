/** Local evidence for a single candidate. Page context can corroborate but never supply overlap. */
export interface QuestionEvidence {
  readonly asks: boolean;
  readonly supported: boolean;
  readonly overlap: number;
  readonly namesSubject: boolean;
  readonly connected: boolean;
}

interface QuestionSection {
  readonly heading: string;
  readonly prose: string;
  readonly title: string;
  readonly parentHeading: string;
}

/** The query and every indexed field must use the same token representation. */
export interface SearchPlan {
  readonly kind: "words" | "cjk";
  readonly excerptTerms: readonly string[];
  readonly match: string;
  /** Inspect section evidence separately from the FTS query that retrieves candidates. */
  readonly topic?: {
    readonly match: string;
    readonly inspect: (section: QuestionSection) => QuestionEvidence;
  };
  /** True for a bare interrogative heading without a matching topic in its section. */
  readonly isQuestionOnly?: (heading: string, prose: string) => boolean;
}

const QUESTION_WORDS = /为什么|什么|怎么|如何|哪个/gu;

const STOP_WORDS = new Set(
  "a an and are as at be by can do does for from how i in is it of on or our that the their this to was we what when where which why with your".split(
    " ",
  ),
);

const CJK =
  /[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}ー]+/u;
const CJK_RUNS = new RegExp(CJK.source, "gu");
const CJK_BOUNDARIES = new RegExp(`(${CJK.source})`, "u");
const WORDS = /[\p{L}\p{N}_][\p{L}\p{M}\p{N}_]*/gu;
// Keep combining marks attached to the base letter in both classification
// and tokenization, including the dot introduced when lowercasing İ.
const SINGLE_WORD = new RegExp(`^${WORDS.source}$`, "u");
// Only an entire usage question may use the identifier's section heading.
// A specific feature (e.g. billing) still requires evidence of that feature.
const USAGE_QUERY =
  /^[a-z][a-z0-9]*(?:用法|使用方法|怎么用|如何使用|の使い方|使い方|の使用方法|사용법)$/iu;
const ESCAPE = "\uE000";

function splitIdentifiers(text: string): string {
  return text
    .replace(/([\p{Ll}\d])([\p{Lu}])/gu, "$1 $2")
    .replace(/([\p{Lu}])([\p{Lu}][\p{Ll}])/gu, "$1 $2")
    .replace(/[_./:#-]+/gu, " ");
}

/** Retain both original spellings and searchable camel-case and path components. */
export function normalizeSearchText(text: string): string {
  return `${text} ${splitIdentifiers(text)}`;
}

/** Quote literal terms within the bound FTS5 expression. */
export function quoteTerm(term: string): string {
  return `"${term.replaceAll('"', '""')}"`;
}

// unicode61 splits symbols such as Kangxi radicals away from a bare u/b prefix.
// Encode the entire window as one token. Private-use characters are token
// characters in unicode61, and seven digits distinguish each Unicode scalar.
function windowKey(first: string, second = ""): string {
  const text = first + second;
  if (/^[\p{L}\p{N}]+$/u.test(text)) return (second ? "b" : "u") + text;
  return (
    ESCAPE +
    Array.from(text, (c) => String(c.codePointAt(0)).padStart(7, "0")).join("")
  );
}

/** Index both window sizes, but only query unigrams for single-code-point runs. */
function* windows(run: string, mode: "index" | "query"): Generator<string> {
  let previous = "";
  for (const character of run) {
    if (previous) yield windowKey(previous, character);
    previous = character;
  }
  if (mode === "index" || previous === run) {
    for (const character of run) yield windowKey(character);
  }
}

/** Encode a field without modifying the Markdown used for excerpts and reads. */
export function indexText(raw: string, kind: SearchPlan["kind"]): string {
  const text = raw.normalize("NFC");
  if (kind === "words") {
    // An English query like Redis must also match 使用Redis缓存.
    return normalizeSearchText(text.replace(CJK_RUNS, " $& "));
  }
  const keys: string[] = [];
  const words = text.replace(CJK_RUNS, (run) => {
    for (const key of windows(run, "index")) keys.push(key);
    return " ";
  });
  // Reserve the escape character for generated keys, never for literal input.
  return (
    normalizeSearchText(words.replaceAll(ESCAPE, " ")) + " " + keys.join(" ")
  );
}

function queryTerms(query: string, strict: boolean, budget: number): string[] {
  const originals: string[] = [];
  const aliases: string[] = [];
  for (const part of query.split(CJK_BOUNDARIES)) {
    if (!part) continue;
    if (strict || CJK.test(part)) {
      originals.push(part);
    } else {
      originals.push(...(part.match(WORDS) ?? []));
      aliases.push(...(splitIdentifiers(part).match(WORDS) ?? []));
    }
  }
  // Split before lowercasing: İ expands to i plus a combining mark. Preserve
  // original terms ahead of aliases when a long query reaches its budget.
  const all = [
    ...new Set([...originals, ...aliases].map((term) => term.toLowerCase())),
  ].slice(0, budget);
  // In IT支持 and MySQL缓存, IT is meaningful and My and SQL are not requirements.
  if (strict) return all;
  const meaningful = all.filter((term) => !STOP_WORDS.has(term));
  return meaningful.length ? meaningful : all;
}

function questionTopic(
  query: string,
  word: string,
  keys: ReadonlySet<string>,
): SearchPlan["topic"] {
  // A leading marker may be part of a name. A one-character prefix
  // (表怎么…, 华为什么时候…) has no independent bigram to score.
  const before = query.slice(0, query.indexOf(word));
  const subject = before.match(CJK_RUNS)?.at(-1);
  if (!subject) return;
  const letters = Array.from(subject);
  if (letters.length < 2) return;

  // Only use evidence covered by the original query budget.
  for (const run of [subject, word]) {
    for (const key of windows(run, "query")) {
      if (!keys.has(key)) return;
    }
  }

  // Keep the literal pairs alongside their index keys. Neither the marker nor
  // punctuation may join two runs, and truncated terms cannot add evidence.
  const after = query.slice(before.length + word.length);
  const prefix = admittedPairs(before, keys);
  const suffix = admittedPairs(after, keys);
  const pairs = [...new Set([...prefix, ...suffix])];
  const topicKeys = new Set<string>();
  for (const run of query.replace(word, " ").match(CJK_RUNS) ?? []) {
    for (const key of windows(run, "query")) {
      if (keys.has(key)) topicKeys.add(key);
    }
  }
  const clues = admittedPairs(query, keys).filter(
    (pair) => !word.includes(pair),
  );
  const linked = before.endsWith(subject) ? letters.at(-1) + word : undefined;
  const nearest = letters.slice(-2).join("");

  return {
    match: [...topicKeys].map(quoteTerm).join(" OR "),
    inspect(section) {
      const heading = section.heading.normalize("NFC");
      const prose = section.prose.normalize("NFC");
      const asks = heading.match(QUESTION_WORDS)?.includes(word) ?? false;
      const local = (pair: string) =>
        heading.includes(pair) || prose.includes(pair);
      // Retain linked phrases such as 证明什么. A leading marker can refer
      // to a shorter subject (我的订单为什么… versus 为什么自动取消).
      const direct =
        local(heading.startsWith(word) ? nearest : subject) ||
        (linked !== undefined && local(linked));
      const named = heading.includes(subject);
      // Only an explicit guide heading can compete with FAQ headings on
      // coverage. An incidental phrase in a long body is weaker evidence.
      const namesSubject =
        named || (suffix.length > 0 && prose.includes(subject));
      if (!asks) {
        return {
          asks,
          supported: direct,
          namesSubject,
          connected: false,
          overlap: named
            ? pairs.filter((pair) => heading.includes(pair)).length
            : 0,
        };
      }

      const page = (pair: string) =>
        section.title.includes(pair) || section.parentHeading.includes(pair);
      const namedPage = page(subject);
      const overlap = pairs.filter(local).length;
      // A continuation such as 么读 requires the full subject in the parent.
      // A partial page match needs independent topic evidence in the section.
      const supported =
        direct ||
        (overlap > 0 && prefix.some(page)) ||
        (namedPage && clues.some((pair) => heading.includes(pair)));

      // Do not combine unrelated sentences or count the same pair twice.
      const matched = prefix.filter(local);
      const connects = (text: string) =>
        matched.some(
          (left) =>
            text.includes(left) &&
            suffix.some((right) => right !== left && text.includes(right)),
        );
      const connected = suffix.length
        ? (namedPage && suffix.some((pair) => heading.includes(pair))) ||
          (matched.length > 0 &&
            (connects(heading) ||
              prose.split(/[。！？.!?；;\n]/u).some(connects)))
        : matched.length > 0;
      return {
        asks,
        supported,
        overlap,
        namesSubject: namesSubject || (namedPage && supported),
        connected,
      };
    },
  };
}

/** Preserve only literal pairs represented in the bound FTS query. */
function admittedPairs(text: string, keys: ReadonlySet<string>): string[] {
  const pairs = new Set<string>();
  for (const run of text.match(CJK_RUNS) ?? []) {
    let last = "";
    for (const char of run) {
      if (last && keys.has(windowKey(last, char))) pairs.add(last + char);
      last = char;
    }
  }
  return [...pairs];
}

// Only interpret a single question word inside a longer Chinese question.
// Multiple markers, quoted terms and yes/no questions can refer to the
// word itself (e.g. 如何是什么意思？). Leave those rankings alone.
function questionRanking(
  query: string,
  keys: ReadonlySet<string>,
): Pick<SearchPlan, "isQuestionOnly" | "topic"> {
  if (
    !/^[\p{Script=Han}，,]+[?？]$/u.test(query) ||
    /[吗呢][?？]$/u.test(query)
  )
    return {};
  const words = query.match(QUESTION_WORDS);
  if (words?.length !== 1) return {};
  const word = words[0];
  if (query.slice(0, -1).split(/[，,]/u).includes(word)) return {};

  // Use only windows admitted by the original query budget.
  const nonMarkerKeys = new Set(keys);
  for (const key of windows(word, "query")) nonMarkerKeys.delete(key);
  if (!nonMarkerKeys.size || nonMarkerKeys.size === keys.size) return {};

  return {
    topic: questionTopic(query, word, keys),
    isQuestionOnly(heading, prose) {
      if (heading !== word) return false;
      for (const run of prose.normalize("NFC").match(CJK_RUNS) ?? []) {
        for (const key of windows(run, "index")) {
          if (nonMarkerKeys.has(key)) return false;
        }
      }
      return true;
    },
  };
}

/** Compile one request-local plan, keeping synthetic keys out of the excerpt. */
export function planQuery(input: string, budget: number): SearchPlan {
  const query = input.normalize("NFC");
  const hasCjk = CJK.test(query);
  const strict =
    hasCjk &&
    /[a-z]/i.test(query) &&
    !query.includes("_") &&
    SINGLE_WORD.test(query);
  const excerptTerms = queryTerms(query, strict, budget);
  const words = excerptTerms.filter((term) => !CJK.test(term));
  const joiner = strict ? " AND " : " OR ";
  const clauses = words.map(quoteTerm);

  const allowHeading = strict && budget >= 3 && USAGE_QUERY.test(query);
  let ranking: ReturnType<typeof questionRanking> | undefined;
  if (hasCjk) {
    // A single long run can expand well beyond the pre-tokenization limit.
    const keys = new Set<string>();
    for (const term of excerptTerms) {
      if (!CJK.test(term)) continue;
      for (const key of windows(term, "query")) {
        if (keys.size + words.length + Number(allowHeading) >= budget) break;
        keys.add(key);
      }
    }
    ranking = questionRanking(query, keys);
    if (keys.size) clauses.push(`(${[...keys].map(quoteTerm).join(" OR ")})`);
  }
  const match = clauses.join(joiner);
  return {
    kind: hasCjk ? "cjk" : "words",
    excerptTerms,
    ...ranking,
    match: allowHeading
      ? `(${match}) OR heading: ${quoteTerm(words[0])}`
      : match,
  };
}
