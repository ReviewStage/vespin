import {
  longEnoughToScrub,
  longestFirst,
  redactedJson,
  redactedText,
  scrubsAsNamedSecret,
} from "@repo/agent-runner/secret-scrub";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { type KeyRing, parseKeyRing } from "@repo/database/models/provider-key-seal";
import {
  COUNTED_STORE,
  type CountedStore,
  countEachNeedleIn,
  countHeldIn,
  listWorkspacesWithSecrets,
  reachedConversationPage,
  readHeldIn,
  replaceHeld,
  SCRUBBED_STORE,
  type ScrubbedStore,
  type SecretNeedles,
} from "@repo/database/models/transcript-secret-scrub-store";
import { openWorkspaceEnvironmentNamingSecrets } from "@repo/database/models/workspace-environment-store";
import { isWireString, type WireValue } from "@repo/wire";
import { Clock, Effect, Option, type Redacted, Result, Schema } from "effect";
import {
  bearerMatchesSecret,
  errorResponse,
  HOSTED_API_ERROR,
  HOSTED_HTTP_STATUS,
  jsonResponse,
} from "../http/http.js";
import { TRANSCRIPT_SECRET_SCRUB } from "./maintenance-bounds.js";

export const SCRUB_MODE = {
  DRY_RUN: "dry-run",
  WRITE: "write",
} as const;

export type ScrubMode = (typeof SCRUB_MODE)[keyof typeof SCRUB_MODE];

const StoreCountSchema = Schema.Struct({ rows: Schema.Number, workspaces: Schema.Number });

type StoreCount = typeof StoreCountSchema.Type;

const SecretMatchesSchema = Schema.Struct({
  length: Schema.Number,
  digits: Schema.Boolean,
  letters: Schema.Boolean,
  symbols: Schema.Boolean,
  secrets: Schema.Number,
  rows: Schema.Number,
});

type SecretMatches = typeof SecretMatchesSchema.Type;

const TotalsSchema = Schema.Struct({
  withSecrets: Schema.Number,
  matched: Schema.Number,
  secrets: Schema.Struct({
    scrubbed: Schema.Number,
    tooShortToScrub: Schema.Number,
    skipped: Schema.Number,
    unopened: Schema.Number,
  }),
  stores: Schema.Record(Schema.String, StoreCountSchema),
  secretMatches: Schema.Array(SecretMatchesSchema),
  written: Schema.Record(Schema.String, Schema.Number),
  changedMeanwhile: Schema.Number,
  unchanged: Schema.Number,
});

type Totals = typeof TotalsSchema.Type;

const CurrentSchema = Schema.Struct({
  organizationId: Schema.String,
  after: Schema.NullOr(Schema.String),
  held: Schema.Array(Schema.String),
  secretRows: Schema.Array(Schema.Number),
  resume: Schema.NullOr(Schema.Struct({ store: Schema.String, afterRow: Schema.String })),
});

type Current = typeof CurrentSchema.Type;

const CursorSchema = Schema.Struct({
  mode: Schema.Literals(Object.values(SCRUB_MODE)),
  current: Schema.NullOr(CurrentSchema),
  totals: TotalsSchema,
});

type Cursor = typeof CursorSchema.Type;

const decodeCursor = Schema.decodeUnknownOption(Schema.fromJsonString(CursorSchema));

export interface ScrubBounds {
  readonly conversations: number;
  readonly rows: number;
  readonly budgetMillis: number;
}

export interface TranscriptSecretScrub {
  readonly mode: ScrubMode;
  readonly workspaces: { readonly withSecrets: number; readonly matched?: number };
  readonly secrets: {
    readonly scrubbed: number;
    readonly tooShortToScrub: number;
    readonly skipped: number;
    readonly unopened: number;
  };
  readonly stores?: Readonly<Record<ScrubbedStore, StoreCount>>;
  readonly countedOnly?: Readonly<Record<CountedStore, StoreCount>>;
  readonly secretMatches?: readonly SecretMatches[];
  readonly written?: Readonly<Record<ScrubbedStore, number>>;
  readonly changedMeanwhile?: number;
  readonly unchanged?: number;
}

export type ScrubStep =
  | { readonly done: true; readonly report: TranscriptSecretScrub }
  | { readonly done: false; readonly cursor: string; readonly workspacesLeft: number };

export interface TranscriptSecretScrubOptions {
  readonly request: Request;
  readonly cronSecret: Redacted.Redacted | undefined;
  readonly keys: Redacted.Redacted | undefined;
}

interface WorkspaceSecrets {
  readonly values: readonly string[];
  readonly needles: SecretNeedles;
}

const SCRUBBED_STORES = Object.values(SCRUBBED_STORE);
const COUNTED_STORES = Object.values(COUNTED_STORE);

