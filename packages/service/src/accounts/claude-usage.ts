import type { KeyRing } from "@repo/database/models/provider-key-seal";
import { openProviderKey } from "@repo/database/models/provider-key-seal";
import {
  type ProviderKeyRow,
  setPlanStatus,
  setPlanUsage,
} from "@repo/database/models/provider-key-store";
import type { StoredUsageWindow } from "@repo/database/schemas/account-provider-key";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
} from "@repo/features/provider-key-wire";
import { DateTime, Duration, Effect, Option, Redacted, Result } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import { logStoreFailure } from "../http/store-failure.js";

const CLAUDE_QUOTA_CHECK = {
  URL: "https://api.anthropic.com/v1/messages",
  VERSION: "2023-06-01",
  BETA: "oauth-2025-04-20",
  BODY: {
    model: "claude-haiku-5-5",
    max_tokens: 1,
    system: "You are Claude Code, Anthropic's official CLI for Claude.",
    messages: [{ role: "user", content: "quota" }],
  },
} as const;

const ANSWERED = { FROM: 200, TO: 299 } as const;

const CHECK_TIMEOUT = Duration.seconds(10);

const WINDOWS = [
  { name: "5h", windowMins: 5 * 60 },
  { name: "7d", windowMins: 7 * 24 * 60 },
] as const;

const OWNER_KIND = {
  provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
  kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
} as const;

function numberOf(headers: Readonly<Record<string, string>>, name: string): number | undefined {
  const value = headers[name];

  if (value === undefined || value === "") return undefined;
  const read = Number(value);

  return Number.isFinite(read) ? read : undefined;
}

function claudeUsageWindows(
  headers: Readonly<Record<string, string>>,
): readonly StoredUsageWindow[] {
  return WINDOWS.flatMap(({ name, windowMins }) => {
    const utilization = numberOf(headers, `anthropic-ratelimit-unified-${name}-utilization`);

    if (utilization === undefined) return [];
    const reset = numberOf(headers, `anthropic-ratelimit-unified-${name}-reset`);

    return [
      {
        usedPercent: utilization * 100,
        windowMins,
        ...(reset !== undefined && reset > 0 ? { resetsAt: reset * 1000 } : undefined),
      },
    ];
  });
}

interface QuotaAnswer {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
}

const askQuota = /* @__PURE__ */ Effect.fnUntraced(function* (token: Redacted.Redacted<string>) {
  const client = yield* HttpClient.HttpClient;

  const request = HttpClientRequest.post(CLAUDE_QUOTA_CHECK.URL).pipe(
    HttpClientRequest.bearerToken(Redacted.value(token)),
    HttpClientRequest.setHeaders({
      "anthropic-version": CLAUDE_QUOTA_CHECK.VERSION,
      "anthropic-beta": CLAUDE_QUOTA_CHECK.BETA,
    }),
    HttpClientRequest.bodyJsonUnsafe(CLAUDE_QUOTA_CHECK.BODY),
  );

  return yield* client.execute(request).pipe(
    Effect.map((response) =>
      Option.some<QuotaAnswer>({ status: response.status, headers: response.headers }),
    ),
    Effect.scoped,
    Effect.timeout(CHECK_TIMEOUT),
    Effect.orElseSucceed(() => Option.none<QuotaAnswer>()),
  );
});

const askAndKeep = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  ring: KeyRing,
  row: ProviderKeyRow,
  asked: Date,
) {
  const token = openProviderKey(ring, { userId, ...OWNER_KIND }, row);

  if (Result.isFailure(token)) return false;
  const answer = yield* askQuota(token.success);

  if (Option.isNone(answer)) return false;
  const { status, headers } = answer.value;
  yield* Effect.forEach(
    claudeUsageWindows(headers),
    (window) =>
      setPlanUsage({
        userId,
        provider: OWNER_KIND.provider,
        kind: OWNER_KIND.kind,
        window,
        heardAt: asked,
        savedBy: asked,
        subscriptionId: row.id,
      }),
    { discard: true },
  );

  return status >= ANSWERED.FROM && status <= ANSWERED.TO;
});

const askAndLift = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  ring: KeyRing,
  row: ProviderKeyRow,
) {
  const asked = yield* DateTime.nowAsDate;

  if (!(yield* askAndKeep(userId, ring, row, asked))) return;
  yield* setPlanStatus({
    userId,
    provider: OWNER_KIND.provider,
    kind: OWNER_KIND.kind,
    status: PROVIDER_KEY_STATUS.VERIFIED,
    limitResetsAt: undefined,
    savedBy: asked,
    now: yield* DateTime.nowAsDate,
    subscriptionId: row.id,
  });
});

export function keepClaudeUsage(userId: string, ring: KeyRing, row: ProviderKeyRow) {
  return Effect.ignore(
    Effect.flatMap(DateTime.nowAsDate, (asked) => askAndKeep(userId, ring, row, asked)).pipe(
      Effect.tapError(logStoreFailure),
    ),
  );
}

export function rereadClaudeUsage(userId: string, ring: KeyRing, row: ProviderKeyRow) {
  return Effect.ignore(Effect.tapError(askAndLift(userId, ring, row), logStoreFailure));
}
