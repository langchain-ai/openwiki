import { marked, type Token, type Tokens } from "marked";
import { ClaimsStore } from "../claims/brains/code/store.js";
import { normalizeWikiPagePath } from "../claims/brains/code/paths.js";
import {
  isCurrentOkfStatus,
  parseFrontmatterFields,
} from "../okf/frontmatter.js";
import {
  resolveReadableWiki,
  resolveWikiSearchScope,
  type WikiWorkspaceRequired,
  type WikiWorkspaceSummary,
} from "../linking/wiki-workspaces.js";
import { RepositoryWikiPaths } from "../repository-wiki/paths.js";
import {
  indexText,
  normalizeSearchText,
  planQuery,
  quoteTerm,
  type QuestionEvidence,
  type SearchPlan,
} from "./search-text.js";

/**
 * Shared request and response bounds for repository wiki retrieval.
 *
 * The MCP schemas and transport-independent implementation both consume these
 * values so their validation contracts cannot drift.
 */
export const WIKI_RETRIEVAL_LIMITS = Object.freeze({
  /**
   * Maximum number of characters in a search query.
   */
  queryCharacters: 2_000,

  /**
   * Maximum number of source-path hints accepted by one search.
   */
  sourcePathHints: 20,

  /**
   * Maximum number of characters in one source-path hint.
   */
  sourcePathCharacters: 500,

  /**
   * Maximum number of ranked results returned by one search.
   */
  searchResults: 20,

  /**
   * Default number of ranked results returned by one search.
   */
  defaultSearchResults: 5,

  /**
   * Maximum number of characters in one wiki page path.
   */
  pageCharacters: 1_000,

  /**
   * Maximum number of section anchors accepted by one read.
   */
  sectionAnchors: 20,

  /**
   * Maximum number of characters in one section anchor.
   */
  sectionAnchorCharacters: 500,

  /**
   * Maximum number of characters in a compact search excerpt.
   */
  excerptCharacters: 600,

  /**
   * Maximum number of distinct terms retained from one query.
   */
  queryTerms: 64,

  /**
   * Maximum number of characters in one linked wiki identity.
   */
  wikiIdCharacters: 64,

  /**
   * Maximum number of characters in a workspace ID or display name.
   */
  workspaceReferenceCharacters: 80,
});

/** Base alias for headings whose normal slug cannot be read back. */
const FALLBACK_ANCHOR = "section";

/**
 * Search controls shared by direct callers and the MCP adapter.
 */
export interface WikiSearchRequest {
  /**
   * Natural-language repository question, behavior, or concept.
   */
  query: string;

  /**
   * Optional repository-relative source paths used as ranking hints.
   */
  paths?: readonly string[];

  /**
   * Optional bounded result count.
   */
  limit?: number;

  /**
   * Optional explicit workspace ID or unique name overriding automatic scope.
   */
  workspace?: string;
}

/**
 * One compact search hit whose refs can be passed to
 * {@link readWikiSections}.
 */
export interface WikiSearchResult {
  /**
   * Stable result category reserved for future retrieval kinds.
   */
  kind: "section";

  /**
   * Exact page-and-heading references suitable for `openwiki_read`.
   */
  ref: string[];

  /**
   * Compact orientation text rather than the complete section body.
   */
  content: string;

  /**
   * Linked wiki identity to pass to `openwiki_read`.
   *
   * Omitted when the repository is not part of a linked wiki set.
   */
  wiki?: string;
}

/**
 * One wiki identity searched as part of a linked repository set.
 */
export interface WikiSearchIdentity {
  /**
   * Stable identity accepted by `openwiki_read`.
   */
  id: string;

  /**
   * Human-readable repository name.
   */
  name: string;
}

/**
 * Successful model-free repository wiki search response.
 */
export interface WikiSearchResults {
  /**
   * Ranked compact results in descending relevance order.
   */
  results: WikiSearchResult[];

  /**
   * Selected named workspace, omitted for a standalone wiki.
   */
  workspace?: WikiWorkspaceSummary;

  /**
   * Complete linked wiki inventory searched by this call.
   *
   * Omitted for an ordinary unlinked repository.
   */
  wikis?: WikiSearchIdentity[];
}

/**
 * Complete search response, including structured workspace ambiguity.
 */
export type WikiSearchResponse = WikiSearchResults | WikiWorkspaceRequired;

/**
 * Exact section selection from one search result page.
 */
export interface WikiReadRequest {
  /**
   * Repository-relative wiki page returned by search.
   */
  page: string;

  /**
   * Exact heading anchors returned by search, in desired read order.
   */
  sections: readonly string[];

  /**
   * Linked wiki identity returned by search.
   *
   * Omitted to read the repository where retrieval began.
   */
  wiki?: string;

  /**
   * Whether to include the page's recorded provenance.
   *
   * @default false
   */
  includeProvenance?: boolean;
}

/**
 * One recorded OKF source entry exposed alongside a page read.
 */
export interface WikiProvenanceSource {
  /**
   * Optional author-supplied source identifier.
   */
  id?: string;

