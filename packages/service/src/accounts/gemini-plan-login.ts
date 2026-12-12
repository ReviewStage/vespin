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
import { Sandbox } from "@repo/sandbox";
import { Data, DateTime, Duration, Effect, Option, Redacted } from "effect";
import type { AgentBaseSeam } from "../agents/coder-host/agent-image.js";
import { leftBehindAsCause } from "../agents/sandbox-left-behind.js";
import { onDeploymentSandbox } from "../agents/sandbox-placement.js";
import { afterResponse } from "../http/after-response.js";
import { sealGeminiPlan } from "./gemini-plan-credential.js";
import { providerKeyRejected } from "./provider-key-rejected.js";

const LOGIN_LIFETIME = Duration.minutes(10);

const SIGN_IN_WAIT = Duration.minutes(1);

const POLL_INTERVAL_SECONDS = 3;

const EXIT_READ = Duration.millis(500);

const SANDBOX_NAME = "gemini-login-";

const SANDBOX_TAG = { PURPOSE: "purpose", GEMINI_PLAN_LOGIN: "gemini-plan-login" } as const;

const AGY_HOME = `/home/${AGENT_USER}`;

const AGY_STATE = `${AGY_HOME}/${AGY_FOLDER.IN_HOME}`;

const AGY_FILES = {
  TOKEN: `${AGY_STATE}/${AGY_PIN.LOGIN_FILES.TOKEN}`,
  AUTH_STATE: `${AGY_STATE}/${AGY_PIN.LOGIN_FILES.AUTH_STATE}`,
} as const;

const LOGIN_OUTPUT = `${AGY_HOME}/agy-login.out`;

const LOGIN_INPUT = `${AGY_HOME}/agy-login.in`;

const LOGIN_CODE_STAGING = "/tmp/gemini-login-code-";

const LOGIN_CODE_MODE = 0o600;

const CODE_HANDED_SECONDS = 10;

const INPUT_ABSENT_EXIT = 3;

const CODE_HANDOFF = { HANDED: "handed", INPUT_ABSENT: "input-absent" } as const;

const SIGN_IN_ADDRESS = /https:\/\/accounts\.google\.com\/[^\s"'<>]+/u;

const MAX_FILE_BYTES = 65_536;

const LOGIN_ENV = {
  HOME: AGY_HOME,
  USER: AGENT_USER,
  LOGNAME: AGENT_USER,
  AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "true",
  AGY_CLI_DISABLE_AUTO_UPDATE: "true",
} as const;

const GEMINI_PLAN_HINT = "Google AI";

class LoginSandboxFailed extends Data.TaggedError("LoginSandboxFailed") {}

export interface GeminiPlanPoll {
  readonly outcome: GeminiPlanLoginOutcome;
  readonly loginUrl?: string;
  readonly connectedNow: boolean;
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
    `mkfifo -m 600 ${quoted(LOGIN_INPUT)}`,
    `exec 3<>${quoted(LOGIN_INPUT)}`,
    `exec ${quoted(agyPath())} acp --login <&3 3<&- > ${quoted(LOGIN_OUTPUT)} 2>&1`,
  ].join(" && ");
}

function codeHandedScript(staged: string): string {
  return [
    `trap "rm -f ${quoted(staged)}" EXIT`,
    `[ -p ${quoted(LOGIN_INPUT)} ] || exit ${INPUT_ABSENT_EXIT}`,
    `timeout ${CODE_HANDED_SECONDS} sh -c 'cat "$1" > "$2"' sh ${quoted(staged)} ${quoted(LOGIN_INPUT)}`,
  ].join("\n");
}

function fileOf(line: string | undefined): string | undefined {
  if (line === undefined || line === "") return undefined;
  const bytes = Buffer.from(line, "base64");

  return bytes.length === 0 || bytes.length > MAX_FILE_BYTES ? undefined : bytes.toString("utf8");
}

const asRoot = (sandboxName: string, script: string, within?: Duration.Duration) =>
  Effect.flatMap(Sandbox, (api) =>
    api.run(sandboxName, {
      command: "sudo",
      args: ["-n", "sh", "-c", script],
      ...(within === undefined ? undefined : { within }),
    }),
  ).pipe(
    Effect.flatMap((ran) =>
      ran.exitCode === 0 ? Effect.succeed(ran.stdout) : Effect.fail(new LoginSandboxFailed()),
    ),
  );

