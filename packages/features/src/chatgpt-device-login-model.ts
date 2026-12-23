import { CHATGPT_DEVICE_WORDS } from "./agent-credentials-model.js";
import { AGENT_CALL_FAILURE, type AgentCallFailure } from "./agent-view.js";
import {
  CHATGPT_DEVICE_FAILURE_MESSAGE,
  CHATGPT_DEVICE_LOGIN,
  type ChatGptDeviceLoginOutcome,
  type ChatGptDevicePollAnswer,
  type ChatGptDeviceStartAnswer,
} from "./provider-key-wire.js";

export const DEVICE_LOGIN_STANDING = {
  STARTING: "starting",
  WAITING: "waiting",
  FAILED: "failed",
} as const;

const DEVICE_LOGIN_FAILURE_REASON = {
  START_FAILED: "start_failed",
  WAIT_FAILED: "wait_failed",
} as const;

type DeviceLoginFailureReason =
  | (typeof DEVICE_LOGIN_FAILURE_REASON)[keyof typeof DEVICE_LOGIN_FAILURE_REASON]
  | ChatGptDeviceLoginOutcome;

export type DeviceLoginStanding =
  | { readonly kind: typeof DEVICE_LOGIN_STANDING.STARTING }
  | {
      readonly kind: typeof DEVICE_LOGIN_STANDING.WAITING;
      readonly login: ChatGptDeviceStartAnswer;
    }
  | {
      readonly kind: typeof DEVICE_LOGIN_STANDING.FAILED;
      readonly words: string;
      readonly reason: DeviceLoginFailureReason;
    };

export const DEVICE_LOGIN_STARTING: DeviceLoginStanding = {
  kind: DEVICE_LOGIN_STANDING.STARTING,
};

const UNANSWERED = { failure: AGENT_CALL_FAILURE.UNANSWERED } as const;

interface Unanswered {
  readonly failure: AgentCallFailure;
}

export interface ChatGptDeviceLoginPorts<Request> {
  readonly start: (request: Request) => Promise<ChatGptDeviceStartAnswer | Unanswered>;
  readonly wait: (
    login: Pick<ChatGptDeviceStartAnswer, "loginId" | "intervalSeconds">,
  ) => Promise<Pick<ChatGptDevicePollAnswer, "outcome" | "message"> | Unanswered>;
  readonly cancel: (login: Pick<ChatGptDeviceStartAnswer, "loginId">) => void;
  readonly shown: (standing: DeviceLoginStanding) => void;
}

export interface ChatGptDeviceLoginModel<Request> {
  readonly start: (request: Request, connected: () => void) => void;
  readonly stop: () => void;
}

export function chatGptDeviceLoginModel<Request>({
  start,
  wait,
  cancel,
  shown,
}: ChatGptDeviceLoginPorts<Request>): ChatGptDeviceLoginModel<Request> {
  let starts = 0;
  let waitingOn: string | undefined;

  const stop = () => {
    starts += 1;
    const loginId = waitingOn;
    waitingOn = undefined;

    if (loginId !== undefined) cancel({ loginId });
  };

  const waitFor = async (
    { loginId, intervalSeconds }: ChatGptDeviceStartAnswer,
    mine: number,
    connected: () => void,
  ) => {
    waitingOn = loginId;
    const answer = await wait({ loginId, intervalSeconds }).catch(() => UNANSWERED);

    if (mine !== starts) return;
    waitingOn = undefined;

    if ("failure" in answer) {
      shown({
        kind: DEVICE_LOGIN_STANDING.FAILED,
        words: CHATGPT_DEVICE_WORDS.WAIT_FAILED,
        reason: DEVICE_LOGIN_FAILURE_REASON.WAIT_FAILED,
      });

      return;
    }

    const { outcome } = answer;

    if (outcome === CHATGPT_DEVICE_LOGIN.CONNECTED) {
      connected();

      return;
    }

    if (outcome === CHATGPT_DEVICE_LOGIN.PENDING) return;
    shown({
      kind: DEVICE_LOGIN_STANDING.FAILED,
      words: answer.message ?? CHATGPT_DEVICE_FAILURE_MESSAGE[outcome],
      reason: outcome,
    });
  };

  const begin = async (request: Request, connected: () => void) => {
    stop();
    const mine = starts;
    shown(DEVICE_LOGIN_STARTING);
    const answer = await start(request).catch(() => UNANSWERED);

    if (mine !== starts) {
      if (!("failure" in answer)) cancel({ loginId: answer.loginId });

      return;
    }

    if ("failure" in answer) {
      shown({
        kind: DEVICE_LOGIN_STANDING.FAILED,
        words: CHATGPT_DEVICE_WORDS.START_FAILED,
        reason: DEVICE_LOGIN_FAILURE_REASON.START_FAILED,
      });

      return;
    }

    shown({ kind: DEVICE_LOGIN_STANDING.WAITING, login: answer });
    await waitFor(answer, mine, connected);
  };

  return { start: (request, connected) => void begin(request, connected), stop };
}