const ALL_STORES: readonly (ScrubbedStore | CountedStore)[] = [
  ...SCRUBBED_STORES,
  ...COUNTED_STORES,
];

const DIGIT = /\d/u;
const LETTER = /\p{L}/u;
const SYMBOL = /[^\p{L}\d]/u;

function needlesOf(values: readonly string[]): SecretNeedles {
  return { raw: values, json: values.map((value) => JSON.stringify(value).slice(1, -1)) };
}

function emptyTotals(): Totals {
  return {
    withSecrets: 0,
    matched: 0,
    secrets: { scrubbed: 0, tooShortToScrub: 0, skipped: 0, unopened: 0 },
    stores: Object.fromEntries(ALL_STORES.map((store) => [store, { rows: 0, workspaces: 0 }])),
    secretMatches: [],
    written: Object.fromEntries(SCRUBBED_STORES.map((store) => [store, 0])),
    changedMeanwhile: 0,
    unchanged: 0,
  };
}

const secretsOf = Effect.fnUntraced(function* (
  ring: KeyRing,
  organizationId: string,
): Effect.fn.Return<
  {
    readonly kept: readonly string[];
    readonly tooShortToScrub: number;
    readonly skipped: number;
    readonly unopened: number;
  },
  StoreFailure,
  DatabaseServices
> {
  const opened = yield* openWorkspaceEnvironmentNamingSecrets(ring, organizationId);

  const values = opened.secrets.flatMap((name) => {
    const value = opened.environment[name];

    return value === undefined ? [] : [value];
  });

  const named = values.filter(scrubsAsNamedSecret);
  const tooShortToScrub = values.filter((value) => !longEnoughToScrub(value)).length;

  return {
    kept: longestFirst([...new Set(named)]),
    tooShortToScrub,
    skipped: values.length - named.length - tooShortToScrub,
    unopened: opened.unopened,
  };
});

function withMatch(
  matches: readonly SecretMatches[],
  value: string,
  rows: number,
): readonly SecretMatches[] {
  const kind = {
    length: value.length,
    digits: DIGIT.test(value),
    letters: LETTER.test(value),
    symbols: SYMBOL.test(value),
  };

  const same = (each: SecretMatches) =>
    each.length === kind.length &&
    each.digits === kind.digits &&
    each.letters === kind.letters &&
    each.symbols === kind.symbols;

  return matches.some(same)
    ? matches.map((each) =>
        same(each) ? { ...each, secrets: each.secrets + 1, rows: each.rows + rows } : each,
      )
    : [...matches, { ...kind, secrets: 1, rows }];
}

function scrubbedContent(
  store: ScrubbedStore,
  content: WireValue,
  secrets: readonly string[],
): WireValue {
  if (store === SCRUBBED_STORE.TURNS) {
    return isWireString(content) ? redactedText(content, secrets) : content;
  }

  return redactedJson(content, secrets);
}

function finishedWorkspace(totals: Totals, current: Current, secrets: WorkspaceSecrets): Totals {
  const held = new Set(current.held);

  return {
    ...totals,
    matched: totals.matched + (SCRUBBED_STORES.some((store) => held.has(store)) ? 1 : 0),
    stores: Object.fromEntries(
      Object.entries(totals.stores).map(([store, count]) => [
        store,
        held.has(store) ? { ...count, workspaces: count.workspaces + 1 } : count,
      ]),
    ),
    secretMatches: secrets.values.reduce((matches, value, index) => {
      const rows = current.secretRows[index] ?? 0;

      return rows > 0 ? withMatch(matches, value, rows) : matches;
    }, totals.secretMatches),
  };
}

const countBatch = Effect.fnUntraced(function* (
  totals: Totals,
  current: Current,
  page: readonly string[],
  secrets: WorkspaceSecrets,
) {
  const held = new Set(current.held);
  const stores = { ...totals.stores };
  const secretRows = secrets.values.map((_, index) => current.secretRows[index] ?? 0);

  for (const store of ALL_STORES) {
    const rows = yield* countHeldIn(store, page, secrets.needles);

    if (rows === 0) continue;
    held.add(store);
    const count = stores[store] ?? { rows: 0, workspaces: 0 };
    stores[store] = { ...count, rows: count.rows + rows };
  }

  for (const store of SCRUBBED_STORES) {
    if (!held.has(store)) continue;
    const each = yield* countEachNeedleIn(store, page, secrets.needles);
    each.forEach((rows, index) => {
      secretRows[index] = (secretRows[index] ?? 0) + rows;
    });
  }

  return {
    totals: { ...totals, stores },
    current: { ...current, held: [...held], secretRows },
  };
});

