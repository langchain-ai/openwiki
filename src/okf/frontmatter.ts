import type { BackendProtocolV2 } from "deepagents";
import { parse, stringify } from "yaml";

/**
 * OKF fields that, when present, must be non-empty string values. `timestamp`
 * is the v0.1 field that `generated.at` replaced; it stays tolerated because
 * consumers may fall back to it on v0.1 pages (SPEC Appendix B.1).
 */
const OKF_STRING_FIELDS = [
  "type",
  "title",
  "description",
  "resource",
  "timestamp",
];

const OKF_OPTIONAL_STRING_FIELDS = [
  "description",
  "resource",
  "timestamp",
] as const;

/**
 * Lifecycle states OKF v0.3 §5.4 treats as current knowledge. `deprecated` and
 * any value outside the defined vocabulary are not current.
 */
const OKF_CURRENT_STATUS_VALUES = ["draft", "stable"];

/**
 * Matches the RFC 3339 `date-time` form OKF accepts for timestamp-valued keys,
 * including its case-insensitive `T` and `Z`. A trailing `Z` or numeric offset
 * is mandatory so freshness comparisons never depend on a consumer's local
 * timezone.
 */
const ISO_DATETIME_WITH_OFFSET =
  /^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:[Zz]|[+-](\d{2}):(\d{2}))$/u;

/**
 * Matches the date-only `YYYY-MM-DD` form OKF v0.3 §5 also accepts for
 * timestamp-valued keys, meaning the start of that day in UTC.
 */
const ISO_FULL_DATE = /^(\d{4})-(\d{2})-(\d{2})$/u;

/**
 * Extension field flagging front matter OpenWiki derived deterministically.
 */
export const OPENWIKI_GENERATED_FIELD = "openwiki_generated";

/**
 * Extension field marking a page whose translation is still owed, carrying the
 * BCP-47 target language (for example `"zh-CN"`). Written and cleared only by the
 * translation middleware; the deterministic OKF pass merely preserves it.
 */
export const OPENWIKI_TRANSLATION_PENDING_FIELD =
  "openwiki_translation_pending";

/**
 * Matches a leading YAML front-matter block and captures its inner text.
 */
const FRONTMATTER_BLOCK = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u;

/**
 * Minimal OKF fields OpenWiki can derive from a page body. Only `type` (the sole
 * required OKF field) and a `title` are derived; the optional `description` is
 * left for the agent to supply, since a code-guessed one is usually poor.
 */
interface DerivedFrontmatter {
  /**
   * Concept title from the first H1, falling back to the filename.
   */
  title: string;

  /**
   * OKF concept type; defaults to "Reference" for derived pages.
   */
  type: string;
}

/**
 * A single structured problem found while validating front matter.
 */
export interface FrontmatterIssue {
  /**
   * Stable machine-readable issue code.
   */
  code: string;

  /**
   * 1-based line number the issue points at, when known.
   */
  line?: number;

  /**
   * Human-readable explanation of the problem.
   */
  message: string;
}

/**
 * Result of validating a Markdown file's OKF front matter.
 */
export type FrontmatterValidation =
  { valid: true } | { valid: false; issues: FrontmatterIssue[] };

/** Result of deterministically repairing one Markdown concept in memory. */
export interface FrontmatterRepair {
  /** Whether the returned Markdown differs from the input. */
  changed: boolean;

  /** Repaired Markdown, including the original authored body. */
  content: string;
}

/** Result of repairing and re-validating one persisted Markdown concept. */
export interface PersistedFrontmatterRepair {
  /** Whether a repaired version was written. */
  changed: boolean;

  /** Validation of the final bytes that could be read from storage. */
  validation: FrontmatterValidation;
}

/**
 * Parses and validates OKF front matter while tolerating producer extensions.
 */
