import {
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
  countHolding,
  listWorkspacesWithSecrets,
  readHolding,
  replaceHeld,
  SCRUBBED_STORE,
  type ScrubbedStore,
  type SecretNeedles,
} from "@repo/database/models/transcript-secret-scrub-store";
import { openWorkspaceEnvironmentNamingSecrets } from "@repo/database/models/workspace-environment-store";
import { isWireString, type WireValue } from "@repo/wire";
import { Effect, type Redacted, Result } from "effect";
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

interface StoreCount {
  readonly rows: number;
  readonly workspaces: number;
}

interface SecretMatches {
  readonly length: number;
  readonly digits: boolean;
  readonly letters: boolean;
  readonly symbols: boolean;
  readonly rows: number;
}

export interface TranscriptSecretScrub {
  readonly mode: ScrubMode;
  readonly workspaces: { readonly withSecrets: number; readonly matched?: number };
  readonly secrets: {
    readonly scrubbed: number;
    readonly skipped: number;
    readonly unopened: number;
  };
  readonly stores?: Readonly<Record<ScrubbedStore, StoreCount>>;
  readonly countedOnly?: Readonly<Record<CountedStore, StoreCount>>;
  readonly secretMatches?: readonly SecretMatches[];
  readonly written?: Readonly<Record<ScrubbedStore, number>>;
  readonly changedMeanwhile?: number;
  readonly unchanged?: number;
  readonly more?: boolean;
}

export interface TranscriptSecretScrubOptions {
  readonly request: Request;
  readonly cronSecret: Redacted.Redacted | undefined;
  readonly keys: Redacted.Redacted | undefined;
}

interface WorkspaceSecrets {
  readonly organizationId: string;
  readonly values: readonly string[];
  readonly needles: SecretNeedles;
}

const SCRUBBED_STORES = Object.values(SCRUBBED_STORE);
const COUNTED_STORES = Object.values(COUNTED_STORE);
const DIGIT = /\d/u;
const LETTER = /\p{L}/u;
const SYMBOL = /[^\p{L}\d]/u;

function needlesOf(values: readonly string[]): SecretNeedles {
  return { raw: values, json: values.map((value) => JSON.stringify(value).slice(1, -1)) };
}

function emptyCounts<Store extends string>(stores: readonly Store[]): Record<Store, StoreCount> {
  // SAFETY: every store named is written once, and no other key.
  return Object.fromEntries(stores.map((store) => [store, { rows: 0, workspaces: 0 }])) as Record<
    Store,
    StoreCount
  >;
}

const secretsOf = Effect.fnUntraced(function* (
  ring: KeyRing,
  organizationId: string,
): Effect.fn.Return<
  { readonly kept: readonly string[]; readonly skipped: number; readonly unopened: number },
  StoreFailure,
  DatabaseServices
> {
  const opened = yield* openWorkspaceEnvironmentNamingSecrets(ring, organizationId);

  const values = opened.secrets.flatMap((name) => {
    const value = opened.environment[name];

    return value === undefined ? [] : [value];
  });

  const named = values.filter(scrubsAsNamedSecret);

  return {
    kept: longestFirst([...new Set(named)]),
    skipped: values.length - named.length,
    unopened: opened.unopened,
  };
});

const matchesOf = (value: string, rows: number): SecretMatches => ({
  length: value.length,
  digits: DIGIT.test(value),
  letters: LETTER.test(value),
  symbols: SYMBOL.test(value),
  rows,
});

const countStores = Effect.fnUntraced(function* <Store extends ScrubbedStore | CountedStore>(
  stores: readonly Store[],
  workspaces: readonly WorkspaceSecrets[],
) {
  const counts = emptyCounts(stores);
  const matched = new Set<string>();

  for (const workspace of workspaces) {
    for (const store of stores) {
      const rows = yield* countHolding(store, workspace.organizationId, workspace.needles);

      if (rows === 0) continue;
      matched.add(workspace.organizationId);
      counts[store] = {
        rows: counts[store].rows + rows,
        workspaces: counts[store].workspaces + 1,
      };
    }
  }

  return { counts, matched };
});

const secretMatchesOf = Effect.fnUntraced(function* (workspaces: readonly WorkspaceSecrets[]) {
  const matches: SecretMatches[] = [];

  for (const workspace of workspaces) {
    for (const value of workspace.values) {
      let rows = 0;

      for (const store of SCRUBBED_STORES) {
        rows += yield* countHolding(store, workspace.organizationId, needlesOf([value]));
      }

      if (rows > 0) matches.push(matchesOf(value, rows));
    }
  }

  return matches.sort((one, other) => other.rows - one.rows);
});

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