  /**
   * Source resource recorded in page frontmatter.
   */
  resource: string;
}

/**
 * One recorded evidence resource and version owned by a page Claim.
 */
export interface WikiProvenanceEvidence {
  /**
   * Stable resolver-owned source identity.
   */
  resource: string;

  /**
   * Opaque resolver-owned version observed when the Claim was established.
   */
  version: string;
}

/**
 * One page Claim reduced to its stable identity and recorded evidence.
 */
export interface WikiProvenanceClaim {
  /**
   * Stable OpenWiki-generated claim identifier.
   */
  id: string;

  /**
   * Recorded evidence references for this Claim.
   */
  evidence: WikiProvenanceEvidence[];
}

/**
 * Recorded page-level provenance without a freshness or verification claim.
 */
export interface WikiProvenance {
  /**
   * Existing OKF frontmatter sources in authored order.
   */
  sources: WikiProvenanceSource[];

  /**
   * Claims persisted for this page with their recorded evidence versions.
   */
  claims: WikiProvenanceClaim[];
}

/**
 * One complete Markdown section returned by a wiki read.
 */
export interface WikiReadSection {
  /**
   * Exact normalized heading anchor.
   */
  section: string;

  /**
   * Complete heading and body, including descendant sections.
   */
  content: string;
}

/**
 * Complete selected sections in request order.
 */
export interface WikiReadResponse {
  /**
   * Normalized repository-relative wiki page.
   */
  page: string;

  /**
   * Complete selected sections in the caller's requested order.
   */
  sections: WikiReadSection[];

  /**
   * Recorded page-level provenance when explicitly requested.
   *
   * Omitted by default so an ordinary section read stays compact.
   */
  provenance?: WikiProvenance;

  /**
   * Linked wiki identity that supplied the page.
   *
   * Omitted when the repository is not linked.
   */
  wiki?: string;
}

/**
 * Expected, caller-correctable retrieval failure.
 */
export class WikiRetrievalError extends Error {
  /**
   * Creates a bounded retrieval error safe to return through the host adapter.
   *
   * @param message - Stable correction guidance for the caller.
   */
  constructor(message: string) {
    super(message);
    this.name = "WikiRetrievalError";
  }
}

/**
 * Searchable representation of one authored wiki section.
 */
interface SearchUnit {
  /** Enclosing H1, for disambiguating short FAQ headings only. */
  parentHeading: string;

  /**
   * Exact repository-relative page-and-heading reference.
   */
  ref: string;

  /**
   * Human-readable page title.
   */
  title: string;

  /**
   * Human-readable page description shown in compact results.
   */
  description: string;

  /**
   * Section heading, or an empty string for a page-level fallback.
   */
  heading: string;

  /**
   * Searchable Markdown contained in this section.
   */
  prose: string;

  /**
   * Introduction units match their own prose, not repeated page metadata.
   */
  introductionOnly: boolean;

  /**
   * Searchable page path, tags, and source resources.
   */
  identifiers: string;

  /**
   * Normalized repository source paths used for ranking boosts.
   */
  sourcePaths: string[];

  /**
   * Compact relevant block shown before a full read.
   */
  excerpt: string;

  /**
   * Identity of the repository wiki that supplied this section.
   */
  wiki: string;
}

/**
 * Page-level values shared by every searchable section on one wiki page.
 */
interface SearchPageContext {
  /**
   * Repository-relative wiki page path.
   */
  relativePage: string;

  /**
   * Human-readable page title.
   */
  title: string;

  /**
   * Human-readable page description.
   */
  description: string;

  /**
   * Searchable page path, tags, and source resources.
   */
  identifiers: string;

  /**
   * Normalized repository source paths used for ranking boosts.
   */
  sourcePaths: string[];

  /**
   * Normalized query terms used to choose the compact excerpt.
   */
  terms: readonly string[];
}

/**
 * One parsed Markdown heading and its complete descendant-bounded section.
 */
interface ParsedHeadingSection {
  /** Prose before the first child H2. Absent when this H1 has no H2. */
  introduction?: string;

  /**
   * GitHub-compatible heading anchor, including duplicate suffixes.
   */
  anchor: string;

  /**
   * Markdown heading depth.
   */
  depth: number;

  /**
   * Human-readable heading text.
   */
  heading: string;

  /**
   * Complete raw Markdown for the heading and its descendants.
   */
  raw: string;
}

/**
 * One parsed heading plus its token-array location.
 */
interface LocatedHeading {
  /**
   * GitHub-compatible heading anchor, including duplicate suffixes.
   */
  anchor: string;

  /**
   * Markdown heading depth.
   */
  depth: number;

  /**
   * Human-readable heading text.
   */
  heading: string;

  /**
   * Heading token index in the parsed page body.
   */
  index: number;
}

/**
 * One FTS result row ordered by SQLite's BM25 score.
 */
type RankedSearchRow = {
  /** The section itself connects the subject to the requested action. */
  priority?: number;

  /**
   * One-based row identifier matching the search-unit array.
   */
  rowid: number | bigint;

  /**
   * SQLite BM25 relevance score.
   */
  score: number;
};

