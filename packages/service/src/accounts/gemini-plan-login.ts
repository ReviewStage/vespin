import { createHash, randomUUID } from "node:crypto";
import { AGENT_USER, AGY_PIN } from "@repo/agent-runner/pins";
import type { DatabaseServices } from "@repo/database/core/query";
import {
  beginGeminiPlanLogin,
  claimGeminiPlanLoginCode,
  dropGeminiPlanLogin,
  dropGeminiPlanLogins,
  type GeminiPlanLanding,
  type GeminiPlanLoginOwner,
  type GeminiPlanLoginRow,
  readGeminiPlanLogin,
  recordGeminiPlanLoginCommand,
  recordGeminiPlanLoginSandbox,
  settleGeminiPlanLogin,
  withGeminiPlanLoginLocked,
} from "@repo/database/models/gemini-plan-login-store";
import type { KeyRing } from "@repo/database/models/provider-key-seal";
import { saveProviderKey } from "@repo/database/models/provider-key-store";
import type { TaskStoreFailure } from "@repo/database/models/task-store";
import {
  GEMINI_PLAN_LOGIN,
  GEMINI_PLAN_REFUSAL,
  type GeminiPlanLoginOutcome,
  type GeminiPlanLoginStartAnswer,
  type GeminiPlanRefusal,
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
} from "@repo/features/provider-key-wire";
import { shellQuoted } from "@repo/features/shell-quote";
import {
  type CommandExit,
  type ImageNotReady,
  SANDBOX_CAPABILITY,
  Sandbox,
  type SandboxError,
  type SandboxUnavailable,
  SandboxUnsupported,
} from "@repo/sandbox";
import {
  Data,
  DateTime,
  Deferred,
  Duration,
  Effect,
  Match,
  Option,
  Redacted,
  Schedule,
  Schema,
} from "effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import type { AgentBaseSeam, AgentSnapshotSource } from "../agents/coder-host/agent-image.js";
import { type CredentialFolder, withCredentialFolder } from "../agents/credential-folder.js";
import { onAccountSandbox } from "../agents/sandbox-placement.js";
import { afterResponse } from "../http/after-response.js";
import {
  AGY_BOX_ENV,
  AGY_HOME,
  AGY_INSTALLED,
  agyFilesIn,
  agyRun,
  planBoxClaimed,
  planBoxDeleted,
  planBoxDeletedLater,
} from "./gemini-plan-box.js";
import { sealGeminiPlan } from "./gemini-plan-credential.js";
import { keepSignedInUsage, type SignedInPlan } from "./gemini-usage.js";
import { readWithinWait } from "./plan-usage-refresh.js";
import { providerKeyRejected } from "./provider-key-rejected.js";

const LOGIN_LIFETIME = Duration.minutes(10);

const SIGN_IN_WAIT = Duration.minutes(1);

const POLL_INTERVAL_SECONDS = 3;

const EXIT_READ = Duration.millis(500);

const ADDRESS_WAIT = { WHOLE: Duration.seconds(5), EACH: Duration.millis(200) } as const;

const CODE_WAIT = Duration.seconds(4);

const SANDBOX_NAME = "gemini-login-";

const FIRST_USAGE_WAIT = Duration.seconds(4);

const SANDBOX_PURPOSE = "gemini-plan-login";

const LOGIN_OUTPUT = `${AGY_HOME}/agy-login.out`;

