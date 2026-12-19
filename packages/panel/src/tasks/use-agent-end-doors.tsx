import {
  CONTINUE_AGAIN_LABEL,
  CONTINUE_LABEL,
  continuedByIds,
  continuedByTitles,
  endLineReason,
} from "@repo/features/agent-continue-model";
import {
  END_LINE_PRESS,
  endLinePress,
  RETRY_LINE,
  WORK_KEPT_WORDS,
} from "@repo/features/agent-end-line";
import { offersStop } from "@repo/features/agent-status";
import type { AgentSummary } from "@repo/features/agent-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { TOOL_TARGET, type ToolTarget } from "@repo/features/tool-call-model";
import { STATUS_TONE } from "@repo/ui";
import { ACTION_RESULT_STATUS } from "@repo/wire";
import { type ReactNode, useMemo } from "react";
import { useToast } from "../toast.js";
import { TryAgainPress } from "./agent-end-row.js";
import { tabTurnOf } from "./agent-model.js";
import {
  ContinueAgent,
  ContinuedComposerNote,
  ContinuedTrail,
  RefusalContinue,
} from "./continue-agent.js";
import type { HeldComposer } from "./use-agent-composer.js";
import type { AgentsControl } from "./use-agents.js";

export interface AgentEndDoors {
  readonly unarchive: (() => Promise<boolean>) | undefined;
  readonly endPress: ReactNode;
  readonly endNote: string | undefined;
  readonly endTrail: ReactNode;
  readonly continuedNote: ReactNode;
  readonly closedRemedy: ReactNode;
  readonly continuable: boolean;
}

export function useAgentEndDoors({
  agent,
  control,
  composer,
  starter,
  onOpenTarget,
  shown,
}: {
  agent: AgentSummary;
  control: AgentsControl;
  composer: HeldComposer;
  starter: string | undefined;
  onOpenTarget: ((target: ToolTarget) => void) | undefined;
  shown: boolean;
}): AgentEndDoors {
  const toast = useToast();

  const openAgent =
    onOpenTarget === undefined
      ? undefined
      : (agentId: string) => onOpenTarget({ kind: TOOL_TARGET.AGENT, agent: agentId });

  const unarchive =
    agent.archivedAt === undefined
      ? undefined
      : () =>
          control.onArchive(agent.id, false).then(
            (result) => {
              if (result.status === ACTION_RESULT_STATUS.ACCEPTED) return true;
              toast({
                words: result.reason,
                tone: STATUS_TONE.DANGER,
                failure: {
                  surface: FAILURE_SURFACE.AGENT_ARCHIVE,
                  cause: result,
                  about: { agentId: agent.id },
                },
              });

              return false;
            },
            () => false,
          );

  const continued = continuedByIds(agent, control.agents, control.archived);

  const continuedDoors = {
    agentIds: continued,
    titles: continuedByTitles(agent),
    control,
    onOpenAgent: openAgent,
  };

  const carry = useMemo(
    () => ({ now: composer.unsent, taskId: agent.taskId }),
    [composer.unsent, agent.taskId],
  );

  const closedRemedy = useMemo(
    () => <ContinueAgent agentId={agent.id} control={control} carry={carry} />,
    [agent.id, control, carry],
  );

  const { status, failure } = tabTurnOf(agent, composer);

  const press = endLinePress({
    status,
    endReason: endLineReason(failure, starter),
    failure,
    continued: continued.length > 0,
    boxClosed: composer.closed !== undefined,
  });

  const endPress =
    press === END_LINE_PRESS.CONTINUE ? (
      <ContinueAgent
        agentId={agent.id}
        control={control}
        carry={continued.length > 0 ? carry : undefined}
        label={continued.length > 0 ? CONTINUE_AGAIN_LABEL : CONTINUE_LABEL}
      />
    ) : press === END_LINE_PRESS.OTHER_MODEL ? (
      <RefusalContinue agent={agent} control={control} carry={carry} />
    ) : press === END_LINE_PRESS.TRY_AGAIN ? (
      <TryAgainPress onPress={() => control.onRetry(agent.id, RETRY_LINE)} />
    ) : undefined;

  return {
    unarchive,
    endPress,
    endNote: press === END_LINE_PRESS.TRY_AGAIN ? WORK_KEPT_WORDS : undefined,
    endTrail:
      continued.length === 0 || unarchive === undefined ? undefined : (
        <ContinuedTrail {...continuedDoors} />
      ),
    continuedNote:
      continued.length === 0 ? undefined : (
        <ContinuedComposerNote
          agent={agent}
          doors={continuedDoors}
          stop={offersStop(agent) ? () => control.onStop(agent.id) : undefined}
          control={control}
          shown={shown}
        />
      ),
    closedRemedy,
    continuable: continued.length > 0 || control.continueAgent !== undefined,
  };
}