/**
 * Searches authored wiki sections with a checkout-local, in-memory FTS index.
 * Search returns compact orientation; exact prose is retrieved separately.
 *
 * @param root - Canonical absolute Git repository root.
 * @param request - Validated query, source hints, and result limit.
 * @returns Ranked compact section references.
 * @throws {WikiRetrievalError} When request values are invalid.
 */
export async function searchWiki(
  root: string,
  request: WikiSearchRequest,
): Promise<WikiSearchResponse> {
  const query = request.query.trim();
  const limit = request.limit ?? WIKI_RETRIEVAL_LIMITS.defaultSearchResults;
  if (!query || query.length > WIKI_RETRIEVAL_LIMITS.queryCharacters) {
    throw new WikiRetrievalError(
      `Use a non-empty search query of at most ${WIKI_RETRIEVAL_LIMITS.queryCharacters} characters.`,
    );
  }
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > WIKI_RETRIEVAL_LIMITS.searchResults
  ) {
    throw new WikiRetrievalError(
      `Search limit must be an integer from 1 to ${WIKI_RETRIEVAL_LIMITS.searchResults}.`,
    );
  }

  const paths = (request.paths ?? []).map(normalizeRepositoryPathHint);
  if (paths.length > WIKI_RETRIEVAL_LIMITS.sourcePathHints) {
    throw new WikiRetrievalError(
      `Search accepts at most ${WIKI_RETRIEVAL_LIMITS.sourcePathHints} source path hints.`,
    );
  }
  if (
    request.workspace !== undefined &&
    (!request.workspace.trim() ||
      request.workspace.length >
        WIKI_RETRIEVAL_LIMITS.workspaceReferenceCharacters)
  ) {
    throw new WikiRetrievalError(
      "Use a valid workspace ID or name returned by openwiki_list_workspaces.",
    );
  }

  const scope = await resolveWikiSearchScope(root, request.workspace?.trim());
  if (scope.status === "workspace_required") return scope;
  const plan = planQuery(query, WIKI_RETRIEVAL_LIMITS.queryTerms);
  if (!plan.match) {
    return scope.workspace
      ? {
          results: [],
          workspace: scope.workspace,
          wikis: scope.wikis.map(wikiIdentity),
        }
      : { results: [] };
  }

  const units: SearchUnit[] = [];
  for (const wiki of scope.wikis) {
    const store = new ClaimsStore(
      wiki.root,
      new RepositoryWikiPaths(wiki.wikiDirectory),
    );
    for (const page of await store.discoverPages()) {
      if (!isRetrievableWikiPage(page)) continue;
      const markdown = await store.readMarkdown(page);
      units.push(...searchUnits(markdown, page, plan.excerptTerms, wiki.id));
    }
  }
  if (!units.length) {
    return scope.workspace
      ? {
          results: [],
          workspace: scope.workspace,
          wikis: scope.wikis.map(wikiIdentity),
        }
      : { results: [] };
  }

  const response = await rankSearchUnits(
    units,
    plan,
    paths,
    limit,
    scope.workspace !== undefined,
  );
  return scope.workspace
    ? {
        ...response,
        workspace: scope.workspace,
        wikis: scope.wikis.map(wikiIdentity),
      }
    : response;
}

/**
 * Ranks searchable wiki sections with a checkout-local FTS5 index.
 *
 * The index lives only for this call, so it cannot outlive the Markdown that
 * produced it. Query terms are normalized words and remain bound SQL data.
 *
 * @param units - Searchable page sections.
 * @param plan - Bound MATCH expression and corresponding field encoding.
 * @param paths - Normalized repository source hints.
 * @param limit - Maximum number of results to return.
 * @param includeWiki - Whether public results need linked wiki identities.
 * @returns Ranked compact section results.
 */