const SIGN_IN_ADDRESS = /https:\/\/accounts\.google\.com\/[^\s"'<>]+(?=\s)/u;

const AGY_REFUSALS = [
  ['token exchange failed: oauth2: "invalid_grant"', GEMINI_PLAN_REFUSAL.CODE_REJECTED],
  ['token exchange failed: Post "', GEMINI_PLAN_REFUSAL.GOOGLE_UNREACHABLE],
  ["token exchange failed:", GEMINI_PLAN_REFUSAL.EXCHANGE_FAILED],
  ["login cancelled: no authorization code", GEMINI_PLAN_REFUSAL.CODE_MISSING],
  ["logged in, but couldn't", GEMINI_PLAN_REFUSAL.CREDENTIALS_UNSAVED],
] as const;

const MAX_FILE_BYTES = 65_536;

const GEMINI_PLAN_HINT = "Google AI";

const GOOGLE_USERINFO_URL = "https://www.googleapis.com/oauth2/v2/userinfo";

const USERINFO_TIMEOUT = Duration.seconds(3);

const HTTP_OK = 200;

const EmailClaimSchema = Schema.Struct({
  email: Schema.optionalKey(Schema.NonEmptyString),
});

const LoginFileIdentityJson = Schema.fromJsonString(
  Schema.Struct({
    email: Schema.optionalKey(Schema.NonEmptyString),
    id_token: Schema.optionalKey(Schema.NonEmptyString),
    idToken: Schema.optionalKey(Schema.NonEmptyString),
  }),
);

const JwtEmailClaimsJson = Schema.fromJsonString(EmailClaimSchema);

const AccessTokenJson = Schema.fromJsonString(
  Schema.Struct({
    access_token: Schema.optionalKey(Schema.NonEmptyString),
  }),
);

const LOGIN_STEP = {
  OUTPUT_READ: "output-read",
  FILES_READ: "files-read",
  CODE_HANDED: "code-handed",
} as const;

type LoginStep = (typeof LOGIN_STEP)[keyof typeof LOGIN_STEP];

class LoginCommandFailed extends Data.TaggedError("LoginCommandFailed")<{
  readonly step: LoginStep;
  readonly exitCode: number;
}> {}

type LoginFailure = LoginCommandFailed | SandboxError;

export interface GeminiPlanPoll {
  readonly outcome: GeminiPlanLoginOutcome;
  readonly refusal?: GeminiPlanRefusal;
  readonly loginUrl?: string;
  readonly connectedNow: boolean;
  readonly workspaceId?: string;
}

type LoginRejection =
  | { readonly outcome: typeof GEMINI_PLAN_LOGIN.EXPIRED; readonly refusal?: never }
  | { readonly outcome: typeof GEMINI_PLAN_LOGIN.REFUSED; readonly refusal: GeminiPlanRefusal };

type LoginSettlement =
  | { readonly outcome: typeof GEMINI_PLAN_LOGIN.CONNECTED; readonly refusal?: never }
  | LoginRejection;

const EXPIRED: LoginRejection = { outcome: GEMINI_PLAN_LOGIN.EXPIRED };

const refusedFor = (refusal: GeminiPlanRefusal): LoginRejection => ({
  outcome: GEMINI_PLAN_LOGIN.REFUSED,
  refusal,
});

const planLoginRejected = (userId: string, { outcome, refusal }: LoginRejection) =>
  providerKeyRejected(userId, {
    provider: PROVIDER_KEY_PROVIDER.GOOGLE,
    kind: PROVIDER_KEY_KIND.GEMINI_PLAN,
    rejection: outcome,
    reason: refusal,
  });

function sandboxNameOf(loginId: string): string {
  return `${SANDBOX_NAME}${createHash("sha256").update(loginId).digest("hex").slice(0, 32)}`;
}

function readFilesScript(folder: CredentialFolder): string {
  const { token, authState } = agyFilesIn(folder);

  return [token, authState]
    .map(
      (file) =>
        `if [ -s ${shellQuoted(file)} ] && [ "$(stat -c %s ${shellQuoted(file)})" -le ${MAX_FILE_BYTES} ]; then base64 -w0 ${shellQuoted(file)}; fi; echo`,
    )
    .join("\n");
}

function loginScript(folder: CredentialFolder): string {
  return [
    `exec > ${shellQuoted(LOGIN_OUTPUT)} 2>&1`,
    `${AGY_INSTALLED} || exit`,
    agyRun(folder, ["acp", "--login"]),
  ].join("\n");
}

function fileOf(line: string | undefined): string | undefined {
  if (line === undefined || line === "") return undefined;
  const bytes = Buffer.from(line, "base64");

  return bytes.length === 0 || bytes.length > MAX_FILE_BYTES ? undefined : bytes.toString("utf8");
}

function failureSaid(failure: LoginFailure): string {
  return Match.value(failure).pipe(
    Match.tag("LoginCommandFailed", (failed) => `${failed.step} exited ${failed.exitCode}`),
    Match.orElse((failed) => `${failed._tag}: ${failed.message}`),
  );
}

const loginFailureLogged = (what: string) => (failure: LoginFailure) =>
  Effect.logWarning(`A Google AI plan login's ${what} failed: ${failureSaid(failure)}`);

const agyExitLogged = (exit: Option.Option<CommandExit>) =>
  Option.match(
    Option.filter(exit, (code) => code !== null && code !== 0),
    {
      onNone: () => Effect.void,
      onSome: (code) => Effect.logWarning(`A Google AI plan login's agy exited ${code}`),
    },
  );

const asRoot = (
  sandboxName: string,
  step: LoginStep,
  scriptIn: (folder: CredentialFolder) => string,
) =>
  Effect.flatMap(Sandbox, (api) =>
    api.run(
      sandboxName,
      withCredentialFolder(api, (folder) => ({
        command: "sudo",
        args: ["-n", "sh", "-c", scriptIn(folder)],
      })),
    ),
  ).pipe(
    Effect.flatMap((ran) =>
      ran.exitCode === 0
        ? Effect.succeed(ran.stdout)
        : Effect.fail(new LoginCommandFailed({ step, exitCode: ran.exitCode })),
    ),
  );

const outputRead = (sandboxName: string) =>
  asRoot(sandboxName, LOGIN_STEP.OUTPUT_READ, () => `cat ${shellQuoted(LOGIN_OUTPUT)}`);

const refusalIn = (printed: string): GeminiPlanRefusal =>
  AGY_REFUSALS.find(([said]) => printed.includes(said))?.[1] ?? GEMINI_PLAN_REFUSAL.UNRECOGNIZED;

const refusalPrinted = (sandboxName: string) =>
  outputRead(sandboxName).pipe(
    Effect.tapError(loginFailureLogged("output read")),
    Effect.match({ onFailure: () => GEMINI_PLAN_REFUSAL.OUTPUT_UNREAD, onSuccess: refusalIn }),
  );

const addressIn = (printed: Option.Option<string>) =>
  Option.flatMap(printed, (text) => Option.fromNullishOr(SIGN_IN_ADDRESS.exec(text)?.[0]));

const addressPrinted = (sandboxName: string) =>
  outputRead(sandboxName).pipe(
    Effect.option,
    Effect.map(addressIn),
    Effect.repeat({ schedule: Schedule.spaced(ADDRESS_WAIT.EACH), until: Option.isSome }),
  );

const codeHanded = (sandboxName: string, commandId: string, typed: string) =>
  Effect.flatMap(Sandbox, (api) =>
    api.commandInput(sandboxName, commandId, {
      bytes: new TextEncoder().encode(`${typed}\n`),
      close: false,
    }),
  );

const baseRefused = (failure: SandboxUnavailable | ImageNotReady) =>
  Effect.as(
    Effect.logWarning(`A Google AI plan login found no agent base: ${failure.message}`),
    Option.none<AgentSnapshotSource>(),
  );

const loginBase = (fromBase: AgentBaseSeam) =>
  fromBase(Effect.succeed).pipe(
    Effect.map(Option.some),
    Effect.catchTags({ SandboxUnavailable: baseRefused, ImageNotReady: baseRefused }),
  );

const loginStarted = (
  owner: GeminiPlanLoginOwner,
  label: string,
  base: AgentSnapshotSource,
  fromBase: AgentBaseSeam,
) =>
  Effect.gen(function* () {
    const api = yield* Sandbox;

    const created = (from: AgentSnapshotSource) =>
      planBoxClaimed(
        from,
        { label, purpose: SANDBOX_PURPOSE, lifetime: LOGIN_LIFETIME },
        {
          takes: (sandboxName) => recordGeminiPlanLoginSandbox(owner, sandboxName),
          returns: recordGeminiPlanLoginSandbox(owner, label),
        },
      );

    const { name } = yield* created(base).pipe(
      Effect.catchTag("SnapshotGone", () => fromBase(created)),
    );

    const commandId = yield* api
      .start(
        name,
        withCredentialFolder(api, (folder) => ({
          user: AGENT_USER,
          command: "sh",
          args: ["-c", loginScript(folder)],
          cwd: AGY_HOME,
          env: AGY_BOX_ENV,
          stdin: true,
        })),
      )
      .pipe(Effect.tapError(() => planBoxDeleted(name)));

    return { name, commandId };
  });

const loginProvisioned = (
  owner: GeminiPlanLoginOwner,
  label: string,
  base: AgentSnapshotSource,
  fromBase: AgentBaseSeam,
) =>
  Effect.gen(function* () {
    const started = yield* loginStarted(owner, label, base, fromBase).pipe(
      Effect.tapError(loginFailureLogged("sandbox start")),
      Effect.option,
    );

    if (Option.isNone(started)) {
      const settled = yield* settleGeminiPlanLogin(owner, GEMINI_PLAN_LOGIN.REFUSED);

      if (settled) {
        yield* planLoginRejected(owner.userId, refusedFor(GEMINI_PLAN_REFUSAL.SANDBOX_FAILED));
      }

      return Option.none<string>();
    }

    const { name, commandId } = started.value;

    const recorded = yield* recordGeminiPlanLoginCommand(owner, name, commandId).pipe(
      Effect.tapError(() => planBoxDeleted(name)),
    );

    if (recorded) return Option.some(name);
    yield* planBoxDeleted(name);

    return Option.none<string>();
  });

export const startGeminiPlanLogin = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string,
  fromBase: AgentBaseSeam,
  landing: GeminiPlanLanding = {},
) {
  const api = yield* Sandbox;

  if (!api.capabilities.stdin) {
    return yield* new SandboxUnsupported({
      capability: SANDBOX_CAPABILITY.STDIN,
      provider: api.provider,
    });
  }

  const base = yield* loginBase(fromBase);

  if (Option.isNone(base)) return Option.none<GeminiPlanLoginStartAnswer>();

  const owner: GeminiPlanLoginOwner = { userId, loginId: randomUUID() };
  const sandboxName = sandboxNameOf(owner.loginId);
  const now = yield* DateTime.nowAsDate;
  const expiresAt = new Date(now.getTime() + Duration.toMillis(LOGIN_LIFETIME));

  const dropped = yield* beginGeminiPlanLogin(
    owner,
    workspaceId,
    sandboxName,
    landing,
    expiresAt,
    now,
  );

  yield* Effect.forEach(dropped, planBoxDeletedLater, { discard: true });

  const provisioned = yield* Deferred.make<
    Option.Option<string>,
    Effect.Error<ReturnType<typeof loginProvisioned>>
  >();

  yield* afterResponse(
    "A Google AI plan login's sandbox",
    loginProvisioned(owner, sandboxName, base.value, fromBase).pipe(
      Effect.onExit((exit) => Deferred.done(provisioned, exit)),
      Effect.asVoid,
    ),
  );

  const loginUrl = yield* Deferred.await(provisioned).pipe(
    Effect.catch(() => Effect.succeedNone),
    Effect.flatMap(Option.match({ onNone: () => Effect.succeedNone, onSome: addressPrinted })),
    Effect.timeoutOption(ADDRESS_WAIT.WHOLE),
    Effect.map(Option.flatten),
  );

  const start: GeminiPlanLoginStartAnswer = {
    loginId: owner.loginId,
    intervalSeconds: POLL_INTERVAL_SECONDS,
    expiresAt: expiresAt.getTime(),
    ...(Option.isSome(loginUrl) ? { loginUrl: loginUrl.value } : undefined),
  };

  return Option.some(start);
}, onAccountSandbox);

