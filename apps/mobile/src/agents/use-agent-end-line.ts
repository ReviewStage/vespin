import {
  CONTINUE_AGAIN_LABEL,
  CONTINUE_LABEL,
  CONTINUE_OTHER_MODEL_LABEL,
  continuedByIds,
  endLineReason,
  settledFailure,
} from "@repo/features/agent-continue-model";
import {
  END_LINE_PRESS,
  type EndLinePress,
  endLineParts,
  endLinePress,
  RETRY_LINE,
  retryKey,
  TRY_AGAIN_LABEL,
  type UnheardRetry,
  unheardAfter,
} from "@repo/features/agent-end-line";
import { messageRefusalWords, NOT_HEARD_BACK } from "@repo/features/agent-refusal-words";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import type { AgentStatus } from "@repo/features/agent-wire";
import { FAILURE_REASON, remedyLabel } from "@repo/features/failure-remedy";
import { providerOf } from "@repo/features/model-label";
import { agentStillWriting } from "@repo/features/task-agents-model";
import { ACT_KIND } from "@repo/host/acts";
import type { FollowedAgent } from "@repo/host/app-state-reads";
import { BUZZ, type EndPress, type TranscriptEnd } from "@repo/ui-native";
import { randomUUID } from "expo-crypto";
import { useMemo, useRef, useState } from "react";
import { useHostActs } from "../host/host-provider.js";
import { useWrite } from "../use-write.js";

export interface AgentEndLine {
  readonly end: TranscriptEnd | undefined;
  readonly continueLabel: string | undefined;
  readonly onPress: (press: EndPress) => void;
}

/** The presses that open a continue of the agent: its own model's, and another's where the model refused. */
const CONTINUES: ReadonlySet<EndLinePress> = new Set([
  END_LINE_PRESS.CONTINUE,
  END_LINE_PRESS.OTHER_MODEL,
]);

function endLineOf(input: {
  readonly agent: FollowedAgent | undefined;
  readonly status: AgentStatus | undefined;
  readonly readerId: string | undefined;
  readonly hostLost: { readonly host: string } | undefined;
  readonly loaded: boolean;
  readonly offersContinue: boolean;
  readonly offersPress: boolean;
}):
  | {
      readonly words: string;
      readonly failed: boolean;
      readonly press: EndLinePress | undefined;
      readonly continued: boolean;
    }
  | undefined {
  const { agent, status, readerId } = input;

  if (!input.loaded || agent === undefined || status === undefined || agentStillWriting(status))
    return undefined;
  const failure = settledFailure({ status, turn: agent.turn });
  const { startedBy } = agent;

  const starter =
    startedBy === undefined || readerId === undefined || startedBy.userId === readerId
      ? undefined
      : startedBy.name;

  // Note that the screen lists no other agent and holds no closed box, so the agent's own record names its continuations and the box stands open.
  const continued = continuedByIds(agent, undefined, undefined).length > 0;

  const picked = input.offersPress
    ? endLinePress({
        status,
        endReason: endLineReason(failure, starter),
        failure,
        continued,
        boxClosed: false,
      })
    : undefined;

  // A continue, on this model or another, starts on the task, so the line offers none off one.
  const press =
    picked !== undefined && CONTINUES.has(picked) && !input.offersContinue ? undefined : picked;

  const continuable = press === END_LINE_PRESS.CONTINUE;
  const parts = endLineParts(status, failure, starter, continuable, input.hostLost);

  return parts === undefined ? undefined : { ...parts, press, continued };
}

export function useAgentEndLine({
  agentId,
  agent,
  status,
  readerId,
  hostLost,
  taskId,
  archived,
  loaded,
  onContinue,
  onOpenKeys,
}: {
  readonly agentId: string;
  readonly agent: FollowedAgent | undefined;
  readonly status: AgentStatus | undefined;
  readonly readerId: string | undefined;
  readonly hostLost: { readonly host: string } | undefined;
  readonly taskId: string | undefined;
  readonly archived: boolean;
  readonly loaded: boolean;
  readonly onContinue: () => void;
  readonly onOpenKeys: () => void;
}): AgentEndLine {
  const acts = useHostActs();
  const write = useWrite();

  const [retried, setRetried] = useState<{ readonly turnId: string | undefined } | undefined>(
    undefined,
  );

  const unheard = useRef<UnheardRetry | undefined>(undefined);

  const line = endLineOf({
    agent,
    status,
    readerId,
    hostLost,
    offersContinue: taskId !== undefined,
    loaded,
    offersPress: !archived,
  });

  const turnId = agent?.turn?.id;
  const sent = retried !== undefined && retried.turnId === turnId;

  const label =
    line?.press === END_LINE_PRESS.CONTINUE
      ? line.continued
        ? CONTINUE_AGAIN_LABEL
        : CONTINUE_LABEL
      : line?.press === END_LINE_PRESS.OTHER_MODEL
        ? CONTINUE_OTHER_MODEL_LABEL
        : line?.press === END_LINE_PRESS.KEY
          ? remedyLabel({
              reason: FAILURE_REASON.API_KEY,
              text: line.words,
              provider: agent === undefined ? undefined : providerOf(agent.model),
            })
          : TRY_AGAIN_LABEL;

  const words = line?.words;
  const failed = line?.failed ?? false;
  const kind = label === undefined ? undefined : line?.press;
  const busy = kind === END_LINE_PRESS.TRY_AGAIN && sent;

  const end = useMemo(
    (): TranscriptEnd | undefined =>
      words === undefined
        ? undefined
        : {
            words,
            failed,
            press: kind === undefined || label === undefined ? undefined : { kind, label, busy },
          },
    [words, failed, kind, label, busy],
  );

  const tryAgain = () => {
    if (sent) return;
    setRetried({ turnId });

    const attempt = { turnId, clientKey: retryKey(unheard.current, turnId, randomUUID()) };
    const { clientKey } = attempt;

    const send = () =>
      acts[ACT_KIND.AGENTS_MESSAGE]({
        agentId,
        text: RETRY_LINE,
        clientKey,
        retry: true,
        ...(taskId === undefined ? undefined : { taskId }),
      }).then(
        (answer) => {
          unheard.current = unheardAfter(attempt, "failure" in answer ? answer.failure : undefined);

          return answer;
        },
        (cause: unknown) => {
          unheard.current = unheardAfter(attempt, AGENT_CALL_FAILURE.UNANSWERED);
          throw cause;
        },
      );

    void write(send, {
      went: BUZZ.SUCCESS,
      refused: (answer) =>
        "failure" in answer ? messageRefusalWords(answer, agent, readerId) : undefined,
      unanswered: NOT_HEARD_BACK,
    }).then((went) => {
      if (!went) setRetried(undefined);
    });
  };

  const onPress = (press: EndPress) => {
    switch (press.kind) {
      case END_LINE_PRESS.CONTINUE:
      case END_LINE_PRESS.OTHER_MODEL:
        return onContinue();
      case END_LINE_PRESS.KEY:
        return onOpenKeys();
      case END_LINE_PRESS.TRY_AGAIN:
        return tryAgain();
    }
  };

  return {
    end,
    continueLabel: line?.press !== undefined && CONTINUES.has(line.press) ? label : undefined,
    onPress,
  };
}