async function rankSearchUnits(
  units: SearchUnit[],
  plan: SearchPlan,
  paths: readonly string[],
  limit: number,
  includeWiki: boolean,
): Promise<WikiSearchResults> {
  const { DatabaseSync } = await import("node:sqlite");
  const database = new DatabaseSync(":memory:");
  try {
    database.exec(
      "CREATE VIRTUAL TABLE units USING fts5(title, description, heading, prose, identifiers, tokenize='porter unicode61')",
    );
    const insert = database.prepare(
      "INSERT INTO units(rowid, title, description, heading, prose, identifiers) VALUES (?, ?, ?, ?, ?, ?)",
    );
    // Flush the FTS segment once per index. Closing this request's private
    // database also rolls back an unfinished transaction if a write fails.
    database.exec("BEGIN");
    units.forEach((unit, index) =>
      insert.run(
        index + 1,
        unit.introductionOnly ? "" : indexText(unit.title, plan.kind),
        unit.introductionOnly ? "" : indexText(unit.description, plan.kind),
        indexText(unit.heading, plan.kind),
        indexText(unit.prose, plan.kind),
        unit.introductionOnly ? "" : indexText(unit.identifiers, plan.kind),
      ),
    );

    database.exec("COMMIT");

    const rank = database.prepare(
      "SELECT rowid, bm25(units, 8, 4, 6, 1, 3) AS score FROM units WHERE units MATCH ?",
    );
    const ranked = rank.all(plan.match) as RankedSearchRow[];
    const questionOnly = new Set<RankedSearchRow>();
    if (plan.isQuestionOnly && !paths.length) {
      const scores = new Map<number | bigint, number>();
      if (plan.topic) {
        for (const row of rank.all(plan.topic.match) as RankedSearchRow[]) {
          scores.set(row.rowid, row.score);
        }
      }
      const candidates = [];
      for (const row of ranked) {
        const unit = units[Number(row.rowid) - 1];
        if (plan.isQuestionOnly(unit.heading, unit.prose)) {
          questionOnly.add(row);
        } else if (plan.topic) {
          candidates.push({
            row,
            subject: scores.get(row.rowid) ?? 0,
            evidence: plan.topic.inspect(unit),
          });
        }
      }
      // A short FAQ may have only the enclosing H1 as subject evidence.
      if (scores.size || candidates.some(({ evidence }) => evidence.supported))
        rankQuestions(candidates);
    }
    // Overlapping CJK windows are correlated. Counting each one as a
    // distinct query word would outrank BM25 and over-reward long runs.
    const coverage = new Map<number, number>();
    if (plan.kind === "words") {
      const matchingRows = database.prepare(
        "SELECT rowid FROM units WHERE units MATCH ?",
      );
      for (const term of plan.excerptTerms) {
        for (const row of matchingRows.all(quoteTerm(term))) {
          const rowid = Number(row.rowid);
          coverage.set(rowid, (coverage.get(rowid) ?? 0) + 1);
        }
      }
    }
    const pathScores = units.map((unit) => pathMatchCount(unit, paths));

    ranked.sort((left, right) => {
      const leftId = Number(left.rowid);
      const rightId = Number(right.rowid);
      return (
        pathScores[rightId - 1] - pathScores[leftId - 1] ||
        (coverage.get(rightId) ?? 0) - (coverage.get(leftId) ?? 0) ||
        (right.priority ?? 0) - (left.priority ?? 0) ||
        left.score - right.score ||
        leftId - rightId
      );
    });

    const ordered = questionOnly.size
      ? balanceQuestionHeadings(ranked, questionOnly)
      : ranked;
    return {
      results: ordered
        .slice(0, limit)
        .map(({ rowid }) =>
          renderSearchResult(units[Number(rowid) - 1], includeWiki),
        ),
    };
  } finally {
    database.close();
  }
}

/**
 * Calibrate the question component only when comparable FAQ headings
 * have supporting context. Keep unrelated question words as fallbacks.
 */
function rankQuestions(
  candidates: readonly {
    row: RankedSearchRow;
    subject: number;
    evidence: QuestionEvidence;
  }[],
): void {
  let headings = 0;
  let supported = false;
  let connected = false;
  let bestQuestion = 0;
  let bestGuide = 0;
  let exactSubject = false;
  for (const { evidence } of candidates) {
    exactSubject ||= evidence.namesSubject;
    if (!evidence.asks) {
      bestGuide = Math.max(bestGuide, evidence.overlap);
      continue;
    }
    headings++;
    supported ||= evidence.supported;
    connected ||= evidence.connected;
    bestQuestion = Math.max(bestQuestion, evidence.overlap);
  }

  const compete = headings > 1 && supported && connected && bestQuestion > 0;
  const best = Math.max(bestQuestion, bestGuide);
  for (const { row, subject, evidence } of candidates) {
    // A shared fragment such as 微信 must not beat a stronger 企业微信 match
    // solely because it occurs in a question heading.
    if (
      compete &&
      bestQuestion >= bestGuide &&
      evidence.connected &&
      (!exactSubject || evidence.namesSubject)
    )
      row.priority = 1;
    const keep =
      compete && evidence.asks
        ? evidence.overlap / best
        : Number(evidence.supported);
    if (keep === 1 || subject === row.score) continue;
    // BM25 is additive. Keep the full topic score, retaining between a
    // quarter and all of the marker and boundary contributions.
    const weight = 0.25 + 0.75 * keep;
    row.score = weight * row.score + (1 - weight) * subject;
  }
}

/**
 * Let one bare question heading through per other hit, in BM25 order.
 * A FAQ may explain the answer without repeating the subject, so preserve
 * the first one near the top and keep any remaining hits as fallbacks.
 */
function balanceQuestionHeadings(
  rows: RankedSearchRow[],
  questionOnly: ReadonlySet<RankedSearchRow>,
): RankedSearchRow[] {
  const ordered: RankedSearchRow[] = [];
  const pending: RankedSearchRow[] = [];
  let released = 0;
  let otherHits = 0;
  for (const row of rows) {
    if (questionOnly.has(row)) {
      pending.push(row);
    } else {
      ordered.push(row);
      otherHits += 1;
    }
    if (released < otherHits && released < pending.length) {
      ordered.push(pending[released]);
      released += 1;
    }
  }
  return ordered.concat(pending.slice(released));
}

