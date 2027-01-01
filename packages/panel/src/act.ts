import type { AGENT_CALL_FAILURE, AgentAgentAnswer } from "@repo/features/agent-view";
import type { FailureFacts } from "@repo/features/failure-facts";
import type { SendTrace } from "@repo/features/sentry-tracing";
import { FAILURE_CONDITION, FAILURE_SURFACE, failureAboutOf } from "@repo/features/shown-failure";
import { type Unreached, unreachedAs } from "@repo/features/unreached";
import { ACT_UNREACHED_WORDS } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import {
  ACT_USE,
  type ActPortCallContext,
  actRefusalFacts,
  actRefusalSentence,
  type PortActKind,
  type PortActPayload,
  type PortActResult,
  portActUse,
} from "@repo/host/contract";
import { STATUS_TONE } from "@repo/ui";
import type { ActionResult } from "@repo/wire";
import { actPort } from "./app-bridge.js";
import { inviteFromDemo } from "./demo-invite.js";
import {
  DEMO_ACT_WORDS,
  DEMO_FEEDBACK_REFUSED,
  DEMO_REFUSED_WRITES,
  isDemoRun,
} from "./demo-run.js";
import type { ShownFailure } from "./failure-report.js";
import { fixtureClient, loadedTasksFixture } from "./tasks/tasks-fixture-loader.js";
import { showToast } from "./toast.js";
import { appStateIn } from "./use-app-state.js";

export { type Unreached, unreachedAs };

type ActPayloads = { readonly [Kind in PortActKind]: PortActPayload<Kind> };

type ActResults = { readonly [Kind in PortActKind]: PortActResult<Kind> };

type ActPayload<Kind extends PortActKind> = ActPayloads[Kind];

export type ActResult<Kind extends PortActKind> = ActResults[Kind];

type ActArguments<Kind extends PortActKind> =
  ActPayload<Kind> extends undefined ? [] : [payload: ActPayload<Kind>];

class ActRefusal extends Error {
  readonly facts: FailureFacts | undefined;

  constructor(sentence: string, cause: unknown, facts?: FailureFacts) {
    super(sentence, { cause });
    this.facts = facts;
  }
}

class DemoRefusal extends ActRefusal {
  constructor() {
    super(DEMO_ACT_WORDS, undefined);
  }
}

const UNSTAGED_IN_DEMO = { unstaged: true } as const;

function stagedAnswer(
  kind: PortActKind,
  payload: PortActPayload<PortActKind>,
): { readonly answer: PortActResult<PortActKind> } | typeof UNSTAGED_IN_DEMO | undefined {
  const fixture = loadedTasksFixture();

  if (fixture === undefined) return undefined;
  const client = fixtureClient();
  const run = client === undefined ? undefined : appStateIn(client)?.run;

  if (run?.fixtureMode !== true) return undefined;

  if (isDemoRun(run) && kind === ACT_KIND.FEEDBACK_SEND) return { answer: DEMO_FEEDBACK_REFUSED };

  if (isDemoRun(run) && DEMO_REFUSED_WRITES.has(kind)) return UNSTAGED_IN_DEMO;

  return (
    fixture.fixtureActAnswer(run, kind, payload) ??
    (isDemoRun(run) && portActUse(kind) !== ACT_USE.READ ? UNSTAGED_IN_DEMO : undefined)
  );
}

async function portAct(
  kind: PortActKind,
  payload: PortActPayload<PortActKind>,
  trace?: SendTrace,
): Promise<PortActResult<PortActKind>> {
  const staged = stagedAnswer(kind, payload);

  if (staged !== undefined && "unstaged" in staged) throw new DemoRefusal();

  if (staged !== undefined) return staged.answer;

  try {
    // SAFETY: the contract keys each procedure by its kind, and ActArguments
    // paired this payload with it; the erasure is the one dispatch on the kind.
    const call = actPort()[kind] as (
      payload: PortActPayload<PortActKind>,
      options?: { readonly context: ActPortCallContext },
    ) => Promise<PortActResult<PortActKind>>;

    return await call(payload, trace === undefined ? undefined : { context: { trace } });
  } catch (error) {
    const refusal = actRefusalSentence(error);

    if (refusal !== undefined) throw new ActRefusal(refusal, error, actRefusalFacts(error));
    console.error(`The act ${kind} failed on its way to the service.`, error);
    throw new ActRefusal(ACT_UNREACHED_WORDS, error);
  }
}