const writeBatch = Effect.fnUntraced(function* (
  totals: Totals,
  current: Current,
  page: readonly string[],
  secrets: WorkspaceSecrets,
  bounds: { readonly rows: number; readonly deadline: number },
) {
  const written = { ...totals.written };
  let { changedMeanwhile, unchanged } = totals;
  const from = SCRUBBED_STORES.findIndex((store) => store === current.resume?.store);

  for (const store of SCRUBBED_STORES.slice(Math.max(from, 0))) {
    let afterRow = store === current.resume?.store ? current.resume.afterRow : null;
    let full = true;

    while (full) {
      const held = yield* readHeldIn(store, page, secrets.needles, afterRow, bounds.rows);
      full = held.length === bounds.rows;

      for (const row of held) {
        afterRow = row.id;
        const scrubbed = scrubbedContent(store, row.content, secrets.values);

        if (JSON.stringify(scrubbed) === JSON.stringify(row.content)) {
          unchanged += 1;
          continue;
        }

        if (yield* replaceHeld(store, row, scrubbed)) written[store] = (written[store] ?? 0) + 1;
        else changedMeanwhile += 1;
      }

      if (full && afterRow !== null && (yield* Clock.currentTimeMillis) >= bounds.deadline) {
        return {
          totals: { ...totals, written, changedMeanwhile, unchanged },
          resume: { store, afterRow },
        };
      }
    }
  }

  return { totals: { ...totals, written, changedMeanwhile, unchanged }, resume: null };
});

function byStore<Store extends string, Value>(
  stores: readonly Store[],
  each: (store: Store) => Value,
): Record<Store, Value> {
  // SAFETY: every store named is written once, and no other key.
  return Object.fromEntries(stores.map((store) => [store, each(store)])) as Record<Store, Value>;
}

function reportOf(mode: ScrubMode, totals: Totals): TranscriptSecretScrub {
  const countOf = (store: string) => totals.stores[store] ?? { rows: 0, workspaces: 0 };

  if (mode === SCRUB_MODE.WRITE) {
    return {
      mode,
      workspaces: { withSecrets: totals.withSecrets },
      secrets: totals.secrets,
      written: byStore(SCRUBBED_STORES, (store) => totals.written[store] ?? 0),
      changedMeanwhile: totals.changedMeanwhile,
      unchanged: totals.unchanged,
    };
  }

  return {
    mode,
    workspaces: { withSecrets: totals.withSecrets, matched: totals.matched },
    secrets: totals.secrets,
    stores: byStore(SCRUBBED_STORES, countOf),
    countedOnly: byStore(COUNTED_STORES, countOf),
    secretMatches: [...totals.secretMatches].sort((one, other) => other.rows - one.rows),
  };
}

function encodeScrubCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString("base64url");
}

export function decodeScrubCursor(encoded: string): Option.Option<Cursor> {
  return decodeCursor(Buffer.from(encoded, "base64url").toString("utf8"));
}

export const scrubTranscriptSecrets = Effect.fnUntraced(function* (
  ring: KeyRing,
  mode: ScrubMode,
  from: Cursor | undefined,
  bounds: ScrubBounds,
): Effect.fn.Return<ScrubStep, StoreFailure, DatabaseServices> {
  const startedAt = yield* Clock.currentTimeMillis;
  const deadline = startedAt + bounds.budgetMillis;

  const listed = (yield* listWorkspacesWithSecrets(undefined))
    .map((row) => row.organizationId)
    .sort((one, other) => (one < other ? -1 : one > other ? 1 : 0));

  let totals = from?.totals ?? emptyTotals();
  let current = from?.current ?? null;
  let batches = 0;

  const nextWorkspace = (after: string | null) =>
    listed.find((organizationId) => after === null || organizationId > after);

  const enter = Effect.fnUntraced(function* (organizationId: string | undefined) {
    if (organizationId === undefined) return undefined;
    const opened = yield* secretsOf(ring, organizationId);

    totals = {
      ...totals,
      withSecrets: totals.withSecrets + 1,
      secrets: {
        scrubbed: totals.secrets.scrubbed + opened.kept.length,
        tooShortToScrub: totals.secrets.tooShortToScrub + opened.tooShortToScrub,
        skipped: totals.secrets.skipped + opened.skipped,
        unopened: totals.secrets.unopened + opened.unopened,
      },
    };

    return {
      current: { organizationId, after: null, held: [], secretRows: [], resume: null },
      secrets: { values: opened.kept, needles: needlesOf(opened.kept) },
    };
  });

  let secrets: WorkspaceSecrets | undefined;

  if (from === undefined) {
    const entered = yield* enter(nextWorkspace(null));
    current = entered?.current ?? null;
    secrets = entered?.secrets;
  }

  while (current !== null) {
    if (secrets === undefined) {
      const opened = yield* secretsOf(ring, current.organizationId);
      secrets = { values: opened.kept, needles: needlesOf(opened.kept) };
    }

    const page =
      secrets.values.length === 0
        ? { roots: [], conversations: [] }
        : yield* reachedConversationPage(
            current.organizationId,
            current.after,
            bounds.conversations,
          );

    if (page.roots.length === 0) {
      totals = finishedWorkspace(totals, current, secrets);
      const entered = yield* enter(nextWorkspace(current.organizationId));
      current = entered?.current ?? null;
      secrets = entered?.secrets;
    } else if (mode === SCRUB_MODE.WRITE) {
      const step = yield* writeBatch(totals, current, page.conversations, secrets, {
        rows: bounds.rows,
        deadline,
      });

      totals = step.totals;
      current =
        step.resume === null
          ? { ...current, after: page.roots[page.roots.length - 1] ?? null, resume: null }
          : { ...current, resume: step.resume };
      batches += 1;
    } else {
      const step = yield* countBatch(totals, current, page.conversations, secrets);
      totals = step.totals;
      current = { ...step.current, after: page.roots[page.roots.length - 1] ?? null };
      batches += 1;
    }

    if (current !== null && batches > 0 && (yield* Clock.currentTimeMillis) >= deadline) {
      const at = current.organizationId;

      return {
        done: false,
        cursor: encodeScrubCursor({ mode, current, totals }),
        workspacesLeft: listed.filter((organizationId) => organizationId >= at).length,
      };
    }
  }

  return { done: true, report: reportOf(mode, totals) };
});