const codeHanded = (sandboxName: string, typed: string) =>
  Effect.gen(function* () {
    const api = yield* Sandbox;
    const staged = `${LOGIN_CODE_STAGING}${randomUUID()}`;

    const handoff = Effect.gen(function* () {
      yield* api.writeFiles(sandboxName, [
        { path: staged, contents: Buffer.from(`${typed}\n`), mode: LOGIN_CODE_MODE },
      ]);

      const ran = yield* api.run(sandboxName, {
        command: "sudo",
        args: ["-n", "sh", "-c", codeHandedScript(staged)],
      });

      if (ran.exitCode === INPUT_ABSENT_EXIT) return CODE_HANDOFF.INPUT_ABSENT;

      return ran.exitCode === 0
        ? CODE_HANDOFF.HANDED
        : yield* Effect.fail(new LoginSandboxFailed());
    });

    return yield* Effect.ensuring(
      handoff,
      Effect.ignore(api.run(sandboxName, { command: "rm", args: ["-f", staged] })),
    );
  });

const sandboxDeleted = (sandboxName: string) =>
  Effect.ignore(Effect.flatMap(Sandbox, (api) => api.delete(sandboxName)));

const sandboxDeletedLater = (sandboxName: string) =>
  afterResponse("A Google AI plan login's sandbox delete", sandboxDeleted(sandboxName));

const loginStarted = (label: string, fromBase: AgentBaseSeam) =>
  Effect.gen(function* () {
    const api = yield* Sandbox;

    const { name } = yield* fromBase((from) =>
      leftBehindAsCause(
        api.create({
          label,
          from: { snapshotId: from.snapshotId },
          tags: { [SANDBOX_TAG.PURPOSE]: SANDBOX_TAG.GEMINI_PLAN_LOGIN },
          env: {},
        }),
      ),
    );

    const commandId = yield* Effect.andThen(
      asRoot(name, agyInstallScript(), LOGIN_LIFETIME),
      api.start(name, {
        user: AGENT_USER,
        command: "sh",
        args: ["-c", loginScript()],
        cwd: AGY_HOME,
        env: LOGIN_ENV,
      }),
    ).pipe(Effect.tapError(() => sandboxDeleted(name)));

    return { name, commandId };
  });

const loginProvisioned = (owner: GeminiPlanLoginOwner, label: string, fromBase: AgentBaseSeam) =>
  Effect.gen(function* () {
    const started = yield* Effect.option(loginStarted(label, fromBase));

    if (Option.isNone(started)) {
      const settled = yield* settleGeminiPlanLogin(owner, GEMINI_PLAN_LOGIN.REFUSED);

      if (settled) yield* planLoginRejected(owner.userId, GEMINI_PLAN_LOGIN.REFUSED);

      return;
    }

    const { name, commandId } = started.value;

    const recorded = yield* recordGeminiPlanLoginCommand(owner, name, commandId).pipe(
      Effect.tapError(() => sandboxDeleted(name)),
    );

    if (!recorded) yield* sandboxDeleted(name);
  });