export function validateOkfFrontmatter(content: string): FrontmatterValidation {
  const lines = content.split(/\r?\n/u);
  if (lines[0] !== "---") {
    return invalid(
      "missing_opening_delimiter",
      "File must begin with `---`.",
      1,
    );
  }

  const closingLine = lines.indexOf("---", 1);
  if (closingLine === -1) {
    return invalid(
      "missing_closing_delimiter",
      "Opening front matter has no closing `---` delimiter.",
    );
  }

  let fields: unknown;
  try {
    fields = parse(`\n${lines.slice(1, closingLine).join("\n")}`, {
      maxAliasCount: 100,
      schema: "core",
      uniqueKeys: true,
    }) as unknown;
  } catch (error) {
    return invalid("invalid_yaml", errorMessage(error));
  }
  if (!isRecord(fields)) {
    return invalid("invalid_yaml_root", "Front matter must be a YAML mapping.");
  }

  const issues: FrontmatterIssue[] = [];

  if (!Object.hasOwn(fields, "type")) {
    issues.push(issue("missing_type", "Required field `type` is missing."));
  }
  for (const field of OKF_STRING_FIELDS) {
    if (
      Object.hasOwn(fields, field) &&
      (typeof fields[field] !== "string" || !fields[field].trim())
    ) {
      issues.push(
        issue(
          `invalid_${field}`,
          `Field \`${field}\` must be a non-empty string.`,
        ),
      );
    }
  }
  if (
    Object.hasOwn(fields, "tags") &&
    (!Array.isArray(fields.tags) ||
      fields.tags.some((tag) => typeof tag !== "string" || !tag.trim()))
  ) {
    issues.push(
      issue(
        "invalid_tags",
        "Field `tags` must be a YAML list of non-empty strings.",
      ),
    );
  }
  validateTrustFamilies(fields, issues);

  return issues.length === 0 ? { valid: true } : { issues, valid: false };
}

/**
 * Validates the optional OKF v0.3 provenance, trust, and lifecycle families
 * (SPEC §5) when present. Only the shape OKF specifies is checked; extra keys
 * inside entries stay tolerated so producer extensions survive round trips.
 */
function validateTrustFamilies(
  fields: Record<string, unknown>,
  issues: FrontmatterIssue[],
): void {
  if (Object.hasOwn(fields, "generated") && !isActorEvent(fields.generated)) {
    issues.push(
      issue(
        "invalid_generated",
        "Field `generated` must be a mapping with a non-empty string `by` (actor) and an optional `at` timestamp: an ISO 8601 datetime with an explicit UTC offset or a `YYYY-MM-DD` date.",
      ),
    );
  }
  if (Object.hasOwn(fields, "verified")) {
    // §5.2: a single verifier may be a bare mapping; read it as a one-element list.
    const events = Array.isArray(fields.verified)
      ? fields.verified
      : [fields.verified];
    if (!events.every(isActorEvent)) {
      issues.push(
        issue(
          "invalid_verified",
          "Field `verified` must be a `{by, at}` mapping or a YAML list of them, each with a non-empty string `by` (actor) and any `at` value as a timestamp: an ISO 8601 datetime with an explicit UTC offset or a `YYYY-MM-DD` date.",
        ),
      );
    }
  }
  if (
    Object.hasOwn(fields, "sources") &&
    (!Array.isArray(fields.sources) ||
      fields.sources.some(
        (entry) => !isRecord(entry) || !isNonEmptyString(entry.resource),
      ))
  ) {
    issues.push(
      issue(
        "invalid_sources",
        "Field `sources` must be a YAML list of mappings, each with a non-empty string `resource`.",
      ),
    );
  }
  // §11.2 rule 4: a status outside the vocabulary is kept; readers treat it as
  // not current through isCurrentOkfStatus.
  if (Object.hasOwn(fields, "status") && isAbsentEquivalent(fields.status)) {
    issues.push(
      issue(
        "invalid_status",
        "Field `status` must not be null, blank, or an empty list; omit it to mean `stable`.",
      ),
    );
  }
  if (
    Object.hasOwn(fields, "stale_after") &&
    !isOkfTimestamp(fields.stale_after)
  ) {
    issues.push(
      issue(
        "invalid_stale_after",
        "Field `stale_after` must be an ISO 8601 datetime with an explicit UTC offset or a `YYYY-MM-DD` date.",
      ),
    );
  }
}

/**
 * Reports whether a concept's `status` leaves it current (OKF §5.4). An absent,
 * null, blank, or empty-list value means `stable` (§11.2 rule 1); any value
 * outside `draft` and `stable`, including an unrecognized one, marks the
 * concept as not current.
 *
 * @param value - Parsed `status` front-matter value.
 * @returns Whether consumers filtering to current knowledge keep the concept.
 */
export function isCurrentOkfStatus(value: unknown): boolean {
  return (
    value === undefined ||
    isAbsentEquivalent(value) ||
    (typeof value === "string" && OKF_CURRENT_STATUS_VALUES.includes(value))
  );
}