interface LoginFiles {
  readonly token: string;
  readonly authState: string | undefined;
}

const loginFilesIn = (printed: string): Option.Option<LoginFiles> => {
  const [tokenLine, authStateLine] = printed.split("\n");
  const token = fileOf(tokenLine);

  return token === undefined
    ? Option.none()
    : Option.some({ token, authState: fileOf(authStateLine) });
};

function normalizedEmail(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();

  return trimmed.includes("@") ? trimmed : undefined;
}

function emailInJwt(token: string | undefined): string | undefined {
  if (token === undefined) return undefined;
  const payload = token.split(".")[1];

  if (payload === undefined) return undefined;

  const claims = Schema.decodeUnknownOption(JwtEmailClaimsJson)(
    Buffer.from(payload, "base64url").toString("utf8"),
  );

  return Option.isSome(claims) ? normalizedEmail(claims.value.email) : undefined;
}

function emailInLoginFile(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const parsed = Schema.decodeUnknownOption(LoginFileIdentityJson)(raw);

  if (Option.isNone(parsed)) return undefined;

  return (
    normalizedEmail(parsed.value.email) ?? emailInJwt(parsed.value.id_token ?? parsed.value.idToken)
  );
}

const fetchGoogleUserinfoEmail = /* @__PURE__ */ Effect.fnUntraced(function* (
  accessToken: Redacted.Redacted<string>,
) {
  const client = yield* HttpClient.HttpClient;

  const request = HttpClientRequest.get(GOOGLE_USERINFO_URL).pipe(
    HttpClientRequest.setHeader("accept", "application/json"),
    HttpClientRequest.bearerToken(Redacted.value(accessToken)),
  );

  const email = yield* client.execute(request).pipe(
    Effect.flatMap((response) =>
      response.status === HTTP_OK
        ? Effect.flatMap(response.json, Schema.decodeUnknownEffect(EmailClaimSchema))
        : Effect.succeed<typeof EmailClaimSchema.Type>({}),
    ),
    Effect.scoped,
    Effect.timeout(USERINFO_TIMEOUT),
    Effect.map((answer) => normalizedEmail(answer.email)),
    Effect.option,
  );

  return Option.getOrUndefined(email);
});

