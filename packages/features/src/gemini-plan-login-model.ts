import { GEMINI_PLAN_LOGIN_WORDS } from "./agent-credentials-model.js";
import { AGENT_CALL_FAILURE, type AgentCallFailure } from "./agent-view.js";
import {
  GEMINI_PLAN_LOGIN,
  GEMINI_PLAN_LOGIN_FAILURE_MESSAGE,
  type GeminiPlanLoginOutcome,
  type GeminiPlanLoginPollAnswer,
  type GeminiPlanLoginStartAnswer,
  geminiPlanLoginPending,
} from "./provider-key-wire.js";

export const GEMINI_LOGIN_STANDING = {
  STARTING: "starting",
  AWAITING_CODE: "awaiting_code",
  SIGNING_IN: "signing_in",
  FAILED: "failed",
} as const;

export const GEMINI_LOGIN_FAILURE_REASON = {
  START_FAILED: "start_failed",
  WAIT_FAILED: "wait_failed",
  CODE_FAILED: "code_failed",
} as const;

type GeminiLoginFailureReason =
  | (typeof GEMINI_LOGIN_FAILURE_REASON)[keyof typeof GEMINI_LOGIN_FAILURE_REASON]
  | GeminiPlanLoginOutcome;

interface AwaitingCode {
  readonly kind: typeof GEMINI_LOGIN_STANDING.AWAITING_CODE;
  readonly loginUrl: string;
  readonly pasted: string;
  readonly sending: boolean;
  readonly refused: boolean;
}

export type GeminiLoginStanding =
  | { readonly kind: typeof GEMINI_LOGIN_STANDING.STARTING }
  | AwaitingCode
  | { readonly kind: typeof GEMINI_LOGIN_STANDING.SIGNING_IN }
  | {
      readonly kind: typeof GEMINI_LOGIN_STANDING.FAILED;
      readonly words: string;
      readonly reason: GeminiLoginFailureReason;
    };

export const GEMINI_LOGIN_STARTING: GeminiLoginStanding = {
  kind: GEMINI_LOGIN_STANDING.STARTING,
};

const UNANSWERED = { failure: AGENT_CALL_FAILURE.UNANSWERED } as const;

interface Unanswered {
  readonly failure: AgentCallFailure;
}

type PollAnswer = Pick<GeminiPlanLoginPollAnswer, "outcome" | "loginUrl" | "message"> | Unanswered;

type PendingOutcome =
  | typeof GEMINI_PLAN_LOGIN.STARTING
  | typeof GEMINI_PLAN_LOGIN.AWAITING_CODE
  | typeof GEMINI_PLAN_LOGIN.SIGNING_IN;

type HeldLogin = Pick<GeminiPlanLoginStartAnswer, "loginId" | "intervalSeconds">;

export interface GeminiPlanLoginPorts<Request> {
  readonly start: (request: Request) => Promise<GeminiPlanLoginStartAnswer | Unanswered>;
  readonly wait: (login: HeldLogin & { readonly since: PendingOutcome }) => Promise<PollAnswer>;
  readonly sendCode: (sent: {
    readonly loginId: string;
    readonly code: string;
  }) => Promise<PollAnswer>;
  readonly cancel: (login: Pick<HeldLogin, "loginId">) => void;
  readonly shown: (standing: GeminiLoginStanding) => void;
}

export interface GeminiPlanLoginModel<Request> {
  readonly start: (request: Request, connected: () => void) => void;
  readonly change: (pasted: string) => void;
  readonly send: () => void;
  readonly stop: () => void;
}