/**
 * Reports whether a value means the same as an absent key under OKF §11.2
 * rule 1: null, a blank string, or an empty list. Repair removes exactly these
 * `status` values, so it never changes what {@link isCurrentOkfStatus} reports.
 */
function isAbsentEquivalent(value: unknown): boolean {
  return (
    value === null ||
    (typeof value === "string" && value.trim() === "") ||
    (Array.isArray(value) && value.length === 0)
  );
}

/**
 * Narrows a value to an OKF `{by, at}` event (SPEC §5.2): a mapping whose `by`
 * is a non-empty actor string and whose `at`, when present, is an OKF
 * timestamp. `at` stays optional on `verified` events too: §11.2 rule 3 lets
 * consumers ignore such an event, which is no reason for repair to delete it.
 */
function isActorEvent(value: unknown): boolean {
  return (
    isRecord(value) &&
    isNonEmptyString(value.by) &&
    (!Object.hasOwn(value, "at") || isOkfTimestamp(value.at))
  );
}

/**
 * Reports whether a value is an OKF v0.3 timestamp (SPEC §5): an RFC 3339
 * datetime with an explicit UTC offset, or a `YYYY-MM-DD` date.
 */
function isOkfTimestamp(value: unknown): value is string {
  return (
    typeof value === "string" &&
    (isIsoDateTimeWithOffset(value) || isIsoFullDate(value))
  );
}

/**
 * Validates a `YYYY-MM-DD` date with real calendar components.
 */
function isIsoFullDate(value: string): boolean {
  const match = ISO_FULL_DATE.exec(value);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return (
    month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month)
  );
}

/**
 * Validates an RFC 3339 datetime with a required UTC offset and real calendar
 * components rather than accepting regex-shaped but impossible timestamps.
 */
function isIsoDateTimeWithOffset(value: string): boolean {
  const match = ISO_DATETIME_WITH_OFFSET.exec(value);
  if (!match) return false;

  const [, yearText, monthText, dayText, hourText, minuteText, secondText] =
    match;
  const offsetHourText = match[7];
  const offsetMinuteText = match[8];
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  const offsetHour = offsetHourText === undefined ? 0 : Number(offsetHourText);
  const offsetMinute =
    offsetMinuteText === undefined ? 0 : Number(offsetMinuteText);

  return (
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= daysInMonth(year, month) &&
    hour <= 23 &&
    minute <= 59 &&
    // RFC 3339 allows second 60 for a leap second.
    second <= 60 &&
    offsetHour <= 23 &&
    offsetMinute <= 59
  );
}

/** Returns the number of days in one Gregorian calendar month. */
function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    return leap ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/**
 * Reports whether a value is a non-empty, non-blank string.
 */
function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

/**
 * Reads a persisted Markdown file and validates its final front matter.
 */
export async function validatePersistedFile(
  backend: BackendProtocolV2,
  filePath: string,
): Promise<FrontmatterValidation> {
  let read;
  try {
    read = await backend.readRaw(filePath);
  } catch (error) {
    return invalid(
      "file_read_failed",
      `Could not read the final Markdown text: ${errorMessage(error)}.`,
    );
  }
  const content = read.data?.content;
  if (read.error || content === undefined || content instanceof Uint8Array) {
    return invalid(
      "file_read_failed",
      `Could not read the final Markdown text: ${read.error ?? "no text data"}.`,
    );
  }
  return validateOkfFrontmatter(
    Array.isArray(content) ? content.join("\n") : content,
  );
}

/**
 * Repairs recognized OKF metadata, persists it only when necessary, and proves
 * the final stored bytes. Read and write failures are returned as structured
 * validation issues because callers choose whether storage is a fatal boundary.
 */