async function performAct<Kind extends PortActKind>(
  kind: Kind,
  payload: ActPayload<Kind> | undefined,
  trace?: SendTrace,
): Promise<ActResult<Kind>> {
  // SAFETY: ActArguments paired this payload with this kind, and a kind's
  // answer is the one its own procedure's output schema encoded.
  return (await portAct(kind, payload as PortActPayload<PortActKind>, trace)) as ActResult<Kind>;
}

export type ActVariables<Kind extends PortActKind> =
  ActPayload<Kind> extends undefined ? void : ActPayload<Kind>;

export function sendAct<Kind extends PortActKind>(
  kind: Kind,
  variables: ActVariables<Kind>,
  trace?: SendTrace,
): Promise<ActResult<Kind>> {
  // SAFETY: ActVariables is the kind's payload, or void for a kind that carries none, which the port reads as undefined.
  return performAct(kind, variables as ActPayload<Kind> | undefined, trace);
}

export function tellAct<Kind extends PortActKind>(
  kind: Kind,
  ...[payload]: ActArguments<Kind>
): void {
  void performAct(kind, payload).catch(() => undefined);
}

export function actFailureWords(cause: unknown): string {
  return cause instanceof ActRefusal ? cause.message : ACT_UNREACHED_WORDS;
}

export function actFailureFacts(cause: unknown): FailureFacts | undefined {
  return cause instanceof ActRefusal ? cause.facts : undefined;
}

export function actRefused(cause: unknown): boolean {
  return cause instanceof ActRefusal && actRefusalSentence(cause.cause) !== undefined;
}

export function readFailedWith(read: {
  readonly error: unknown;
  readonly data?: object | undefined;
}): object | undefined {
  return (
    actFailureFacts(read.error) ??
    (read.data !== undefined && "failure" in read.data ? read.data : undefined)
  );
}

export function isDemoRefusal(cause: unknown): boolean {
  return cause instanceof DemoRefusal;
}

export function toastFailure({
  words,
  ...failure
}: ShownFailure & {
  readonly words: string;
}): void {
  showToast({
    words,
    tone: STATUS_TONE.DANGER,
    failure,
  });
}

export function toastActFailure(failure: ShownFailure): void {
  if (isDemoRefusal(failure.cause)) {
    inviteFromDemo();

    return;
  }

  toastFailure({ ...failure, words: actFailureWords(failure.cause) });
}

export function pressAct<Kind extends PortActKind>(
  kind: Kind,
  ...[payload]: ActArguments<Kind>
): Promise<void> {
  return performAct(kind, payload).then(
    () => undefined,
    (cause: unknown) =>
      toastActFailure({
        surface: FAILURE_SURFACE.ACT,
        act: kind,
        cause,
        about: failureAboutOf(payload),
      }),
  );
}

export type ActedResult = ActionResult & { readonly cause?: unknown };

export type NotKept = { readonly kept: false; readonly cause: unknown };

export type Kept = { readonly kept: true } | NotKept;

export const KEPT: Kept = { kept: true };

export function notKept(cause: unknown): Kept {
  return { kept: false, cause };
}

export function askKept(asked: Promise<boolean>): Promise<Kept> {
  return asked.then((kept) => (kept ? KEPT : notKept(FAILURE_CONDITION.NOT_KEPT)), notKept);
}

export function firstNotKept(answers: readonly Kept[]): NotKept | undefined {
  return answers.find((answer): answer is NotKept => !answer.kept);
}

export type AgentActAnswer = AgentAgentAnswer | Unreached<typeof AGENT_CALL_FAILURE.UNANSWERED>;

export function askAct<Kind extends PortActKind>(
  kind: Kind,
  ...[payload]: ActArguments<Kind>
): Promise<ActResult<Kind>> {
  return performAct<Kind>(kind, payload);
}