export function geminiPlanLoginModel<Request>({
  start,
  wait,
  sendCode,
  cancel,
  shown,
}: GeminiPlanLoginPorts<Request>): GeminiPlanLoginModel<Request> {
  let turn = 0;
  let held: HeldLogin | undefined;
  let standing = GEMINI_LOGIN_STARTING;
  let onConnected = () => {};

  const show = (next: GeminiLoginStanding) => {
    standing = next;
    shown(next);
  };

  const fail = (words: string, reason: GeminiLoginFailureReason) =>
    show({ kind: GEMINI_LOGIN_STANDING.FAILED, words, reason });

  const stop = () => {
    turn += 1;
    const login = held;
    held = undefined;

    if (login !== undefined) cancel({ loginId: login.loginId });
  };

  const waitFor = async (login: HeldLogin, since: PendingOutcome) => {
    const mine = turn;

    const answer = await wait({
      loginId: login.loginId,
      intervalSeconds: login.intervalSeconds,
      since,
    }).catch(() => UNANSWERED);

    if (mine === turn) moved(login, answer);
  };

  const pendingAt = (login: HeldLogin, outcome: PendingOutcome, loginUrl: string | undefined) => {
    if (outcome === GEMINI_PLAN_LOGIN.AWAITING_CODE && loginUrl !== undefined) {
      show({
        kind: GEMINI_LOGIN_STANDING.AWAITING_CODE,
        loginUrl,
        pasted: "",
        sending: false,
        refused: false,
      });

      return;
    }

    show(
      outcome === GEMINI_PLAN_LOGIN.SIGNING_IN
        ? { kind: GEMINI_LOGIN_STANDING.SIGNING_IN }
        : GEMINI_LOGIN_STARTING,
    );
    void waitFor(login, outcome);
  };

  const moved = (login: HeldLogin, answer: PollAnswer) => {
    if ("failure" in answer) {
      fail(GEMINI_PLAN_LOGIN_WORDS.WAIT_FAILED, GEMINI_LOGIN_FAILURE_REASON.WAIT_FAILED);

      return;
    }

    const { outcome } = answer;

    if (geminiPlanLoginPending(outcome)) {
      pendingAt(login, outcome, answer.loginUrl);

      return;
    }

    held = undefined;

    if (outcome === GEMINI_PLAN_LOGIN.CONNECTED) {
      onConnected();

      return;
    }

    fail(answer.message ?? GEMINI_PLAN_LOGIN_FAILURE_MESSAGE[outcome], outcome);
  };

  const begin = async (request: Request) => {
    const mine = turn;
    show(GEMINI_LOGIN_STARTING);
    const answer = await start(request).catch(() => UNANSWERED);

    if (mine !== turn) {
      if (!("failure" in answer)) cancel({ loginId: answer.loginId });

      return;
    }

    if ("failure" in answer) {
      fail(
        answer.failure === AGENT_CALL_FAILURE.SANDBOX_UNSUPPORTED
          ? GEMINI_PLAN_LOGIN_WORDS.START_UNSUPPORTED
          : GEMINI_PLAN_LOGIN_WORDS.START_FAILED,
        GEMINI_LOGIN_FAILURE_REASON.START_FAILED,
      );

      return;
    }

    held = answer;
    pendingAt(
      answer,
      answer.loginUrl === undefined ? GEMINI_PLAN_LOGIN.STARTING : GEMINI_PLAN_LOGIN.AWAITING_CODE,
      answer.loginUrl,
    );
  };

  const handIn = async (login: HeldLogin, awaiting: AwaitingCode) => {
    turn += 1;
    const mine = turn;
    show({ ...awaiting, sending: true, refused: false });

    const answer = await sendCode({ loginId: login.loginId, code: awaiting.pasted }).catch(
      () => UNANSWERED,
    );

    if (mine !== turn) return;

    if (!("failure" in answer)) {
      moved(login, answer);

      return;
    }

    show({ ...awaiting, pasted: "", sending: false, refused: true });
    void waitFor(login, GEMINI_PLAN_LOGIN.AWAITING_CODE);
  };

  return {
    start: (request, connected) => {
      stop();
      onConnected = connected;
      void begin(request);
    },
    change: (pasted) => {
      if (standing.kind !== GEMINI_LOGIN_STANDING.AWAITING_CODE || standing.sending) return;

      if (pasted === standing.pasted) return;
      turn += 1;
      show({ ...standing, pasted, refused: false });
    },
    send: () => {
      if (
        held === undefined ||
        standing.kind !== GEMINI_LOGIN_STANDING.AWAITING_CODE ||
        standing.sending ||
        standing.pasted.trim() === ""
      )
        return;
      void handIn(held, standing);
    },
    stop,
  };
}
