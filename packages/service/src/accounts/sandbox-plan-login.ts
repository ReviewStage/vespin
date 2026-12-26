import { createHash, randomUUID } from "node:crypto";
import { AGENT_USER } from "@repo/agent-runner/pins";
import type { DatabaseServices } from "@repo/database/core/query";
import {
  beginPlanLogin,
  claimPlanLoginCode,
  dropPlanLogin,
  dropPlanLogins,
  type PlanLoginLanding,
  type PlanLoginOwner,
  type PlanLoginRow,
  readPlanLogin,
  recordPlanLoginCommand,
  settlePlanLogin,
  withPlanLoginLocked,
} from "@repo/database/models/plan-login-store";
import type { KeyRing } from "@repo/database/models/provider-key-seal";
import type { TaskStoreFailure } from "@repo/database/models/task-store";
import {
  PLAN_LOGIN,
  type PlanLoginKind,
  type PlanLoginOutcome,
  type PlanLoginProvider,
  type PlanLoginSettled,
  type PlanLoginStartAnswer,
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
} from "effect";
import type { AgentBaseSeam, AgentSnapshotSource } from "../agents/coder-host/agent-image.js";
import { onAccountSandbox } from "../agents/sandbox-placement.js";
import { afterResponse } from "../http/after-response.js";
import { planBoxClaimed, planBoxDeleted, planBoxDeletedLater } from "./plan-login-box.js";
import { readWithinWait } from "./plan-usage-refresh.js";
import { providerKeyRejected } from "./provider-key-rejected.js";

const LOGIN_LIFETIME = Duration.minutes(10);

const SIGN_IN_WAIT = Duration.minutes(1);

const POLL_INTERVAL_SECONDS = 1;

const POLL_WINDOW = Duration.minutes(1);

export const PLAN_LOGIN_BRAKE = {
  windowMs: Duration.toMillis(POLL_WINDOW),
  maxRequestsPerWindow: (2 * Duration.toSeconds(POLL_WINDOW)) / POLL_INTERVAL_SECONDS,
  maxTrackedUsers: 10_000,
} as const;

const EXIT_READ = Duration.millis(500);

const ADDRESS_WAIT = { WHOLE: Duration.seconds(10), EACH: Duration.millis(200) } as const;

const CODE_WAIT = Duration.seconds(4);

const FIRST_USAGE_WAIT = Duration.seconds(4);

const REFUSED_FOR = {
  EXITED: "its command ended",
  UNANSWERED: "its command said nothing of the code for a minute",
} as const;

const LOGIN_STEP = {
  OUTPUT_READ: "output-read",
  FILES_READ: "files-read",
} as const;

type LoginStep = (typeof LOGIN_STEP)[keyof typeof LOGIN_STEP];

class LoginCommandFailed extends Data.TaggedError("LoginCommandFailed")<{
  readonly step: LoginStep;
  readonly exitCode: number;
}> {}

export type PlanLoginBoxFailure = LoginCommandFailed | SandboxError;

interface PlanSignIn<Credential> {
  readonly credential: Option.Option<Credential>;
  readonly refusedFor: string | undefined;
}

export interface PlanSave {
  readonly userId: string;
  readonly workspaceId: string;
  readonly ring: KeyRing;
  readonly now: Date;
  readonly placement: { readonly add: boolean; readonly subscriptionId?: string };
}

export interface SignedInPlan {
  readonly userId: string;
  readonly workspaceId: string;
  readonly subscriptionId: string;
  readonly savedAt: Date;
  readonly sandboxName: string;
}

export interface PlanLoginHarness<Credential, SignInServices, UsageServices> {
  readonly kind: PlanLoginKind;
  readonly provider: PlanLoginProvider;
  readonly planName: string;
  readonly program: string;
  readonly box: { readonly label: string; readonly purpose: string };
  readonly output: string;
  readonly command: {
    readonly script: string;
    readonly cwd: string;
    readonly env: Readonly<Record<string, string>>;
  };
  readonly addressIn: (printed: string) => Option.Option<string>;
  readonly typed: (code: string) => string;
  readonly signIn: (
    sandboxName: string,
  ) => Effect.Effect<PlanSignIn<Credential>, PlanLoginBoxFailure, Sandbox | SignInServices>;
  readonly saved: (
    credential: Credential,
    save: PlanSave,
  ) => Effect.Effect<string, TaskStoreFailure, DatabaseServices>;
  readonly firstUsage: (plan: SignedInPlan) => Effect.Effect<void, never, UsageServices>;
}

export interface PlanLoginPoll {
  readonly outcome: PlanLoginOutcome;
  readonly loginUrl?: string;
  readonly connectedNow: boolean;
  readonly workspaceId?: string;
}

