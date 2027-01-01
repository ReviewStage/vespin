import type { KeyRing } from "@repo/database/models/provider-key-seal";
import {
  claimPlanUsageAsk,
  listProviderKeyRows,
  type ProviderKeyRow,
  setPlanStatus,
  setPlanUsageWindows,
} from "@repo/database/models/provider-key-store";
import type {
  StoredResetCredits,
  StoredUsageWindow,
} from "@repo/database/schemas/account-provider-key";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
} from "@repo/features/provider-key-wire";
import { DateTime, Duration, Effect, Option, Redacted, Schema } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import { FAN_OUT } from "../fan-out.js";
import { logStoreFailure } from "../http/store-failure.js";
import {
  CHATGPT_ACCESS,
  type ChatGptAccess,
  OPENAI_CALL_TIMEOUT,
  refreshChatGptAccess,
} from "./chatgpt-credentials.js";

export const CHATGPT_USAGE_URL = "https://chatgpt.com/backend-api/wham/usage";

const RESET_CREDITS_URL = "https://chatgpt.com/backend-api/wham/rate-limit-reset-credits";

const AVAILABLE = "available";

const ACCOUNT_HEADER = "chatgpt-account-id";

const FRESH_FOR = Duration.minutes(5);

const WINDOW_SPENT_PERCENT = 100;

const HTTP_OK = 200;

const ASKED_STATUSES: ReadonlySet<string> = new Set([
  PROVIDER_KEY_STATUS.UNVERIFIED,
  PROVIDER_KEY_STATUS.VERIFIED,
  PROVIDER_KEY_STATUS.LIMIT_REACHED,
]);

const WindowAnswerSchema = Schema.Struct({
  used_percent: Schema.Number,
  limit_window_seconds: Schema.Number,
  reset_at: Schema.Number,
});

const UsageAnswerSchema = Schema.Struct({
  rate_limit: Schema.optionalKey(
    Schema.NullOr(
      Schema.Struct({
        primary_window: Schema.optionalKey(Schema.NullOr(WindowAnswerSchema)),
        secondary_window: Schema.optionalKey(Schema.NullOr(WindowAnswerSchema)),
      }),
    ),
  ),
  rate_limit_reset_credits: Schema.optionalKey(
    Schema.NullOr(Schema.Struct({ available_count: Schema.Int })),
  ),
});

const ResetCreditsAnswerSchema = Schema.Struct({
  credits: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      status: Schema.String,
      expires_at: Schema.optionalKey(Schema.NullOr(Schema.String)),
    }),
  ),
});

interface PlanUsageRead {
  readonly windows: readonly StoredUsageWindow[];
  readonly resetCredits: StoredResetCredits | null;
}

function availableCredits(
  answer: typeof ResetCreditsAnswerSchema.Type,
): NonNullable<StoredResetCredits["credits"]> {
  return answer.credits
    .filter((credit) => credit.status === AVAILABLE)
    .map((credit) => {
      const expiresAt = credit.expires_at == null ? Number.NaN : Date.parse(credit.expires_at);

      return Number.isNaN(expiresAt) ? { id: credit.id } : { id: credit.id, expiresAt };
    })
    .sort(
      (a, b) =>
        (a.expiresAt ?? Number.POSITIVE_INFINITY) - (b.expiresAt ?? Number.POSITIVE_INFINITY),
    );
}

function storedWindow(window: typeof WindowAnswerSchema.Type): StoredUsageWindow {
  return {
    usedPercent: window.used_percent,
    ...(window.limit_window_seconds > 0
      ? { windowMins: Math.ceil(window.limit_window_seconds / 60) }
      : undefined),
    ...(window.reset_at > 0 ? { resetsAt: window.reset_at * 1000 } : undefined),
  };
}

function asPlan(
  request: HttpClientRequest.HttpClientRequest,
  access: Extract<ChatGptAccess, { readonly outcome: typeof CHATGPT_ACCESS.READY }>,
): HttpClientRequest.HttpClientRequest {
  const { chatgptAccountId } = access.plan;

  return request.pipe(
    HttpClientRequest.setHeader("accept", "application/json"),
    HttpClientRequest.bearerToken(Redacted.value(access.accessToken)),
    chatgptAccountId === undefined
      ? (same) => same
      : HttpClientRequest.setHeader(ACCOUNT_HEADER, chatgptAccountId),
  );
}

function due(row: ProviderKeyRow, since: Date): boolean {
  if (!ASKED_STATUSES.has(row.status)) return false;

  return [row.usageHeardAt, row.usageAskedAt].every(
    (at) => at === null || at.getTime() <= since.getTime(),
  );
}

