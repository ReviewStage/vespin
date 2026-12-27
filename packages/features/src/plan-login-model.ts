import { PLAN_LOGIN_WORDS } from "./agent-credentials-model.js";
import {
  AGENT_CALL_FAILURE,
  type AgentCallFailure,
  type PlanLoginStartParams,
} from "./agent-view.js";
import type { FailureFacts } from "./failure-facts.js";
import {
  PLAN_LOGIN,
  type PlanLoginFailure,
  type PlanLoginPollAnswer,
  type PlanLoginProvider,
  type PlanLoginStartAnswer,
  planLoginFailureMessage,
  planLoginPending,
} from "./provider-key-wire.js";

export const PLAN_LOGIN_STANDING = {
  STARTING: "starting",
  AWAITING_CODE: "awaiting-code",
  SIGNING_IN: "signing-in",
  FAILED: "failed",
} as const;

export const PLAN_LOGIN_FAILURE_REASON = {
  START_FAILED: "start_failed",
  WAIT_FAILED: "wait_failed",
  CODE_FAILED: "code_failed",
} as const;

type PlanLoginFailureReason =
  | (typeof PLAN_LOGIN_FAILURE_REASON)[keyof typeof PLAN_LOGIN_FAILURE_REASON]
  | PlanLoginFailure;

export type PlanLoginStanding =
  | { readonly kind: typeof PLAN_LOGIN_STANDING.STARTING }
  | {
      readonly kind: typeof PLAN_LOGIN_STANDING.AWAITING_CODE;
      readonly loginUrl: string;
      readonly sending: boolean;
      readonly codeFailed: boolean;
      readonly cause?: FailureFacts;
    }
  | { readonly kind: typeof PLAN_LOGIN_STANDING.SIGNING_IN }
  | {
      readonly kind: typeof PLAN_LOGIN_STANDING.FAILED;
      readonly words: string;
      readonly reason: PlanLoginFailureReason;
      readonly cause?: FailureFacts;
    };

export const PLAN_LOGIN_STARTING: PlanLoginStanding = { kind: PLAN_LOGIN_STANDING.STARTING };

const UNANSWERED: Unanswered = { failure: AGENT_CALL_FAILURE.UNANSWERED };

type PendingOutcome =
  | typeof PLAN_LOGIN.STARTING
  | typeof PLAN_LOGIN.AWAITING_CODE
  | typeof PLAN_LOGIN.SIGNING_IN;

interface Unanswered {
  readonly failure: AgentCallFailure;
  readonly cause?: FailureFacts;
}

type PollAnswer = Pick<PlanLoginPollAnswer, "outcome" | "loginUrl" | "message"> | Unanswered;

type PlanLoginRequest = Omit<PlanLoginStartParams, "provider">;

interface OfProvider {
  readonly provider: PlanLoginProvider;
}

type LoginId = Pick<PlanLoginStartAnswer, "loginId"> & OfProvider;

export interface PlanLoginPorts {
  readonly provider: PlanLoginProvider;
  readonly start: (request: PlanLoginStartParams) => Promise<PlanLoginStartAnswer | Unanswered>;
  readonly wait: (
    login: LoginId & {
      readonly intervalSeconds: number;
      readonly since: PendingOutcome;
    },
  ) => Promise<PollAnswer>;
  readonly code: (code: LoginId & { readonly code: string }) => Promise<PollAnswer>;
  readonly cancel: (login: LoginId) => void;
  readonly shown: (standing: PlanLoginStanding) => void;
}

export interface PlanLoginModel {
  readonly start: (request: PlanLoginRequest, connected: () => void) => void;
  readonly send: (code: string) => void;
  readonly stop: () => void;
}

interface HeldLogin {
  readonly login: PlanLoginStartAnswer;
  readonly connected: () => void;
  readonly outcome: PendingOutcome;
  readonly loginUrl: string | undefined;
}