type LoginId = Omit<PlanLoginOwner, "kind">;

const CANCELED: PlanLoginPoll = { outcome: PLAN_LOGIN.CANCELED, connectedNow: false };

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

export const loginFilesRead = (sandboxName: string, script: string) =>
  asRoot(sandboxName, LOGIN_STEP.FILES_READ, script);

export const loginOutputRead = (sandboxName: string, output: string) =>
  asRoot(sandboxName, LOGIN_STEP.OUTPUT_READ, `cat ${shellQuoted(output)}`);

function failureSaid(failure: PlanLoginBoxFailure): string {
  return Match.value(failure).pipe(
    Match.tag("LoginCommandFailed", (failed) => `${failed.step} exited ${failed.exitCode}`),
    Match.orElse((failed) => `${failed._tag}: ${failed.message}`),
  );
}

const codeHanded = (sandboxName: string, commandId: string, typed: string) =>
  Effect.flatMap(Sandbox, (api) =>
    api.commandInput(sandboxName, commandId, {
      bytes: new TextEncoder().encode(typed),
      close: false,
    }),
  );

const answerIn = (
  row: PlanLoginRow,
  outcome: PlanLoginOutcome,
  more?: Partial<PlanLoginPoll>,
): PlanLoginPoll => ({ outcome, connectedNow: false, workspaceId: row.organizationId, ...more });

const isLapsed = (row: PlanLoginRow, now: Date) => now.getTime() >= row.expiresAt.getTime();

export const planLoginsDropped = /* @__PURE__ */ Effect.fnUntraced(function* (
  kind: PlanLoginKind,
  userId: string,
  workspaceId: string,
  subscriptionId?: string,
) {
  const dropped = yield* dropPlanLogins(userId, workspaceId, kind, subscriptionId);

  if (dropped.length > 0) {
    yield* onAccountSandbox(Effect.forEach(dropped, planBoxDeletedLater, { discard: true }));
  }
});