/**
 * Renders one ranked unit as a compact progressive-disclosure result.
 *
 * @param unit - Ranked searchable section.
 * @param includeWiki - Whether to expose the supplying linked wiki.
 * @returns Public search result containing a read-compatible reference.
 */
function renderSearchResult(
  unit: SearchUnit,
  includeWiki: boolean,
): WikiSearchResult {
  const heading = unit.heading ? `Section: ${unit.heading}` : "";
  const result: WikiSearchResult = {
    kind: "section",
    ref: [unit.ref],
    content: [unit.title, heading, unit.description, unit.excerpt]
      .filter(Boolean)
      .join("\n"),
  };
  if (includeWiki) result.wiki = unit.wiki;
  return result;
}

/**
 * Reads complete heading sections selected from an `openwiki_search` result.
 *
 * @param root - Canonical absolute Git repository root.
 * @param request - Wiki page and exact heading anchors to read.
 * @returns Complete selected sections in request order.
 * @throws {WikiRetrievalError} When the page or section selection is invalid.
 */
export async function readWikiSections(
  root: string,
  request: WikiReadRequest,
): Promise<WikiReadResponse> {
  if (!request.sections.length) {
    throw new WikiRetrievalError("Provide at least one section anchor.");
  }
  if (request.sections.length > WIKI_RETRIEVAL_LIMITS.sectionAnchors) {
    throw new WikiRetrievalError(
      `Read accepts at most ${WIKI_RETRIEVAL_LIMITS.sectionAnchors} section anchors.`,
    );
  }

  if (
    request.wiki !== undefined &&
    (!request.wiki.trim() ||
      request.wiki.length > WIKI_RETRIEVAL_LIMITS.wikiIdCharacters)
  ) {
    throw new WikiRetrievalError(
      "Use a valid linked wiki ID returned by search.",
    );
  }

  const selectedWiki = await resolveReadableWiki(root, request.wiki?.trim());
  const wikiPaths = new RepositoryWikiPaths(selectedWiki.wikiDirectory);
  const normalizedPage = normalizeRetrievableWikiPage(request.page, wikiPaths);
  const requested = request.sections.map(normalizeSectionAnchor);
  const store = new ClaimsStore(selectedWiki.root, wikiPaths);
  const markdown = await store.readMarkdown(normalizedPage);
  const body = markdownBody(markdown);
  const tokens = marked.lexer(body);
  const available = new Map(
    headingSections(tokens).map((section) => [section.anchor, section.raw]),
  );
  const missing = requested.filter((section) => !available.has(section));
  if (missing.length) {
    throw new WikiRetrievalError(
      `Unknown section${missing.length === 1 ? "" : "s"}: ${missing.join(", ")}`,
    );
  }

  const response: WikiReadResponse = {
    page: normalizedPage.slice(1),
    sections: requested.map((section) => ({
      section,
      content: available.get(section) as string,
    })),
  };
  if (request.includeProvenance) {
    response.provenance = await readPageProvenance(
      store,
      normalizedPage,
      markdown,
    );
  }
  if (request.wiki !== undefined) response.wiki = selectedWiki.id;
  return response;
}

/**
 * Reads recorded page provenance without resolving or re-verifying evidence.
 *
 * The returned source strings and Claim evidence versions describe what the
 * page and its persisted sidecar recorded. They do not assert that the
 * referenced repository bytes still exist or match, nor that a Claim was
 * semantically verified.
 *
 * @param store - Claims store for the selected repository wiki.
 * @param page - Canonical virtual page path below `/openwiki`.
 * @param markdown - Complete page Markdown already read through the store.
 * @returns Existing frontmatter sources and persisted Claim evidence.
 */
async function readPageProvenance(
  store: ClaimsStore,
  page: string,
  markdown: string,
): Promise<WikiProvenance> {
  const fields = parseFrontmatterFields(markdown) ?? {};
  const persisted = await store.loadPage(page);
  return {
    sources: provenanceSources(fields),
    claims: (persisted?.claims ?? []).map(({ id, evidence }) => ({
      id,
      evidence: evidence.map(({ resource, version }) => ({
        resource,
        version,
      })),
    })),
  };
}

/**
 * Removes a validated repository root from one public search identity.
 *
 * @param wiki - Resolved repository wiki.
 * @returns Client-facing stable ID and name.
 */
function wikiIdentity(wiki: WikiSearchIdentity): WikiSearchIdentity {
  return { id: wiki.id, name: wiki.name };
}

/**
 * Converts one authored wiki page into independently searchable sections.
 *
 * @param markdown - Complete wiki page Markdown.
 * @param page - Canonical virtual page path.
 * @param terms - Normalized query terms used for excerpt selection.
 * @param wiki - Identity of the repository wiki supplying the page.
 * @returns Searchable H2 sections and the introductions or standalone H1s that own them.
 */