export const startGeminiPlanLogin = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  fromBase: AgentBaseSeam,
  landing: GeminiPlanLanding = {},
) {
  const owner: GeminiPlanLoginOwner = { userId, loginId: randomUUID() };
  const sandboxName = sandboxNameOf(owner.loginId);
  const now = yield* DateTime.nowAsDate;
  const expiresAt = new Date(now.getTime() + Duration.toMillis(LOGIN_LIFETIME));
  const dropped = yield* beginGeminiPlanLogin(owner, sandboxName, landing, expiresAt, now);
  yield* Effect.forEach(dropped, sandboxDeletedLater, { discard: true });
  yield* afterResponse(
    "A Google AI plan login's sandbox",
    loginProvisioned(owner, sandboxName, fromBase),
  );

  const start: GeminiPlanLoginStartAnswer = {
    loginId: owner.loginId,
    intervalSeconds: POLL_INTERVAL_SECONDS,
    expiresAt: expiresAt.getTime(),
  };

  return start;
}, onDeploymentSandbox);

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
        ({ outcome, connectedNow: false, ...more }) satisfies GeminiPlanPoll;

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
      const exit = yield* Effect.option(api.commandExit(row.sandboxName, row.commandId, EXIT_READ));
      const ended = Option.isSome(exit) && exit.value !== null;

      if (row.codeSentAt === null) {
        const printed = yield* Effect.option(
          asRoot(row.sandboxName, `cat ${quoted(LOGIN_OUTPUT)}`),
        );

        const address = Option.flatMap(printed, (text) =>
          Option.fromNullishOr(SIGN_IN_ADDRESS.exec(text)?.[0]),
        );

        if (ended) return yield* settle(GEMINI_PLAN_LOGIN.REFUSED);

        return Option.isNone(address)
          ? answer(GEMINI_PLAN_LOGIN.STARTING)
          : answer(GEMINI_PLAN_LOGIN.AWAITING_CODE, { loginUrl: address.value });
      }

      const printed = yield* Effect.option(asRoot(row.sandboxName, readFilesScript()));

      if (Option.isSome(printed) && (yield* signInKept(owner, row, ring, printed.value, now))) {
        return yield* settle(GEMINI_PLAN_LOGIN.CONNECTED);
      }

      if (Option.isSome(printed) && Option.isSome(exit) && exit.value === 0) {
        yield* Effect.logError(`agy wrote no login file at ${AGY_FILES.TOKEN}`);

        return yield* settle(GEMINI_PLAN_LOGIN.REFUSED);
      }

      const waited = now.getTime() - row.codeSentAt.getTime() >= Duration.toMillis(SIGN_IN_WAIT);

      if (ended || waited) return yield* settle(GEMINI_PLAN_LOGIN.REFUSED);

      return answer(GEMINI_PLAN_LOGIN.SIGNING_IN);
    }),
  );
}, onDeploymentSandbox);

export const sendGeminiPlanLoginCode = /* @__PURE__ */ Effect.fnUntraced(function* (
  owner: GeminiPlanLoginOwner,
  code: Redacted.Redacted<string>,
) {
  return yield* withGeminiPlanLoginLocked(
    owner,
    Effect.fnUntraced(function* (locked) {
      if (Option.isNone(locked)) return GEMINI_PLAN_LOGIN.CANCELED;
      const row = locked.value;

      if (row.outcome !== null) return row.outcome;

      if (row.commandId === null) return GEMINI_PLAN_LOGIN.STARTING;

      if (row.codeSentAt !== null) return GEMINI_PLAN_LOGIN.SIGNING_IN;
      const now = yield* DateTime.nowAsDate;

      if (now.getTime() >= row.expiresAt.getTime()) {
        yield* settleGeminiPlanLogin(owner, GEMINI_PLAN_LOGIN.EXPIRED);
        yield* planLoginRejected(owner.userId, GEMINI_PLAN_LOGIN.EXPIRED);
        yield* sandboxDeletedLater(row.sandboxName);

        return GEMINI_PLAN_LOGIN.EXPIRED;
      }

      const typed = Redacted.value(code).replace(/\s/gu, "");

      if (typed === "") return GEMINI_PLAN_LOGIN.AWAITING_CODE;
      const sent = yield* Effect.option(codeHanded(row.sandboxName, typed));

      if (Option.contains(sent, CODE_HANDOFF.INPUT_ABSENT)) return GEMINI_PLAN_LOGIN.STARTING;

      if (Option.isNone(sent)) {
        yield* settleGeminiPlanLogin(owner, GEMINI_PLAN_LOGIN.REFUSED);
        yield* planLoginRejected(owner.userId, GEMINI_PLAN_LOGIN.REFUSED);
        yield* sandboxDeletedLater(row.sandboxName);

        return GEMINI_PLAN_LOGIN.REFUSED;
      }

      yield* recordGeminiPlanLoginCodeSent(owner, now);

      return GEMINI_PLAN_LOGIN.SIGNING_IN;
    }),
  );
}, onDeploymentSandbox);

export const cancelGeminiPlanLogin = /* @__PURE__ */ Effect.fnUntraced(function* (
  owner: GeminiPlanLoginOwner,
) {
  const dropped = yield* dropGeminiPlanLogin(owner);

  if (Option.isSome(dropped)) yield* sandboxDeletedLater(dropped.value);
}, onDeploymentSandbox);

export const geminiPlanLoginsDropped = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  subscriptionId?: string,
) {
  const dropped = yield* dropGeminiPlanLogins(userId, subscriptionId);
  yield* Effect.forEach(dropped, sandboxDeletedLater, { discard: true });
}, onDeploymentSandbox);