export function sandboxPlanLogin<Credential, SignInServices, UsageServices>(
  harness: PlanLoginHarness<Credential, SignInServices, UsageServices>,
) {
  const { kind, provider, planName, program } = harness;

  const rejected = (
    userId: string,
    rejection: Exclude<PlanLoginSettled, typeof PLAN_LOGIN.CONNECTED>,
  ) => providerKeyRejected(userId, { provider, kind, rejection });

  function sandboxNameOf(loginId: string): string {
    return `${harness.box.label}${createHash("sha256").update(loginId).digest("hex").slice(0, 32)}`;
  }

  const loginFailureLogged = (what: string) => (failure: PlanLoginBoxFailure) =>
    Effect.logWarning(`A ${planName} login's ${what} failed: ${failureSaid(failure)}`);

  const exitLogged = (exit: Option.Option<CommandExit>) =>
    Option.match(
      Option.filter(exit, (code) => code !== null && code !== 0),
      {
        onNone: () => Effect.void,
        onSome: (code) => Effect.logWarning(`A ${planName} login's ${program} exited ${code}`),
      },
    );

  const outputRead = (sandboxName: string) => loginOutputRead(sandboxName, harness.output);

  const addressPrinted = (sandboxName: string) =>
    outputRead(sandboxName).pipe(
      Effect.option,
      Effect.map(Option.flatMap(harness.addressIn)),
      Effect.repeat({ schedule: Schedule.spaced(ADDRESS_WAIT.EACH), until: Option.isSome }),
    );

  const baseRefused = (failure: SandboxUnavailable | ImageNotReady) =>
    Effect.as(
      Effect.logWarning(`A ${planName} login found no agent base: ${failure.message}`),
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
        planBoxClaimed(from, { label, purpose: harness.box.purpose, lifetime: LOGIN_LIFETIME });

      const { name } = yield* created(base).pipe(
        Effect.catchTag("SnapshotGone", () => fromBase(created)),
      );

      const commandId = yield* api
        .start(name, {
          user: AGENT_USER,
          command: "sh",
          args: ["-c", `exec > ${shellQuoted(harness.output)} 2>&1\n${harness.command.script}`],
          cwd: harness.command.cwd,
          env: harness.command.env,
          stdin: true,
        })
        .pipe(Effect.tapError(() => planBoxDeleted(name)));

      return { name, commandId };
    });

  const loginProvisioned = (
    owner: PlanLoginOwner,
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
        const settled = yield* settlePlanLogin(owner, PLAN_LOGIN.REFUSED);

        if (settled) yield* rejected(owner.userId, PLAN_LOGIN.REFUSED);

        return Option.none<string>();
      }

      const { name, commandId } = started.value;

      const recorded = yield* recordPlanLoginCommand(owner, name, commandId).pipe(
        Effect.tapError(() => planBoxDeleted(name)),
      );

      if (recorded) return Option.some(name);
      yield* planBoxDeleted(name);

      return Option.none<string>();
    });

  const start = Effect.fnUntraced(function* (
    userId: string,
    workspaceId: string,
    fromBase: AgentBaseSeam,
    landing: PlanLoginLanding = {},
  ) {
    const api = yield* Sandbox;

    if (!api.capabilities.stdin) {
      return yield* new SandboxUnsupported({
        capability: SANDBOX_CAPABILITY.STDIN,
        provider: api.provider,
      });
    }

    const base = yield* loginBase(fromBase);

    if (Option.isNone(base)) return Option.none<PlanLoginStartAnswer>();

    const owner: PlanLoginOwner = { userId, loginId: randomUUID(), kind };
    const sandboxName = sandboxNameOf(owner.loginId);
    const now = yield* DateTime.nowAsDate;
    const expiresAt = new Date(now.getTime() + Duration.toMillis(LOGIN_LIFETIME));

    const dropped = yield* beginPlanLogin(owner, workspaceId, sandboxName, landing, expiresAt, now);

    yield* Effect.forEach(dropped, planBoxDeletedLater, { discard: true });

    const provisioned = yield* Deferred.make<
      Option.Option<string>,
      Effect.Error<ReturnType<typeof loginProvisioned>>
    >();

    yield* afterResponse(
      `A ${planName} login's sandbox`,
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

    const answer: PlanLoginStartAnswer = {
      loginId: owner.loginId,
      intervalSeconds: POLL_INTERVAL_SECONDS,
      expiresAt: expiresAt.getTime(),
      ...(Option.isSome(loginUrl) ? { loginUrl: loginUrl.value } : undefined),
    };

    return Option.some(answer);
  }, onAccountSandbox);

  const firstUsageKept = (plan: SignedInPlan) =>
    readWithinWait(
      Effect.ensuring(harness.firstUsage(plan), planBoxDeletedLater(plan.sandboxName)),
      FIRST_USAGE_WAIT,
    );

  const loginSettled = Effect.fnUntraced(function* (
    owner: PlanLoginOwner,
    seen: PlanLoginRow,
    outcome: PlanLoginSettled,
    kept: Effect.Effect<
      SignedInPlan | undefined,
      TaskStoreFailure,
      DatabaseServices
    > = Effect.undefined,
  ) {
    const { answer, settledNow, plan } = yield* withPlanLoginLocked(
      owner,
      Effect.fnUntraced(function* (locked) {
        const standing = (answer: PlanLoginPoll) => ({
          answer,
          settledNow: false,
          plan: undefined,
        });

        if (Option.isNone(locked)) return standing(CANCELED);
        const row = locked.value;

        if (row.outcome !== null) return standing(answerIn(row, row.outcome));

        if (seen.codeSentAt === null && row.codeSentAt !== null) {
          return standing(answerIn(row, PLAN_LOGIN.SIGNING_IN));
        }

        const plan = yield* kept;
        yield* settlePlanLogin(owner, outcome);

        return { answer: answerIn(row, outcome), settledNow: true, plan };
      }),
    );

    if (!settledNow) return answer;

    if (plan === undefined) yield* planBoxDeletedLater(seen.sandboxName);
    else yield* firstUsageKept(plan);

    if (outcome === PLAN_LOGIN.CONNECTED) return { ...answer, connectedNow: true };
    yield* rejected(owner.userId, outcome);

    return answer;
  });

  const poll = Effect.fnUntraced(function* (login: LoginId, ring: KeyRing) {
    const owner = { ...login, kind };
    const found = yield* readPlanLogin(owner);

    if (Option.isNone(found)) return CANCELED;
    const row = found.value;

    if (row.outcome !== null) return answerIn(row, row.outcome);
    const now = yield* DateTime.nowAsDate;

    if (isLapsed(row, now)) return yield* loginSettled(owner, row, PLAN_LOGIN.EXPIRED);

    if (row.commandId === null) return answerIn(row, PLAN_LOGIN.STARTING);
    const api = yield* Sandbox;

    const exit = yield* api
      .commandExit(row.sandboxName, row.commandId, EXIT_READ)
      .pipe(Effect.tapError(loginFailureLogged("exit read")), Effect.option);

    const ended = Option.isSome(exit) && exit.value !== null;

    const refused = (why: string) =>
      Effect.logWarning(`A ${planName} login was refused: ${why}`).pipe(
        Effect.andThen(exitLogged(exit)),
        Effect.andThen(loginSettled(owner, row, PLAN_LOGIN.REFUSED)),
      );

    if (row.codeSentAt === null) {
      if (ended) return yield* refused(REFUSED_FOR.EXITED);

      const address = yield* outputRead(row.sandboxName).pipe(
        Effect.tapError(loginFailureLogged("output read")),
        Effect.option,
        Effect.map(Option.flatMap(harness.addressIn)),
      );

      return Option.isNone(address)
        ? answerIn(row, PLAN_LOGIN.STARTING)
        : answerIn(row, PLAN_LOGIN.AWAITING_CODE, { loginUrl: address.value });
    }

    const read = yield* harness
      .signIn(row.sandboxName)
      .pipe(Effect.tapError(loginFailureLogged("sign-in read")), Effect.option);

    const credential = Option.flatMap(read, (signIn) => signIn.credential);

    if (Option.isSome(credential)) {
      const save: PlanSave = {
        userId: owner.userId,
        workspaceId: row.organizationId,
        ring,
        now,
        placement: {
          add: row.adds,
          ...(row.replaces === null ? undefined : { subscriptionId: row.replaces }),
        },
      };

      return yield* loginSettled(
        owner,
        row,
        PLAN_LOGIN.CONNECTED,
        Effect.map(harness.saved(credential.value, save), (subscriptionId) => ({
          userId: owner.userId,
          workspaceId: row.organizationId,
          subscriptionId,
          savedAt: now,
          sandboxName: row.sandboxName,
        })),
      );
    }

    if (Option.isSome(read) && Option.isSome(exit) && exit.value === 0) {
      yield* Effect.logError(`A ${planName} login's ${program} exited without a sign-in`);

      return yield* refused(REFUSED_FOR.EXITED);
    }

    const refusedFor = Option.getOrUndefined(read)?.refusedFor;

    if (refusedFor !== undefined) return yield* refused(refusedFor);

    const waited = now.getTime() - row.codeSentAt.getTime() >= Duration.toMillis(SIGN_IN_WAIT);

    if (ended) return yield* refused(REFUSED_FOR.EXITED);

    return waited ? yield* refused(REFUSED_FOR.UNANSWERED) : answerIn(row, PLAN_LOGIN.SIGNING_IN);
  }, onAccountSandbox);

  const codeSent = Effect.fnUntraced(function* (
    owner: PlanLoginOwner,
    code: Redacted.Redacted<string>,
  ) {
    const unsent = (answer: PlanLoginPoll) => ({ sent: false, answer }) as const;
    const read = yield* readPlanLogin(owner);

    if (Option.isNone(read)) return unsent(CANCELED);
    const row = read.value;

    if (row.outcome !== null) return unsent(answerIn(row, row.outcome));

    if (row.commandId === null) return unsent(answerIn(row, PLAN_LOGIN.STARTING));

    const now = yield* DateTime.nowAsDate;

    if (isLapsed(row, now)) {
      return unsent(yield* loginSettled(owner, row, PLAN_LOGIN.EXPIRED));
    }

    const typed = Redacted.value(code).replace(/\s/gu, "");

    if (typed === "") return unsent(answerIn(row, PLAN_LOGIN.AWAITING_CODE));

    const signingIn = answerIn(row, PLAN_LOGIN.SIGNING_IN);

    if (!(yield* claimPlanLoginCode(owner, now))) return unsent(signingIn);

    const sent = yield* codeHanded(row.sandboxName, row.commandId, harness.typed(typed)).pipe(
      Effect.tapError(loginFailureLogged("code handoff")),
      Effect.option,
    );

    if (Option.isNone(sent)) {
      const claimed = { ...row, codeSentAt: now };

      return unsent(yield* loginSettled(owner, claimed, PLAN_LOGIN.REFUSED));
    }

    return {
      sent: true,
      answer: signingIn,
      sandboxName: row.sandboxName,
      commandId: row.commandId,
    } as const;
  });

  const sendCode = Effect.fnUntraced(function* (
    login: LoginId,
    code: Redacted.Redacted<string>,
    ring: KeyRing,
  ) {
    const [spent, handed] = yield* Effect.timed(codeSent({ ...login, kind }, code));

    if (!handed.sent) return handed.answer;

    const api = yield* Sandbox;

    const waited = yield* api
      .commandExit(handed.sandboxName, handed.commandId, CODE_WAIT)
      .pipe(Effect.ignore, Effect.timeoutOption(Duration.subtract(CODE_WAIT, spent)));

    if (Option.isNone(waited)) return handed.answer;

    return yield* poll(login, ring);
  }, onAccountSandbox);

  const cancel = Effect.fnUntraced(function* (login: LoginId) {
    const dropped = yield* dropPlanLogin({ ...login, kind });

    if (Option.isSome(dropped)) yield* planBoxDeletedLater(dropped.value);
  }, onAccountSandbox);

  return { provider, start, poll, sendCode, cancel };
}