export async function repairPersistedFile(
  backend: BackendProtocolV2,
  filePath: string,
  conceptType: string = "Reference",
): Promise<PersistedFrontmatterRepair> {
  let read;
  try {
    read = await backend.readRaw(filePath);
  } catch (error) {
    return {
      changed: false,
      validation: invalid(
        "file_read_failed",
        `Could not read the final Markdown text: ${errorMessage(error)}.`,
      ),
    };
  }
  const stored = read.data?.content;
  if (read.error || stored === undefined || stored instanceof Uint8Array) {
    return {
      changed: false,
      validation: invalid(
        "file_read_failed",
        `Could not read the final Markdown text: ${read.error ?? "no text data"}.`,
      ),
    };
  }

  const content = Array.isArray(stored) ? stored.join("\n") : stored;
  const repaired = repairOkfFrontmatter(content, filePath, conceptType);
  if (!repaired.changed) {
    return { changed: false, validation: validateOkfFrontmatter(content) };
  }

  let write;
  try {
    write = await backend.write(filePath, repaired.content);
  } catch (error) {
    return {
      changed: false,
      validation: invalid(
        "file_write_failed",
        `Could not persist repaired Markdown text: ${errorMessage(error)}.`,
      ),
    };
  }
  if (write.error) {
    return {
      changed: false,
      validation: invalid(
        "file_write_failed",
        `Could not persist repaired Markdown text: ${write.error}.`,
      ),
    };
  }

  return {
    changed: true,
    validation: await validatePersistedFile(backend, filePath),
  };
}

/**
 * Creates a failed validation result containing one issue.
 */
function invalid(
  code: string,
  message: string,
  line?: number,
): FrontmatterValidation {
  return { issues: [issue(code, message, line)], valid: false };
}

/**
 * Creates a structured front-matter validation issue.
 */
function issue(code: string, message: string, line?: number): FrontmatterIssue {
  return { code, ...(line ? { line } : {}), message };
}

/**
 * Narrows an unknown value to a non-array object record.
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Converts an unknown thrown value into a readable message.
 */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Splits a Markdown document into its leading front-matter block and body.
 */
export function splitFrontmatter(content: string): {
  block?: string;
  body: string;
} {
  const match = FRONTMATTER_BLOCK.exec(content);
  if (!match) return { body: content };
  return { block: match[1], body: content.slice(match[0].length) };
}

/**
 * Parses the front-matter block into a field map, or undefined if unusable.
 */
export function parseFrontmatterFields(
  content: string,
): Record<string, unknown> | undefined {
  const { block } = splitFrontmatter(content);
  if (block === undefined) return undefined;

  let fields: unknown;
  try {
    fields = parse(`\n${block}`, {
      maxAliasCount: 100,
      schema: "core",
      uniqueKeys: true,
    }) as unknown;
  } catch {
    return undefined;
  }
  return fields !== null && typeof fields === "object" && !Array.isArray(fields)
    ? (fields as Record<string, unknown>)
    : undefined;
}

/**
 * Reads a single front-matter field's string value, or undefined when the field
 * is absent, the block is unparseable, or the value is not a string.
 */
export function readFrontmatterField(
  content: string,
  key: string,
): string | undefined {
  const value = parseFrontmatterFields(content)?.[key];
  return typeof value === "string" ? value : undefined;
}

/**
 * Sets or replaces a single scalar field in a page's front matter, preserving
 * every other line byte-for-byte.
 *
 * This deliberately edits the raw block rather than parsing and re-rendering,
 * because {@link renderFrontmatter} only knows a fixed set of fields and would
 * drop producer extensions on a round trip. When the page has no front-matter
 * block, a minimal one holding just this field is prepended. The value is
 * JSON-quoted so colons and other YAML-significant characters stay safe.
 */
export function setFrontmatterField(
  content: string,
  key: string,
  value: string,
): string {
  const line = `${key}: ${JSON.stringify(value)}`;
  return replaceFrontmatterFieldBlock(content, key, [line]);
}

/**
 * Stamps the code-owned OKF `generated` provenance event on a page (SPEC §5.2),
 * setting or replacing a `generated: { by, at }` flow mapping and preserving
 * every other front-matter line byte-for-byte.
 *
 * `generated` is a mapping, not a scalar, so it cannot go through
 * {@link setFrontmatterField}. The value is emitted as a single-line flow
 * mapping with JSON-quoted members so an actor or datetime containing a colon
 * stays valid YAML. When the page has no front-matter block, a minimal one
 * holding just this field is prepended.
 *
 * `at` is optional so the same helper can carry a bare `{by}` event; callers
 * that record a run time pass it, and it is emitted only when present.
 */
export function setGeneratedEvent(
  content: string,
  by: string,
  at?: string,
): string {
  const members =
    at === undefined
      ? `by: ${JSON.stringify(by)}`
      : `by: ${JSON.stringify(by)}, at: ${JSON.stringify(at)}`;
  const line = `generated: { ${members} }`;
  return replaceFrontmatterFieldBlock(content, "generated", [line]);
}