export function planLoginModel({
  provider,
  start,
  wait,
  code,
  cancel,
  shown,
}: PlanLoginPorts): PlanLoginModel {
  const words = PLAN_LOGIN_WORDS[provider];
  let asks = 0;
  let sending = false;
  let held: HeldLogin | undefined;

  const stop = () => {
    asks += 1;
    sending = false;
    const left = held;
    held = undefined;

    if (left !== undefined) cancel({ provider, loginId: left.login.loginId });
  };

  const causeOf = ({ cause }: Partial<Unanswered>) => (cause === undefined ? undefined : { cause });

  const failed = (said: string, reason: PlanLoginFailureReason, unanswered?: Unanswered) =>
    shown({
      kind: PLAN_LOGIN_STANDING.FAILED,
      words: said,
      reason,
      ...causeOf(unanswered ?? {}),
    });

  const show = ({ outcome, loginUrl }: HeldLogin, unanswered?: Unanswered) => {
    if (outcome === PLAN_LOGIN.SIGNING_IN) shown({ kind: PLAN_LOGIN_STANDING.SIGNING_IN });
    else if (loginUrl === undefined) shown(PLAN_LOGIN_STARTING);
    else
      shown({
        kind: PLAN_LOGIN_STANDING.AWAITING_CODE,
        loginUrl,
        sending,
        codeFailed: unanswered !== undefined,
        ...causeOf(unanswered ?? {}),
      });
  };

  const waitOn = async ({ login, outcome }: HeldLogin) => {
    asks += 1;
    const mine = asks;
    const { loginId, intervalSeconds } = login;

    const answer = await wait({ provider, loginId, intervalSeconds, since: outcome }).catch(
      () => UNANSWERED,
    );

    if (mine === asks) moved(answer);
  };

  const moved = (answer: PollAnswer) => {
    if (held === undefined) return;

    if ("failure" in answer) {
      failed(words.WAIT_FAILED, PLAN_LOGIN_FAILURE_REASON.WAIT_FAILED, answer);

      return;
    }

    const { outcome } = answer;

    if (outcome === PLAN_LOGIN.CONNECTED) {
      const { connected } = held;
      held = undefined;
      connected();

      return;
    }

    if (!planLoginPending(outcome)) {
      held = undefined;
      failed(answer.message ?? planLoginFailureMessage(provider, outcome), outcome);

      return;
    }

    held = { ...held, outcome, loginUrl: answer.loginUrl };
    show(held);

    if (outcome !== PLAN_LOGIN.AWAITING_CODE) void waitOn(held);
  };

  const begin = async (request: PlanLoginRequest, connected: () => void) => {
    stop();
    const mine = asks;
    shown(PLAN_LOGIN_STARTING);
    const answer = await start({ ...request, provider }).catch(() => UNANSWERED);

    if (mine !== asks) {
      if (!("failure" in answer)) cancel({ provider, loginId: answer.loginId });

      return;
    }

    if ("failure" in answer) {
      failed(
        answer.failure === AGENT_CALL_FAILURE.SANDBOX_UNSUPPORTED
          ? words.START_UNSUPPORTED
          : words.START_FAILED,
        PLAN_LOGIN_FAILURE_REASON.START_FAILED,
        answer,
      );

      return;
    }

    held = { login: answer, connected, outcome: PLAN_LOGIN.STARTING, loginUrl: undefined };
    moved({
      outcome: answer.loginUrl === undefined ? PLAN_LOGIN.STARTING : PLAN_LOGIN.AWAITING_CODE,
      ...(answer.loginUrl === undefined ? undefined : { loginUrl: answer.loginUrl }),
    });
  };

  const send = async (pasted: string) => {
    if (held === undefined || sending || pasted.trim() === "") return;
    asks += 1;
    const mine = asks;
    const { loginId } = held.login;
    sending = true;
    show(held);
    const answer = await code({ provider, loginId, code: pasted }).catch(() => UNANSWERED);

    if (mine !== asks) return;
    sending = false;

    if (!("failure" in answer)) {
      moved(answer);

      return;
    }

    show(held, answer);
    void waitOn(held);
  };

  return {
    start: (request, connected) => void begin(request, connected),
    send: (pasted) => void send(pasted),
    stop,
  };
}