const geminiPlanEmailOf = /* @__PURE__ */ Effect.fnUntraced(function* (files: LoginFiles) {
  const fromFiles = emailInLoginFile(files.authState) ?? emailInLoginFile(files.token);

  if (fromFiles !== undefined) return fromFiles;

  const token = Schema.decodeUnknownOption(AccessTokenJson)(files.token);

  if (Option.isNone(token) || token.value.access_token === undefined) return undefined;

  return yield* fetchGoogleUserinfoEmail(Redacted.make(token.value.access_token));
});

const signInKept = (
  owner: GeminiPlanLoginOwner,
  landing: GeminiPlanLoginRow,
  ring: KeyRing,
  files: LoginFiles,
  now: Date,
  accountEmail: string | undefined,
) =>
  saveProviderKey({
    userId: owner.userId,
    workspaceId: landing.organizationId,
    provider: PROVIDER_KEY_PROVIDER.GOOGLE,
    kind: PROVIDER_KEY_KIND.GEMINI_PLAN,
    sealed: sealGeminiPlan(ring, owner.userId, files, AGY_PIN.VERSION),
    hint: GEMINI_PLAN_HINT,
    fastAccess: null,
    now,
    placement: {
      add: landing.adds,
      ...(landing.replaces === null ? undefined : { subscriptionId: landing.replaces }),
      ...(accountEmail === undefined ? undefined : { accountEmail }),
    },
  });