/**
 * Sets the OKF `sources` list while preserving every unrelated front-matter
 * line byte-for-byte.
 *
 * Only the `sources` field is rendered through YAML. This lets deterministic
 * producers safely write nested source mappings without normalizing the rest
 * of a producer-authored front-matter block. An empty list removes the field.
 *
 * @param content - Complete Markdown concept.
 * @param sources - Complete replacement source mappings.
 * @returns Markdown with the requested OKF provenance list.
 */
export function setOkfSources(
  content: string,
  sources: readonly Record<string, unknown>[],
): string {
  if (sources.length === 0) {
    return replaceFrontmatterFieldBlock(content, "sources", []);
  }

  const valueLines = stringify([...sources], { lineWidth: 0 })
    .trimEnd()
    .split("\n")
    .map((line) => `  ${line}`);
  return replaceFrontmatterFieldBlock(content, "sources", [
    "sources:",
    ...valueLines,
  ]);
}

/**
 * Sets the complete OKF `verified` event list while preserving every unrelated
 * front-matter line byte-for-byte. An empty list removes the field.
 *
 * @param content - Complete Markdown concept.
 * @param events - Complete replacement verification-event mappings.
 * @returns Markdown with the requested trust events.
 */
export function setOkfVerified(
  content: string,
  events: readonly Record<string, unknown>[],
): string {
  if (events.length === 0) {
    return replaceFrontmatterFieldBlock(content, "verified", []);
  }

  const valueLines = stringify([...events], { lineWidth: 0 })
    .trimEnd()
    .split("\n")
    .map((line) => `  ${line}`);
  return replaceFrontmatterFieldBlock(content, "verified", [
    "verified:",
    ...valueLines,
  ]);
}

/**
 * Removes a single field from a page's front matter, preserving every other line
 * byte-for-byte, and returns the content unchanged when the field is absent. If
 * the field was the block's only line, the now-empty block is dropped entirely.
 */
export function removeFrontmatterField(content: string, key: string): string {
  return replaceFrontmatterFieldBlock(content, key, []);
}

/**
 * Replaces one complete top-level front-matter field, including indented YAML
 * continuation lines, without re-rendering sibling fields.
 */
function replaceFrontmatterFieldBlock(
  content: string,
  key: string,
  replacement: readonly string[],
): string {
  const { block, body } = splitFrontmatter(content);
  if (block === undefined) {
    if (replacement.length === 0) return content;
    return `---\n${replacement.join("\n")}\n---\n\n${content}`;
  }

  const lines = block.split("\n");
  const start = lines.findIndex((line) => isFieldLine(line, key));
  if (start === -1) {
    if (replacement.length === 0) return content;
    return `---\n${[...lines, ...replacement].join("\n")}\n---\n${body}`;
  }

  const end = findFrontmatterFieldEnd(lines, start);
  const next = [...lines.slice(0, start), ...replacement, ...lines.slice(end)];
  if (next.length === 0) return body.replace(/^\r?\n/u, "");
  return `---\n${next.join("\n")}\n---\n${body}`;
}

/** Renders and replaces one complete structured YAML field. */
function setFrontmatterValue(
  content: string,
  key: string,
  value: unknown,
): string {
  const replacement = stringify({ [key]: value }, { lineWidth: 0 })
    .trimEnd()
    .split("\n");
  return replaceFrontmatterFieldBlock(content, key, replacement);
}

/**
 * Matches a compact block-sequence item written at the parent key's own column,
 * the form PyYAML emits by default. The front-matter root is a mapping, so such a
 * line can only belong to the preceding key's sequence.
 */
const COMPACT_SEQUENCE_ITEM = /^-(?:\s|$)/u;

/**
 * Finds the first line after a top-level YAML field that does not continue it.
 * Continuation lines are blank lines, indented lines, and compact sequence items
 * (`- ` at the parent key's column), which PyYAML writes unindented.
 */
function findFrontmatterFieldEnd(
  lines: readonly string[],
  start: number,
): number {
  let end = start + 1;
  while (
    end < lines.length &&
    (lines[end] === "" ||
      /^\s/u.test(lines[end]) ||
      COMPACT_SEQUENCE_ITEM.test(lines[end]))
  ) {
    end += 1;
  }
  return end;
}

/**
 * Reports whether a raw front-matter line declares the given top-level key.
 */
function isFieldLine(line: string, key: string): boolean {
  return new RegExp(`^${escapeRegExp(key)}\\s*:`, "u").test(line);
}

/**
 * Escapes a string for safe interpolation into a regular expression.
 */
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

