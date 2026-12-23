import { createHash, randomUUID } from "node:crypto";
import { agyInstallScript, agyPath } from "@repo/agent-runner/agy-install";
import { AGENT_USER, AGY_FOLDER, AGY_PIN } from "@repo/agent-runner/pins";
import {
  beginGeminiPlanLogin,
  dropGeminiPlanLogin,
  dropGeminiPlanLogins,
  type GeminiPlanLanding,
  type GeminiPlanLoginOwner,
  type GeminiPlanLoginRow,
  recordGeminiPlanLoginCodeSent,
  recordGeminiPlanLoginCommand,
  settleGeminiPlanLogin,
  withGeminiPlanLoginLocked,
} from "@repo/database/models/gemini-plan-login-store";
import type { KeyRing } from "@repo/database/models/provider-key-seal";
import { saveProviderKey } from "@repo/database/models/provider-key-store";
import {
  GEMINI_PLAN_LOGIN,
  type GeminiPlanLoginOutcome,
  type GeminiPlanLoginSettled,
  type GeminiPlanLoginStartAnswer,
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
} from "@repo/features/provider-key-wire";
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
} from "effect";
import type { AgentBaseSeam, AgentSnapshotSource } from "../agents/coder-host/agent-image.js";
import { leftBehindRecorded } from "../agents/sandbox-left-behind.js";
import { onAccountSandbox } from "../agents/sandbox-placement.js";
import { afterResponse } from "../http/after-response.js";
import { sealGeminiPlan } from "./gemini-plan-credential.js";
import { providerKeyRejected } from "./provider-key-rejected.js";

const LOGIN_LIFETIME = Duration.minutes(10);

const SIGN_IN_WAIT = Duration.minutes(1);

const POLL_INTERVAL_SECONDS = 3;

const EXIT_READ = Duration.millis(500);

const ADDRESS_WAIT = { WHOLE: Duration.seconds(5), EACH: Duration.millis(200) } as const;

const CODE_WAIT = Duration.seconds(4);

const SANDBOX_NAME = "gemini-login-";

const SANDBOX_TAG = { PURPOSE: "purpose", GEMINI_PLAN_LOGIN: "gemini-plan-login" } as const;

const AGY_HOME = `/home/${AGENT_USER}`;

const AGY_STATE = `${AGY_HOME}/${AGY_FOLDER.IN_HOME}`;

const AGY_FILES = {
  TOKEN: `${AGY_STATE}/${AGY_PIN.LOGIN_FILES.TOKEN}`,
  AUTH_STATE: `${AGY_STATE}/${AGY_PIN.LOGIN_FILES.AUTH_STATE}`,
} as const;

const LOGIN_OUTPUT = `${AGY_HOME}/agy-login.out`;

const SIGN_IN_ADDRESS = /https:\/\/accounts\.google\.com\/[^\s"'<>]+(?=\s)/u;

const MAX_FILE_BYTES = 65_536;

const LOGIN_ENV = {
  HOME: AGY_HOME,
  USER: AGENT_USER,
  LOGNAME: AGENT_USER,
  AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "true",
  AGY_CLI_DISABLE_AUTO_UPDATE: "true",
} as const;

const GEMINI_PLAN_HINT = "Google AI";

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
  readonly loginUrl?: string;
  readonly connectedNow: boolean;
  readonly workspaceId?: string;
}

const planLoginRejected = (
  userId: string,
  rejection: Exclude<GeminiPlanLoginSettled, typeof GEMINI_PLAN_LOGIN.CONNECTED>,
) =>
  providerKeyRejected(userId, {
    provider: PROVIDER_KEY_PROVIDER.GOOGLE,
    kind: PROVIDER_KEY_KIND.GEMINI_PLAN,
    rejection,
  });

function sandboxNameOf(loginId: string): string {
  return `${SANDBOX_NAME}${createHash("sha256").update(loginId).digest("hex").slice(0, 32)}`;
}

function quoted(value: string): string {
  return `'${value.replaceAll("'", `'"'"'`)}'`;
}

function readFilesScript(): string {
  return [AGY_FILES.TOKEN, AGY_FILES.AUTH_STATE]
    .map(
      (file) =>
        `if [ -s ${quoted(file)} ] && [ "$(stat -c %s ${quoted(file)})" -le ${MAX_FILE_BYTES} ]; then base64 -w0 ${quoted(file)}; fi; echo`,
    )
    .join("\n");
}