const BOUNDS: ScrubBounds = {
  conversations: TRANSCRIPT_SECRET_SCRUB.CONVERSATIONS_PER_BATCH,
  rows: TRANSCRIPT_SECRET_SCRUB.ROWS_PER_READ,
  budgetMillis: TRANSCRIPT_SECRET_SCRUB.CALL_BUDGET_MILLIS,
};

export const handleTranscriptSecretScrub = /* @__PURE__ */ Effect.fn(
  "web/handleTranscriptSecretScrub",
)(function* (
  options: TranscriptSecretScrubOptions,
): Effect.fn.Return<Response, never, DatabaseServices> {
  const { request } = options;

  if (request.method !== "POST") {
    return errorResponse(
      HOSTED_HTTP_STATUS.METHOD_NOT_ALLOWED,
      HOSTED_API_ERROR.METHOD_NOT_ALLOWED,
    );
  }

  if (options.cronSecret === undefined) {
    return errorResponse(HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE, HOSTED_API_ERROR.UNAVAILABLE);
  }

  if (!bearerMatchesSecret(request, options.cronSecret)) {
    return errorResponse(HOSTED_HTTP_STATUS.UNAUTHORIZED, HOSTED_API_ERROR.INVALID_TOKEN);
  }

  const ring = options.keys === undefined ? undefined : parseKeyRing(options.keys);

  if (ring === undefined || Result.isFailure(ring)) {
    return errorResponse(HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE, HOSTED_API_ERROR.UNAVAILABLE);
  }

  const mode =
    new URL(request.url).searchParams.get(TRANSCRIPT_SECRET_SCRUB.WRITE_PARAMETER) ===
    TRANSCRIPT_SECRET_SCRUB.WRITE_VALUE
      ? SCRUB_MODE.WRITE
      : SCRUB_MODE.DRY_RUN;

  const sent = yield* Effect.promise(() => request.text().catch(() => undefined));
  const asked = sent?.trim() ?? "";

  const from =
    asked === "" || asked.length > TRANSCRIPT_SECRET_SCRUB.MAX_CURSOR_CHARS
      ? Option.none()
      : decodeScrubCursor(asked);

  if (asked !== "" && (Option.isNone(from) || from.value.mode !== mode)) {
    return errorResponse(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST);
  }

  return yield* scrubTranscriptSecrets(
    ring.success,
    mode,
    Option.getOrUndefined(from),
    BOUNDS,
  ).pipe(
    Effect.map((step) =>
      step.done
        ? jsonResponse(HOSTED_HTTP_STATUS.OK, step.report)
        : jsonResponse(HOSTED_HTTP_STATUS.ACCEPTED, {
            mode,
            workspacesLeft: step.workspacesLeft,
            cursor: step.cursor,
          }),
    ),
    Effect.catchCause(() =>
      Effect.succeed(
        errorResponse(HOSTED_HTTP_STATUS.INTERNAL_ERROR, HOSTED_API_ERROR.UNAVAILABLE),
      ),
    ),
  );
});