const answerIn = (
  row: GeminiPlanLoginRow,
  outcome: GeminiPlanLoginOutcome,
  more?: Partial<GeminiPlanPoll>,
): GeminiPlanPoll => ({ outcome, connectedNow: false, workspaceId: row.organizationId, ...more });

const CANCELED: GeminiPlanPoll = { outcome: GEMINI_PLAN_LOGIN.CANCELED, connectedNow: false };

const firstUsageKept = (userId: string, plan: SignedInPlan, sandboxName: string) =>
  readWithinWait(
    Effect.ensuring(keepSignedInUsage(userId, plan, sandboxName), planBoxDeletedLater(sandboxName)),
    FIRST_USAGE_WAIT,
  );

const loginSettled = Effect.fnUntraced(function* (
  owner: GeminiPlanLoginOwner,
  seen: GeminiPlanLoginRow,
  settlement: LoginSettlement,
  kept: Effect.Effect<
    SignedInPlan | undefined,
    TaskStoreFailure,
    DatabaseServices
  > = Effect.undefined,
) {
  const { answer, settledNow, plan } = yield* withGeminiPlanLoginLocked(
    owner,
    Effect.fnUntraced(function* (locked) {
      const standing = (answer: GeminiPlanPoll) => ({
        answer,
        settledNow: false,
        plan: undefined,
      });

      if (Option.isNone(locked)) return standing(CANCELED);
      const row = locked.value;

      if (row.outcome !== null) return standing(answerIn(row, row.outcome));

      if (seen.codeSentAt === null && row.codeSentAt !== null) {
        return standing(answerIn(row, GEMINI_PLAN_LOGIN.SIGNING_IN));
      }

      const plan = yield* kept;
      const { outcome, ...refused } = settlement;
      yield* settleGeminiPlanLogin(owner, outcome);

      return { answer: answerIn(row, outcome, refused), settledNow: true, plan };
    }),
  );

  if (!settledNow) return answer;

  if (plan === undefined) yield* planBoxDeletedLater(seen.sandboxName);
  else yield* firstUsageKept(owner.userId, plan, seen.sandboxName);

  if (settlement.outcome === GEMINI_PLAN_LOGIN.CONNECTED) return { ...answer, connectedNow: true };
  yield* planLoginRejected(owner.userId, settlement);

  return answer;
});