function searchUnits(
  markdown: string,
  page: string,
  terms: readonly string[],
  wiki: string,
): SearchUnit[] {
  const fields = parseFrontmatterFields(markdown) ?? {};
  if (!isCurrentOkfStatus(fields.status)) return [];
  const body = markdownBody(markdown);
  if (!body) return [];

  const relativePage = page.slice(1);
  const title = stringField(fields.title) ?? relativePage;
  const description = stringField(fields.description) ?? "";
  const tags = tagList(fields.tags);
  const sourcePaths = sourceResources(fields).map(repositoryPathFromResource);
  const tokens = marked.lexer(body);
  const headings = headingSections(tokens);
  const context: SearchPageContext = {
    relativePage,
    title,
    description,
    identifiers: [relativePage, ...tags, ...sourcePaths].join(" "),
    sourcePaths,
    terms,
  };

  const units: SearchUnit[] = [];
  let parentHeading = "";
  for (const section of headings) {
    if (section.depth === 1) {
      parentHeading = section.heading.normalize("NFC");
      // Never assign the entire page to its first H1. Reads stop at the next
      // H1, so search must use the same boundaries even on pages without H2s.
      if (section.introduction === undefined) {
        units.push(createSearchUnit(section, context, wiki));
      } else if (section.introduction) {
        units.push({
          ...createSearchUnit(
            { ...section, raw: section.introduction },
            context,
            wiki,
          ),
          introductionOnly: true,
        });
      }
    } else if (
      section.depth === 2 &&
      !/^(related (pages|reading|links)|see also|navigation)$/iu.test(
        section.heading.trim(),
      )
    ) {
      units.push(createSearchUnit(section, context, wiki, parentHeading));
    }
  }
  return units;
}

/**
 * Creates one searchable unit from a parsed heading and page-level context.
 *
 * @param section - Parsed heading section.
 * @param context - Metadata shared by the page.
 * @param wiki - Identity of the repository wiki supplying the section.
 * @param parentHeading - Owning H1 for a subsection.
 * @returns Searchable section representation.
 */
function createSearchUnit(
  section: ParsedHeadingSection,
  context: SearchPageContext,
  wiki: string,
  parentHeading = "",
): SearchUnit {
  return {
    parentHeading,
    ref: `${context.relativePage}#${section.anchor}`,
    title: context.title,
    description: context.description,
    heading: section.depth === 1 ? "" : section.heading,
    prose: section.raw,
    introductionOnly: false,
    identifiers: context.identifiers,
    sourcePaths: context.sourcePaths,
    excerpt: relevantExcerpt(section.raw, context.terms),
    wiki,
  };
}

/**
 * Parses every heading using duplicate anchors compatible with GitHub slugs.
 *
 * @param tokens - Tokenized Markdown page body.
 * @returns Parsed headings with descendant-bounded raw Markdown.
 */
function headingSections(tokens: Token[]): ParsedHeadingSection[] {
  const headings: LocatedHeading[] = [];
  // GitHub's slugger advances a numeric suffix only until the *candidate* anchor is
  // free, so a heading whose own slug was already taken by an earlier generated
  // suffix keeps probing instead of reusing that anchor. Multiplicity matters because
  // both readWikiSections and searchWiki key sections by anchor: a repeated anchor
  // silently drops one section from the lookup map and hands the surviving search
  // reference the wrong section's body.
  const suffixes = new Map<string, number>();
  const taken = new Set<string>();
  for (const [index, token] of tokens.entries()) {
    if (token.type !== "heading") continue;
    const heading = token as Tokens.Heading;
    const base = headingSlug(heading);
    let anchor = base;
    let suffix = suffixes.get(base) ?? 0;
    while (taken.has(anchor)) {
      suffix += 1;
      anchor = `${base}-${suffix}`;
    }
    suffixes.set(base, suffix);
    taken.add(anchor);
    headings.push({
      anchor,
      depth: heading.depth,
      heading: heading.text,
      index,
    });
  }
  // Reserve all existing slugs first, including the historical alias for
  // an empty slug. A repaired multiline heading must not steal a valid ref.
  let next = 0;
  function assignAlias(heading: LocatedHeading): void {
    let alias: string;
    do {
      alias = next ? `${FALLBACK_ANCHOR}-${next}` : FALLBACK_ANCHOR;
      next++;
    } while (taken.has(alias));
    taken.add(alias);
    heading.anchor = alias;
  }
  const empty = headings.find(({ anchor }) => !anchor);
  if (empty) assignAlias(empty);
  for (const heading of headings) {
    if (!readableAnchor(heading.anchor)) assignAlias(heading);
  }
  return headings.map((heading) => {
    let end = heading.index + 1;
    let firstH2: number | undefined;
    while (end < tokens.length) {
      const next = tokens[end];
      if (next?.type === "heading") {
        const depth = (next as Tokens.Heading).depth;
        if (depth <= heading.depth) break;
        if (depth === 2) firstH2 ??= end;
      }
      end += 1;
    }
    return {
      anchor: heading.anchor,
      introduction:
        firstH2 === undefined
          ? undefined
          : tokens
              .slice(heading.index + 1, firstH2)
              .filter((token) => token.type !== "heading")
              .map((token) => token.raw)
              .join("")
              .trim(),
      depth: heading.depth,
      heading: heading.heading,
      raw: tokens
        .slice(heading.index, end)
        .map((token) => token.raw)
        .join("")
        .trim(),
    };
  });
}

