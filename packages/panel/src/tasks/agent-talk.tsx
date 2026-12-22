import { continuedByIds } from "@repo/features/agent-continue-model";
import { AGENT_KIND, type AgentSummary } from "@repo/features/agent-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { CallButton, CONFIRM_LOSS, ConfirmDialog, useConfirmDialog } from "@repo/ui";
import { actorName } from "@repo/ui/actor-model";
import { neverBusyAct } from "@repo/ui/confirm-state";
import { confirmFailure } from "../failure-report.js";
import { useMemberDirectory } from "../member-directory.js";
import { type CallWhenStarted, useVoiceCall } from "../voice-call.js";
import { macOwnerOf } from "./agent-model.js";
import type { AgentsControl } from "./use-agents.js";
import { useDictating } from "./use-dictation.js";

const SWITCH_QUESTION = {
  title: "End your other call?",
  body: "You are on a call with another agent. Calling this one ends that call.",
  verb: "End and call",
  running: "Ending the other call",
  loss: CONFIRM_LOSS.IRREVERSIBLE,
  replayUnmasked: true,
} as const;

export interface TalkInto {
  readonly agentId: string;
  readonly taskId: string | null;
  readonly starter: string | undefined;
}

export interface NewAgentTalk {
  readonly start: (call: CallWhenStarted) => void;
  readonly held: boolean;
}

export function AgentCallButton({ into }: { into: TalkInto | NewAgentTalk }): React.JSX.Element {
  const { call, start: startCall, startWhenStarted } = useVoiceCall();
  const dictating = useDictating();
  const starts = "start" in into;
  const onCall = !starts && call?.agentId === into.agentId;

  const start = () => {
    if ("start" in into) into.start(startWhenStarted());
    else startCall(into);
  };

  const switching = useConfirmDialog(
    { subject: call !== undefined, surfaceOpen: true },
    neverBusyAct(start),
    confirmFailure(FAILURE_SURFACE.VOICE_CALL),
  );

  return (
    <>
      <CallButton
        disabled={onCall || dictating || (starts && into.held)}
        onPress={() => (call === undefined ? start() : switching.ask())}
      />
      <ConfirmDialog open confirm={switching} question={SWITCH_QUESTION} />
    </>
  );
}

export function ListedAgentCallButton({
  agent,
  control,
}: {
  agent: AgentSummary;
  control: Pick<AgentsControl, "agents" | "archived" | "me">;
}): React.JSX.Element | null {
  const { members, former } = useMemberDirectory();

  if (
    agent.archivedAt !== undefined ||
    continuedByIds(agent, control.agents, control.archived).length > 0
  ) {
    return null;
  }

  const owner =
    agent.kind === AGENT_KIND.MANAGER
      ? undefined
      : macOwnerOf(agent.startedBy, members, control.me, former);

  return (
    <AgentCallButton
      into={{
        agentId: agent.id,
        taskId: agent.taskId,
        starter: owner === undefined ? undefined : actorName(owner),
      }}
    />
  );
}