const isLapsed = (row: GeminiPlanLoginRow, now: Date) => now.getTime() >= row.expiresAt.getTime();

export const pollGeminiPlanLogin = /* @__PURE__ */ Effect.fnUntraced(function* (
  owner: GeminiPlanLoginOwner,
  ring: KeyRing,
) {
  const read = yield* readGeminiPlanLogin(owner);

  if (Option.isNone(read)) return CANCELED;
  const row = read.value;

  if (row.outcome !== null) return answerIn(row, row.outcome);
  const now = yield* DateTime.nowAsDate;

  if (isLapsed(row, now)) return yield* loginSettled(owner, row, EXPIRED);

  if (row.commandId === null) return answerIn(row, GEMINI_PLAN_LOGIN.STARTING);
  const api = yield* Sandbox;

  const exit = yield* api
    .commandExit(row.sandboxName, row.commandId, EXIT_READ)
    .pipe(Effect.tapError(loginFailureLogged("exit read")), Effect.option);

  const ended = Option.isSome(exit) && exit.value !== null;

  const refused = (refusal: GeminiPlanRefusal) =>
    Effect.andThen(agyExitLogged(exit), loginSettled(owner, row, refusedFor(refusal)));

  const refusedByAgy = Effect.flatMap(refusalPrinted(row.sandboxName), refused);

  if (row.codeSentAt === null) {
    if (ended) return yield* refusedByAgy;

    const address = yield* outputRead(row.sandboxName).pipe(
      Effect.tapError(loginFailureLogged("output read")),
      Effect.option,
      Effect.map(addressIn),
    );

    return Option.isNone(address)
      ? answerIn(row, GEMINI_PLAN_LOGIN.STARTING)
      : answerIn(row, GEMINI_PLAN_LOGIN.AWAITING_CODE, { loginUrl: address.value });
  }

  const printed = yield* asRoot(row.sandboxName, LOGIN_STEP.FILES_READ, readFilesScript).pipe(
    Effect.tapError(loginFailureLogged("files read")),
    Effect.option,
  );

  const files = Option.flatMap(printed, loginFilesIn);

  if (Option.isSome(files)) {
    const accountEmail = yield* geminiPlanEmailOf(files.value);

    return yield* loginSettled(
      owner,
      row,
      { outcome: GEMINI_PLAN_LOGIN.CONNECTED },
      Effect.map(
        signInKept(owner, row, ring, files.value, now, accountEmail),
        (subscriptionId) => ({ subscriptionId, savedAt: now }),
      ),
    );
  }

  if (Option.isSome(printed) && Option.isSome(exit) && exit.value === 0) {
    yield* Effect.logError("agy wrote no login file");

    return yield* refused(GEMINI_PLAN_REFUSAL.LOGIN_FILE_MISSING);
  }

  if (ended) return yield* refusedByAgy;

  const waited = now.getTime() - row.codeSentAt.getTime() >= Duration.toMillis(SIGN_IN_WAIT);

  return waited
    ? yield* refused(GEMINI_PLAN_REFUSAL.TIMED_OUT)
    : answerIn(row, GEMINI_PLAN_LOGIN.SIGNING_IN);
}, onAccountSandbox);