const writeScrub = Effect.fnUntraced(function* (
  workspaces: readonly WorkspaceSecrets[],
  limit: number,
) {
  const written: Record<ScrubbedStore, number> = {
    [SCRUBBED_STORE.MESSAGES]: 0,
    [SCRUBBED_STORE.TURNS]: 0,
    [SCRUBBED_STORE.CONVERSATIONS]: 0,
    [SCRUBBED_STORE.AGENT_APPROVAL]: 0,
  };

  let room = limit;
  let changedMeanwhile = 0;
  let unchanged = 0;

  for (const workspace of workspaces) {
    for (const store of SCRUBBED_STORES) {
      let after: string | undefined;
      let full = true;

      while (full) {
        const asked = room + 1;

        const held = yield* readHolding(
          store,
          workspace.organizationId,
          workspace.needles,
          asked,
          after,
        );

        full = held.length === asked;

        for (const row of held) {
          if (room === 0) return { written, changedMeanwhile, unchanged, more: true };
          after = row.id;
          const scrubbed = scrubbedContent(store, row.content, workspace.values);

          if (JSON.stringify(scrubbed) === JSON.stringify(row.content)) {
            unchanged += 1;
            continue;
          }

          room -= 1;

          if (yield* replaceHeld(store, row, scrubbed)) written[store] += 1;
          else changedMeanwhile += 1;
        }
      }
    }
  }

  return { written, changedMeanwhile, unchanged, more: false };
});

export const scrubTranscriptSecrets = Effect.fnUntraced(function* (
  ring: KeyRing,
  mode: ScrubMode,
  limit: number,
): Effect.fn.Return<TranscriptSecretScrub, StoreFailure, DatabaseServices> {
  const listed = yield* listWorkspacesWithSecrets(undefined);
  const workspaces: WorkspaceSecrets[] = [];
  let scrubbed = 0;
  let skipped = 0;
  let unopened = 0;

  for (const { organizationId } of listed) {
    const secrets = yield* secretsOf(ring, organizationId);
    scrubbed += secrets.kept.length;
    skipped += secrets.skipped;
    unopened += secrets.unopened;

    if (secrets.kept.length > 0) {
      workspaces.push({
        organizationId,
        values: secrets.kept,
        needles: needlesOf(secrets.kept),
      });
    }
  }

  const secretCounts = { scrubbed, skipped, unopened };

  if (mode === SCRUB_MODE.WRITE) {
    return {
      mode,
      workspaces: { withSecrets: listed.length },
      secrets: secretCounts,
      ...(yield* writeScrub(workspaces, limit)),
    };
  }

  const scrubbedCounts = yield* countStores(SCRUBBED_STORES, workspaces);
  const counted = yield* countStores(COUNTED_STORES, workspaces);

  return {
    mode,
    workspaces: { withSecrets: listed.length, matched: scrubbedCounts.matched.size },
    secrets: secretCounts,
    stores: scrubbedCounts.counts,
    countedOnly: counted.counts,
    secretMatches: yield* secretMatchesOf(workspaces),
  };
});

function limitOf(url: URL): number | undefined {
  const asked = url.searchParams.get(TRANSCRIPT_SECRET_SCRUB.LIMIT_PARAMETER);

  if (asked === null) return TRANSCRIPT_SECRET_SCRUB.DEFAULT_LIMIT;
  const limit = Number(asked);

  return Number.isInteger(limit) && limit > 0 && limit <= TRANSCRIPT_SECRET_SCRUB.MAX_LIMIT
    ? limit
    : undefined;
}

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

  const url = new URL(request.url);
  const limit = limitOf(url);

  if (limit === undefined) {
    return errorResponse(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST);
  }

  const mode =
    url.searchParams.get(TRANSCRIPT_SECRET_SCRUB.WRITE_PARAMETER) ===
    TRANSCRIPT_SECRET_SCRUB.WRITE_VALUE
      ? SCRUB_MODE.WRITE
      : SCRUB_MODE.DRY_RUN;

  return yield* scrubTranscriptSecrets(ring.success, mode, limit).pipe(
    Effect.map((report) => jsonResponse(HOSTED_HTTP_STATUS.OK, report)),
    Effect.catchCause(() =>
      Effect.succeed(
        errorResponse(HOSTED_HTTP_STATUS.INTERNAL_ERROR, HOSTED_API_ERROR.UNAVAILABLE),
      ),
    ),
  );
});