/**
 * Selects and compacts the section block matching the most query terms.
 *
 * @param raw - Complete raw section Markdown.
 * @param terms - Readable query terms before CJK window encoding.
 * @returns Bounded plain-text excerpt.
 */
function relevantExcerpt(raw: string, terms: readonly string[]): string {
  const blocks = marked
    .lexer(raw)
    .filter((token) => token.type !== "heading" && token.raw.trim());
  const best = blocks
    .map((block, index) => {
      const text = normalizeSearchText(
        block.raw.normalize("NFC"),
      ).toLowerCase();
      const score = terms.reduce(
        (sum, term) => sum + Number(text.includes(term)),
        0,
      );
      return { block, index, score };
    })
    .sort(
      (left, right) => right.score - left.score || left.index - right.index,
    )[0]?.block.raw;
  if (!best) return "";
  const compact = best
    .replace(/!\[([^\]]*)\]\([^)]*\)/gu, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/gu, "$1")
    .replace(/[`*_>#|]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
  if (compact.length <= WIKI_RETRIEVAL_LIMITS.excerptCharacters) return compact;
  const shortened = compact.slice(
    0,
    WIKI_RETRIEVAL_LIMITS.excerptCharacters + 1,
  );
  const boundary = shortened.lastIndexOf(" ");
  const cut = boundary > 0 ? boundary : WIKI_RETRIEVAL_LIMITS.excerptCharacters;
  // Keep the UTF-16 budget without emitting half of a supplementary character.
  const splitsPair =
    /[\uD800-\uDBFF]/.test(compact[cut - 1]) &&
    /[\uDC00-\uDFFF]/.test(compact[cut]);
  return `${compact.slice(0, splitsPair ? cut - 1 : cut)}…`;
}

/**
 * Validates and normalizes one repository-relative source-path hint.
 *
 * @param value - Caller-supplied source path.
 * @returns Lowercase slash-normalized path.
 * @throws {WikiRetrievalError} When the path is unsafe or malformed.
 */
function normalizeRepositoryPathHint(value: string): string {
  const normalized = value.trim().replaceAll("\\", "/").replace(/^\.\//u, "");
  if (
    !normalized ||
    normalized.length > WIKI_RETRIEVAL_LIMITS.sourcePathCharacters ||
    normalized.startsWith("/") ||
    normalized.includes(":") ||
    normalized
      .split("/")
      .some((part) => !part || part === "." || part === "..") ||
    [...normalized].some(
      (character) => character < " " || "*?[]".includes(character),
    )
  ) {
    throw new WikiRetrievalError(
      "Source hints must be repository-relative paths without traversal or globs.",
    );
  }
  return normalized.toLowerCase();
}

/**
 * Converts one repository source URI into a normalized path for ranking.
 *
 * @param value - Frontmatter source beginning with `repo://`.
 * @returns Lowercase repository-relative source path.
 */
function repositoryPathFromResource(value: string): string {
  return value
    .replace(/^repo:\/\//u, "")
    .split("#", 1)[0]
    .replaceAll("\\", "/")
    .replace(/^\.\//u, "")
    .toLowerCase();
}

/**
 * Normalizes a caller-supplied page to the public retrieval subset.
 *
 * @param page - Repository-relative wiki page selected from search.
 * @param wikiPaths - Selected repository's physical wiki path policy.
 * @returns Canonical page path beginning with the configured wiki root.
 * @throws {WikiRetrievalError} When the path is structural, hidden, or unsafe.
 */
function normalizeRetrievableWikiPage(
  page: string,
  wikiPaths: RepositoryWikiPaths,
): string {
  let normalized: string;
  try {
    normalized = normalizeWikiPagePath(page, wikiPaths);
  } catch {
    throw new WikiRetrievalError(invalidWikiPageMessage(wikiPaths));
  }
  if (
    page.trim().length > WIKI_RETRIEVAL_LIMITS.pageCharacters ||
    !isRetrievableWikiPage(normalized)
  ) {
    throw new WikiRetrievalError(invalidWikiPageMessage(wikiPaths));
  }
  return normalized;
}

/**
 * Builds correction guidance for pages outside one wiki's public surface.
 *
 * @param wikiPaths - Selected repository's physical wiki path policy.
 * @returns Stable path guidance naming the configured repository directory.
 */
function invalidWikiPageMessage(wikiPaths: RepositoryWikiPaths): string {
  return `Page must be a non-structural Markdown path below ${wikiPaths.directory}/.`;
}

/**
 * Determines whether a canonical wiki path avoids hidden path segments.
 *
 * @param page - Canonical virtual wiki page path.
 * @returns Whether the page is part of the public retrieval surface.
 */
function isRetrievableWikiPage(page: string): boolean {
  return !page.split("/").some((segment) => segment.startsWith("."));
}

/**
 * Counts source hints associated with one searchable wiki section.
 *
 * @param unit - Searchable section.
 * @param expectedPaths - Normalized repository source hints.
 * @returns Number of exact or suffix-equivalent source-path matches.
 */
function pathMatchCount(
  unit: SearchUnit,
  expectedPaths: readonly string[],
): number {
  if (!expectedPaths.length) return 0;
  return expectedPaths.filter((expected) =>
    unit.sourcePaths.some(
      (actual) =>
        actual === expected ||
        actual.endsWith(`/${expected}`) ||
        expected.endsWith(`/${actual}`),
    ),
  ).length;
}

/** A generated anchor must survive the read API unchanged. */
function readableAnchor(value: string): boolean {
  return (
    value.length > 0 &&
    value === value.trim() &&
    value.length <= WIKI_RETRIEVAL_LIMITS.sectionAnchorCharacters &&
    !value.includes("#") &&
    !value.includes("/") &&
    ![...value].some((character) => character < " ")
  );
}

/**
 * Normalizes one heading anchor selected from a search reference.
 *
 * @param value - Caller-supplied heading anchor.
 * @returns Anchor without an optional leading hash.
 * @throws {WikiRetrievalError} When the anchor contains a path or control data.
 */
function normalizeSectionAnchor(value: string): string {
  const normalized = value.trim().replace(/^#/u, "");
  if (!readableAnchor(normalized)) {
    throw new WikiRetrievalError(
      "Sections must be heading anchors without a page path.",
    );
  }
  return normalized;
}

/**
 * Produces the GitHub-compatible base anchor for one Markdown heading.
 *
 * Combining marks stay in the anchor, as they do on GitHub, so vowel signs in
 * scripts such as Devanagari or Thai and decomposed accents survive. Emoji
 * variation selectors are still dropped so emoji-only headings keep their
 * readable fallback anchors.
 *
 * @param heading - Parsed Markdown heading.
 * @returns Lowercase anchor before duplicate suffixing.
 */
function headingSlug(heading: Tokens.Heading): string {
  return inlineHeadingText(heading.tokens)
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}_\s-]|\p{Variation_Selector}/gu, "")
    .replace(/ /gu, "-");
}

/**
 * Extracts visible heading text without retaining raw HTML tokens.
 *
 * @param tokens - Parsed inline heading tokens.
 * @returns Concatenated textual content used to form an anchor.
 */
function inlineHeadingText(tokens: readonly Token[]): string {
  return tokens
    .map((token) => {
      if (token.type === "html") return "";
      if ("tokens" in token && Array.isArray(token.tokens)) {
        return inlineHeadingText(token.tokens);
      }
      if ("text" in token && typeof token.text === "string") {
        return token.text;
      }
      return token.type === "br" ? " " : "";
    })
    .join("");
}

/**
 * Removes optional YAML frontmatter from a complete Markdown page.
 *
 * @param markdown - Complete wiki page Markdown.
 * @returns Trimmed authored Markdown body.
 */
function markdownBody(markdown: string): string {
  return markdown.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/u, "").trim();
}

/**
 * Extracts all recorded OKF source entries for public provenance.
 *
 * @param fields - Parsed frontmatter fields.
 * @returns Bounded source identities and resources in authored order.
 */
function provenanceSources(
  fields: Record<string, unknown>,
): WikiProvenanceSource[] {
  if (!Array.isArray(fields.sources)) return [];
  return fields.sources.flatMap((value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return [];
    const entry = value as Record<string, unknown>;
    const resource = stringField(entry.resource);
    if (!resource) return [];
    const id = stringField(entry.id);
    return [{ ...(id ? { id } : {}), resource }];
  });
}

/**
 * Extracts repository source URIs from parsed OKF frontmatter.
 *
 * @param fields - Parsed frontmatter fields.
 * @returns Repository source URIs in authored order.
 */
function sourceResources(fields: Record<string, unknown>): string[] {
  if (!Array.isArray(fields.sources)) return [];
  return fields.sources.flatMap((value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return [];
    const resource = (value as Record<string, unknown>).resource;
    return typeof resource === "string" && resource.startsWith("repo://")
      ? [resource]
      : [];
  });
}

/**
 * Narrows a frontmatter field to a non-empty trimmed string.
 *
 * @param value - Unknown parsed frontmatter value.
 * @returns Trimmed string, or `undefined` for any other value.
 */
function stringField(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/**
 * Reads a frontmatter `tags` value as a list of string tags. A scalar string is
 * one tag and is never split at commas (OKF §11.2 rule 2).
 *
 * @param value - Unknown parsed frontmatter value.
 * @returns String tags in their original order.
 */
function tagList(value: unknown): string[] {
  if (typeof value === "string") return value.trim() ? [value] : [];
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}