const codeSent = Effect.fnUntraced(function* (
  owner: GeminiPlanLoginOwner,
  code: Redacted.Redacted<string>,
) {
  const unsent = (answer: GeminiPlanPoll) => ({ sent: false, answer }) as const;
  const read = yield* readGeminiPlanLogin(owner);

  if (Option.isNone(read)) return unsent(CANCELED);
  const row = read.value;

  if (row.outcome !== null) return unsent(answerIn(row, row.outcome));

  if (row.commandId === null) return unsent(answerIn(row, GEMINI_PLAN_LOGIN.STARTING));

  const now = yield* DateTime.nowAsDate;

  if (isLapsed(row, now)) {
    return unsent(yield* loginSettled(owner, row, EXPIRED));
  }

  const typed = Redacted.value(code).replace(/\s/gu, "");

  if (typed === "") return unsent(answerIn(row, GEMINI_PLAN_LOGIN.AWAITING_CODE));

  const signingIn = answerIn(row, GEMINI_PLAN_LOGIN.SIGNING_IN);

  if (!(yield* claimGeminiPlanLoginCode(owner, now))) return unsent(signingIn);

  const sent = yield* codeHanded(row.sandboxName, row.commandId, typed).pipe(
    Effect.tapError(loginFailureLogged("code handoff")),
    Effect.option,
  );

  if (Option.isNone(sent)) {
    const claimed = { ...row, codeSentAt: now };

    return unsent(yield* loginSettled(owner, claimed, refusedFor(GEMINI_PLAN_REFUSAL.CODE_UNSENT)));
  }

  return {
    sent: true,
    answer: signingIn,
    sandboxName: row.sandboxName,
    commandId: row.commandId,
  } as const;
});

export const sendGeminiPlanLoginCode = /* @__PURE__ */ Effect.fnUntraced(function* (
  owner: GeminiPlanLoginOwner,
  code: Redacted.Redacted<string>,
  ring: KeyRing,
) {
  const [spent, handed] = yield* Effect.timed(codeSent(owner, code));

  if (!handed.sent) return handed.answer;

  const api = yield* Sandbox;

  const waited = yield* api
    .commandExit(handed.sandboxName, handed.commandId, CODE_WAIT)
    .pipe(Effect.ignore, Effect.timeoutOption(Duration.subtract(CODE_WAIT, spent)));

  if (Option.isNone(waited)) return handed.answer;

  return yield* pollGeminiPlanLogin(owner, ring);
}, onAccountSandbox);

export const cancelGeminiPlanLogin = /* @__PURE__ */ Effect.fnUntraced(function* (
  owner: GeminiPlanLoginOwner,
) {
  const dropped = yield* dropGeminiPlanLogin(owner);

  if (Option.isSome(dropped)) yield* planBoxDeletedLater(dropped.value);
}, onAccountSandbox);

export const geminiPlanLoginsDropped = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string,
  subscriptionId?: string,
) {
  const dropped = yield* dropGeminiPlanLogins(userId, workspaceId, subscriptionId);
  yield* Effect.forEach(dropped, planBoxDeletedLater, { discard: true });
}, onAccountSandbox);