export const askPlan = /* @__PURE__ */ Effect.fnUntraced(function* <A>(
  request: HttpClientRequest.HttpClientRequest,
  access: Extract<ChatGptAccess, { readonly outcome: typeof CHATGPT_ACCESS.READY }>,
  schema: Schema.Codec<A, unknown>,
) {
  const client = yield* HttpClient.HttpClient;

  const answered = yield* client.execute(asPlan(request, access)).pipe(
    Effect.flatMap((response) =>
      response.status === HTTP_OK
        ? Effect.map(response.json, Option.some)
        : Effect.succeed(Option.none()),
    ),
    Effect.scoped,
    Effect.timeout(OPENAI_CALL_TIMEOUT),
    Effect.orElseSucceed(() => Option.none<unknown>()),
  );

  return Option.flatMap(answered, Schema.decodeUnknownOption(schema));
});

const askUsage = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  ring: KeyRing,
  row: ProviderKeyRow,
) {
  const access = yield* refreshChatGptAccess(
    userId,
    row.organizationId,
    ring,
    undefined,
    row.id,
    true,
  );

  if (access.outcome !== CHATGPT_ACCESS.READY) return Option.none<PlanUsageRead>();
  const usage = yield* askPlan(HttpClientRequest.get(CHATGPT_USAGE_URL), access, UsageAnswerSchema);

  if (Option.isNone(usage)) return Option.none<PlanUsageRead>();
  const { rate_limit, rate_limit_reset_credits } = usage.value;

  const windows = [rate_limit?.primary_window, rate_limit?.secondary_window].flatMap((window) =>
    window == null ? [] : [storedWindow(window)],
  );

  const count = rate_limit_reset_credits?.available_count;

  if (count === undefined) return Option.some<PlanUsageRead>({ windows, resetCredits: null });

  const listed =
    count === 0
      ? Option.none()
      : yield* askPlan(HttpClientRequest.get(RESET_CREDITS_URL), access, ResetCreditsAnswerSchema);

  return Option.some<PlanUsageRead>({
    windows,
    resetCredits: Option.match(listed, {
      onNone: () => ({ count }),
      onSome: (answer) => ({ count, credits: availableCredits(answer) }),
    }),
  });
});

const askAndKeep = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  ring: KeyRing,
  row: ProviderKeyRow,
  now: Date,
) {
  const read = yield* askUsage(userId, ring, row);

  if (Option.isNone(read) || read.value.windows.length === 0) return false;
  const { windows, resetCredits } = read.value;
  yield* setPlanUsageWindows(userId, row.id, windows, now, resetCredits);

  return windows.every((window) => window.usedPercent < WINDOW_SPENT_PERCENT);
});

const askAndLift = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  ring: KeyRing,
  row: ProviderKeyRow,
) {
  const now = yield* DateTime.nowAsDate;
  const room = yield* askAndKeep(userId, ring, row, now);

  if (row.status !== PROVIDER_KEY_STATUS.LIMIT_REACHED || !room) return;
  yield* setPlanStatus({
    userId,
    provider: PROVIDER_KEY_PROVIDER.OPENAI,
    kind: PROVIDER_KEY_KIND.CHATGPT_OAUTH,
    status: PROVIDER_KEY_STATUS.VERIFIED,
    limitResetsAt: undefined,
    savedBy: now,
    now,
    subscriptionId: row.id,
  });
});

const askDue = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string,
  ring: KeyRing,
) {
  const rows = yield* listProviderKeyRows(userId, workspaceId, PROVIDER_KEY_KIND.CHATGPT_OAUTH);
  const now = yield* DateTime.nowAsDate;
  const since = new Date(now.getTime() - Duration.toMillis(FRESH_FOR));
  yield* Effect.forEach(
    rows.filter((row) => due(row, since)),
    (row) =>
      Effect.gen(function* () {
        if (!(yield* claimPlanUsageAsk(userId, row.id, now, since))) return;
        yield* askAndKeep(userId, ring, row, now);
      }),
    { concurrency: FAN_OUT.CHATGPT, discard: true },
  );
});

export function readChatGptUsage(userId: string, workspaceId: string, ring: KeyRing) {
  return Effect.ignore(Effect.tapError(askDue(userId, workspaceId, ring), logStoreFailure));
}

export function keepPlanUsage(userId: string, ring: KeyRing, row: ProviderKeyRow) {
  return Effect.ignore(
    Effect.flatMap(DateTime.nowAsDate, (now) => askAndKeep(userId, ring, row, now)).pipe(
      Effect.tapError(logStoreFailure),
    ),
  );
}

export function rereadPlanUsage(userId: string, ring: KeyRing, row: ProviderKeyRow) {
  return Effect.ignore(Effect.tapError(askAndLift(userId, ring, row), logStoreFailure));
}