function loginScript(): string {
  return [
    `exec > ${quoted(LOGIN_OUTPUT)} 2>&1`,
    `[ -x ${quoted(agyPath())} ] || sudo -n sh -c ${quoted(agyInstallScript())} < /dev/null || exit`,
    `exec ${quoted(agyPath())} acp --login`,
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

const asRoot = (sandboxName: string, step: LoginStep, script: string) =>
  Effect.flatMap(Sandbox, (api) =>
    api.run(sandboxName, { command: "sudo", args: ["-n", "sh", "-c", script] }),
  ).pipe(
    Effect.flatMap((ran) =>
      ran.exitCode === 0
        ? Effect.succeed(ran.stdout)
        : Effect.fail(new LoginCommandFailed({ step, exitCode: ran.exitCode })),
    ),
  );

const outputRead = (sandboxName: string) =>
  asRoot(sandboxName, LOGIN_STEP.OUTPUT_READ, `cat ${quoted(LOGIN_OUTPUT)}`);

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

const sandboxDeleted = (sandboxName: string) =>
  Effect.flatMap(Sandbox, (api) => api.delete(sandboxName)).pipe(
    Effect.catch(loginFailureLogged("sandbox delete")),
  );

const sandboxDeletedLater = (sandboxName: string) =>
  afterResponse("A Google AI plan login's sandbox delete", sandboxDeleted(sandboxName));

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

const loginStarted = (label: string, base: AgentSnapshotSource, fromBase: AgentBaseSeam) =>
  Effect.gen(function* () {
    const api = yield* Sandbox;

    const created = (from: AgentSnapshotSource) =>
      leftBehindRecorded(api)(
        api.create({
          label,
          from: { snapshotId: from.snapshotId },
          tags: { [SANDBOX_TAG.PURPOSE]: SANDBOX_TAG.GEMINI_PLAN_LOGIN },
          env: {},
          lifetime: LOGIN_LIFETIME,
        }),
      );

    const { name } = yield* created(base).pipe(
      Effect.catchTag("SnapshotGone", () => fromBase(created)),
    );

    const commandId = yield* api
      .start(name, {
        user: AGENT_USER,
        command: "sh",
        args: ["-c", loginScript()],
        cwd: AGY_HOME,
        env: LOGIN_ENV,
        stdin: true,
      })
      .pipe(Effect.tapError(() => sandboxDeleted(name)));

    return { name, commandId };
  });

const loginProvisioned = (
  owner: GeminiPlanLoginOwner,
  label: string,
  base: AgentSnapshotSource,
  fromBase: AgentBaseSeam,
) =>
  Effect.gen(function* () {
    const started = yield* loginStarted(label, base, fromBase).pipe(
      Effect.tapError(loginFailureLogged("sandbox start")),
      Effect.option,
    );

    if (Option.isNone(started)) {
      const settled = yield* settleGeminiPlanLogin(owner, GEMINI_PLAN_LOGIN.REFUSED);

      if (settled) yield* planLoginRejected(owner.userId, GEMINI_PLAN_LOGIN.REFUSED);

      return Option.none<string>();
    }

    const { name, commandId } = started.value;

    const recorded = yield* recordGeminiPlanLoginCommand(owner, name, commandId).pipe(
      Effect.tapError(() => sandboxDeleted(name)),
    );

    if (recorded) return Option.some(name);
    yield* sandboxDeleted(name);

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

  yield* Effect.forEach(dropped, sandboxDeletedLater, { discard: true });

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

const signInKept = (
  owner: GeminiPlanLoginOwner,
  landing: GeminiPlanLoginRow,
  ring: KeyRing,
  printed: string,
  now: Date,
) =>
  Effect.gen(function* () {
    const [tokenLine, authStateLine] = printed.split("\n");
    const token = fileOf(tokenLine);

    if (token === undefined) return false;
    const authState = fileOf(authStateLine);

    const sealed = sealGeminiPlan(ring, owner.userId, { token, authState }, AGY_PIN.VERSION);

    yield* saveProviderKey(
      owner.userId,
      landing.organizationId,
      PROVIDER_KEY_PROVIDER.GOOGLE,
      PROVIDER_KEY_KIND.GEMINI_PLAN,
      sealed,
      GEMINI_PLAN_HINT,
      null,
      now,
      null,
      {
        add: landing.adds,
        ...(landing.replaces === null ? undefined : { subscriptionId: landing.replaces }),
      },
    );

    return true;
  });

export const pollGeminiPlanLogin = /* @__PURE__ */ Effect.fnUntraced(function* (
  owner: GeminiPlanLoginOwner,
  ring: KeyRing,
) {
  return yield* withGeminiPlanLoginLocked(
    owner,
    Effect.fnUntraced(function* (locked) {
      const answer = (outcome: GeminiPlanLoginOutcome, more?: Partial<GeminiPlanPoll>) =>
        ({
          outcome,
          connectedNow: false,
          ...(Option.isSome(locked) && { workspaceId: locked.value.organizationId }),
          ...more,
        }) satisfies GeminiPlanPoll;

      if (Option.isNone(locked)) return answer(GEMINI_PLAN_LOGIN.CANCELED);
      const row = locked.value;

      if (row.outcome !== null) return answer(row.outcome);
      const api = yield* Sandbox;

      const settle = Effect.fnUntraced(function* (outcome: GeminiPlanLoginSettled) {
        yield* settleGeminiPlanLogin(owner, outcome);
        yield* sandboxDeletedLater(row.sandboxName);

        if (outcome === GEMINI_PLAN_LOGIN.CONNECTED) return answer(outcome, { connectedNow: true });
        yield* planLoginRejected(owner.userId, outcome);

        return answer(outcome);
      });

      const now = yield* DateTime.nowAsDate;

      if (now.getTime() >= row.expiresAt.getTime()) return yield* settle(GEMINI_PLAN_LOGIN.EXPIRED);

      if (row.commandId === null) return answer(GEMINI_PLAN_LOGIN.STARTING);

      yield* Effect.ignore(api.touch(row.sandboxName));

      const exit = yield* api
        .commandExit(row.sandboxName, row.commandId, EXIT_READ)
        .pipe(Effect.tapError(loginFailureLogged("exit read")), Effect.option);

      const ended = Option.isSome(exit) && exit.value !== null;

      if (row.codeSentAt === null) {
        const address = yield* outputRead(row.sandboxName).pipe(
          Effect.tapError(loginFailureLogged("output read")),
          Effect.option,
          Effect.map(addressIn),
        );

        if (ended)
          return yield* Effect.andThen(agyExitLogged(exit), settle(GEMINI_PLAN_LOGIN.REFUSED));

        return Option.isNone(address)
          ? answer(GEMINI_PLAN_LOGIN.STARTING)
          : answer(GEMINI_PLAN_LOGIN.AWAITING_CODE, { loginUrl: address.value });
      }

      const printed = yield* asRoot(row.sandboxName, LOGIN_STEP.FILES_READ, readFilesScript()).pipe(
        Effect.tapError(loginFailureLogged("files read")),
        Effect.option,
      );

      if (Option.isSome(printed) && (yield* signInKept(owner, row, ring, printed.value, now))) {
        return yield* settle(GEMINI_PLAN_LOGIN.CONNECTED);
      }

      if (Option.isSome(printed) && Option.isSome(exit) && exit.value === 0) {
        yield* Effect.logError(`agy wrote no login file at ${AGY_FILES.TOKEN}`);

        return yield* settle(GEMINI_PLAN_LOGIN.REFUSED);
      }

      const waited = now.getTime() - row.codeSentAt.getTime() >= Duration.toMillis(SIGN_IN_WAIT);

      if (ended || waited) {
        return yield* Effect.andThen(agyExitLogged(exit), settle(GEMINI_PLAN_LOGIN.REFUSED));
      }

      return answer(GEMINI_PLAN_LOGIN.SIGNING_IN);
    }),
  );
}, onAccountSandbox);

const codeSent = (owner: GeminiPlanLoginOwner, code: Redacted.Redacted<string>) =>
  withGeminiPlanLoginLocked(
    owner,
    Effect.fnUntraced(function* (locked) {
      const unsent = (outcome: GeminiPlanLoginOutcome) => {
        const answer: GeminiPlanPoll = {
          outcome,
          connectedNow: false,
          ...(Option.isSome(locked) && { workspaceId: locked.value.organizationId }),
        };

        return { sent: false, answer } as const;
      };

      if (Option.isNone(locked)) return unsent(GEMINI_PLAN_LOGIN.CANCELED);
      const row = locked.value;

      if (row.outcome !== null) return unsent(row.outcome);

      if (row.commandId === null) return unsent(GEMINI_PLAN_LOGIN.STARTING);

      if (row.codeSentAt !== null) return unsent(GEMINI_PLAN_LOGIN.SIGNING_IN);
      const now = yield* DateTime.nowAsDate;

      if (now.getTime() >= row.expiresAt.getTime()) {
        yield* settleGeminiPlanLogin(owner, GEMINI_PLAN_LOGIN.EXPIRED);
        yield* planLoginRejected(owner.userId, GEMINI_PLAN_LOGIN.EXPIRED);
        yield* sandboxDeletedLater(row.sandboxName);

        return unsent(GEMINI_PLAN_LOGIN.EXPIRED);
      }

      const typed = Redacted.value(code).replace(/\s/gu, "");

      if (typed === "") return unsent(GEMINI_PLAN_LOGIN.AWAITING_CODE);

      const sent = yield* codeHanded(row.sandboxName, row.commandId, typed).pipe(
        Effect.tapError(loginFailureLogged("code handoff")),
        Effect.option,
      );

      if (Option.isNone(sent)) {
        yield* settleGeminiPlanLogin(owner, GEMINI_PLAN_LOGIN.REFUSED);
        yield* planLoginRejected(owner.userId, GEMINI_PLAN_LOGIN.REFUSED);
        yield* sandboxDeletedLater(row.sandboxName);

        return unsent(GEMINI_PLAN_LOGIN.REFUSED);
      }

      yield* recordGeminiPlanLoginCodeSent(owner, now);

      return {
        ...unsent(GEMINI_PLAN_LOGIN.SIGNING_IN),
        sent: true,
        sandboxName: row.sandboxName,
        commandId: row.commandId,
      } as const;
    }),
  );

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

  if (Option.isSome(dropped)) yield* sandboxDeletedLater(dropped.value);
}, onAccountSandbox);

export const geminiPlanLoginsDropped = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string,
  subscriptionId?: string,
) {
  const dropped = yield* dropGeminiPlanLogins(userId, workspaceId, subscriptionId);
  yield* Effect.forEach(dropped, sandboxDeletedLater, { discard: true });
}, onAccountSandbox);