/**
 * Returns the text of the first ATX H1 in a body, if any.
 */
function firstHeading(body: string): string | undefined {
  const match = /^#\s+(.+?)\s*$/mu.exec(body);
  return match ? match[1].trim() : undefined;
}

/**
 * Builds a human-readable title from a Markdown filename.
 */
function titleFromFilename(filePath: string): string {
  const base = filePath.replace(/^.*\//u, "").replace(/\.md$/iu, "");
  const spaced = base.replace(/[-_]+/gu, " ").trim();
  return spaced ? spaced.charAt(0).toUpperCase() + spaced.slice(1) : base;
}

/**
 * Derives minimal OKF fields from a page body and its path.
 *
 * `conceptType` is the localized fallback stamped as the `type`; it defaults to
 * English "Reference" for callers that do not localize.
 */
export function deriveMinimalFrontmatter(
  body: string,
  filePath: string,
  conceptType: string = "Reference",
): DerivedFrontmatter {
  return {
    type: conceptType,
    title: firstHeading(body) ?? titleFromFilename(filePath),
  };
}

/**
 * Renders an OKF front-matter block, flagging code-derived metadata.
 */
export function renderFrontmatter(
  fields: DerivedFrontmatter,
  options: { generated: boolean },
): string {
  const lines = [
    `type: ${JSON.stringify(fields.type)}`,
    `title: ${JSON.stringify(fields.title)}`,
  ];
  if (options.generated) lines.push(`${OPENWIKI_GENERATED_FIELD}: true`);
  return `---\n${lines.join("\n")}\n---\n\n`;
}

/**
 * Guarantees a page has valid OKF front matter without destroying good data.
 *
 * Valid pages are left byte-for-byte unchanged. Invalid recognized fields are
 * repaired or removed conservatively; an unusable YAML block falls back to a
 * minimal derived block tagged `openwiki_generated` for later agent review.
 * Producer extensions survive whenever the original YAML mapping is parseable.
 * Never throws. Returns the new content and whether it changed.
 *
 * `conceptType` is the localized fallback used for a repaired page's `type`; it
 * defaults to English "Reference" for callers that do not localize.
 */
export function normalizeConceptContent(
  content: string,
  filePath: string,
  conceptType: string = "Reference",
): { changed: boolean; content: string } {
  return repairOkfFrontmatter(content, filePath, conceptType);
}

/**
 * Deterministically repairs every recognized OKF field while preserving the
 * authored Markdown body and producer extension fields whenever the YAML map
 * remains parseable.
 *
 * Invalid optional scalar fields are removed, except `title`, which is derived
 * from the first H1 or filename. Invalid list families retain only conformant
 * entries. Trust assertions that cannot be proven conformant are removed rather
 * than rewritten into a false assertion. Missing or invalid `type` receives the
 * localized fallback and marks the metadata as derived.
 *
 * A top-level field repeated in the block keeps only its last occurrence, so a
 * duplicate key alone never discards the rest of the mapping.
 *
 * If the YAML mapping itself is unusable, or a raw representation cannot be
 * repaired safely, the deterministic last resort is a minimal valid block. In
 * all cases the returned content passes {@link validateOkfFrontmatter}.
 */
export function repairOkfFrontmatter(
  content: string,
  filePath: string,
  conceptType: string = "Reference",
): FrontmatterRepair {
  if (validateOkfFrontmatter(content).valid) {
    return { changed: false, content };
  }

  const deduplicated = dropDuplicateFrontmatterFields(content);
  if (deduplicated !== content) {
    const repaired = repairOkfFrontmatter(deduplicated, filePath, conceptType);
    return { changed: true, content: repaired.content };
  }

  const fields = parseFrontmatterFields(content);
  const { body } = splitFrontmatter(content);
  const fallbackType = isNonEmptyString(conceptType)
    ? conceptType
    : "Reference";
  const derived = deriveMinimalFrontmatter(body, filePath, fallbackType);
  if (!fields) return rebuildMinimalConcept(content, body, derived);

  let repaired = content;
  const typeWasDerived = !isNonEmptyString(fields.type);
  if (typeWasDerived) {
    repaired = setFrontmatterField(repaired, "type", derived.type);
    repaired = setFrontmatterValue(repaired, OPENWIKI_GENERATED_FIELD, true);
  }
  if (
    (typeWasDerived && !Object.hasOwn(fields, "title")) ||
    (Object.hasOwn(fields, "title") && !isNonEmptyString(fields.title))
  ) {
    repaired = setFrontmatterField(repaired, "title", derived.title);
  }
  for (const field of OKF_OPTIONAL_STRING_FIELDS) {
    if (Object.hasOwn(fields, field) && !isNonEmptyString(fields[field])) {
      repaired = removeFrontmatterField(repaired, field);
    }
  }

  if (Object.hasOwn(fields, "tags")) {
    // §11.2 rule 2: a scalar `tags` value is one tag, never split at commas.
    const tags = Array.isArray(fields.tags)
      ? fields.tags.filter(isNonEmptyString)
      : isNonEmptyString(fields.tags)
        ? [fields.tags]
        : [];
    repaired =
      tags.length > 0
        ? setFrontmatterValue(repaired, "tags", tags)
        : removeFrontmatterField(repaired, "tags");
  }
  if (Object.hasOwn(fields, "generated") && !isActorEvent(fields.generated)) {
    repaired = removeFrontmatterField(repaired, "generated");
  }
  if (Object.hasOwn(fields, "verified")) {
    const candidates = Array.isArray(fields.verified)
      ? fields.verified
      : [fields.verified];
    const events = candidates.filter(
      (event): event is Record<string, unknown> =>
        isRecord(event) && isActorEvent(event),
    );
    repaired = setOkfVerified(repaired, events);
  }
  if (Object.hasOwn(fields, "sources")) {
    // §11.2 rule 2: a single source mapping is read as a one-item list.
    const candidates = Array.isArray(fields.sources)
      ? fields.sources
      : isRecord(fields.sources)
        ? [fields.sources]
        : [];
    const sources = candidates.filter(
      (source): source is Record<string, unknown> =>
        isRecord(source) && isNonEmptyString(source.resource),
    );
    repaired = setOkfSources(repaired, sources);
  }
  if (Object.hasOwn(fields, "status") && isAbsentEquivalent(fields.status)) {
    repaired = removeFrontmatterField(repaired, "status");
  }
  if (
    Object.hasOwn(fields, "stale_after") &&
    !isOkfTimestamp(fields.stale_after)
  ) {
    repaired = removeFrontmatterField(repaired, "stale_after");
  }

  if (validateOkfFrontmatter(repaired).valid) {
    return { changed: repaired !== content, content: repaired };
  }
  return rebuildMinimalConcept(content, body, derived);
}

/**
 * Matches a plain top-level YAML mapping key at the start of a front-matter
 * line and captures its name.
 */
const TOP_LEVEL_FIELD = /^([A-Za-z0-9_][\w.-]*)\s*:/u;

/**
 * Removes every earlier occurrence of a repeated top-level front-matter field,
 * keeping the last one (the value a non-strict YAML parser would read) and
 * preserving every other line byte-for-byte. A duplicate key is easy to get
 * from a Git merge of two runs that each stamped the same field, and it must
 * not make the whole mapping unusable. Returns the content unchanged when no
 * top-level field repeats.
 */
function dropDuplicateFrontmatterFields(content: string): string {
  const { block, body } = splitFrontmatter(content);
  if (block === undefined) return content;

  const lines = block.split("\n");
  const fields: { end: number; key: string; start: number }[] = [];
  for (let index = 0; index < lines.length;) {
    const key = TOP_LEVEL_FIELD.exec(lines[index])?.[1];
    if (key === undefined) {
      index += 1;
      continue;
    }
    const end = findFrontmatterFieldEnd(lines, index);
    fields.push({ end, key, start: index });
    index = end;
  }

  const lastStart = new Map(fields.map((field) => [field.key, field.start]));
  const dropped = new Set<number>();
  for (const field of fields) {
    if (lastStart.get(field.key) === field.start) continue;
    for (let index = field.start; index < field.end; index += 1) {
      dropped.add(index);
    }
  }
  if (dropped.size === 0) return content;

  const kept = lines.filter((_, index) => !dropped.has(index));
  return `---\n${kept.join("\n")}\n---\n${body}`;
}

/** Replaces unusable YAML with the smallest truthful valid OKF block. */
function rebuildMinimalConcept(
  original: string,
  body: string,
  derived: DerivedFrontmatter,
): FrontmatterRepair {
  const rebuilt = `${renderFrontmatter(derived, { generated: true })}${body}`;
  return { changed: rebuilt !== original, content: rebuilt };
}
