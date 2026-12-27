import type { ComputerApps } from "@repo/features/agent-parts";
import type { AgentSummary } from "@repo/features/agent-wire";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { AGENT_ENTER } from "@repo/settings";
import { useQuery } from "@tanstack/react-query";
import { memo, type ReactNode, type RefObject } from "react";
import type { Actor } from "../actor-model.js";
import { useFeatureFlag } from "../feature-flags.js";
import { agentSuggestionQuery } from "../live-reads.js";
import { usePhoneRoom } from "../stage-room.js";
import { selectAppSettingsView, useAppStateSlice } from "../use-app-state.js";
import type { AgentBox } from "./agent-box.js";
import { AgentComposer, type ComposerWords } from "./agent-composer.js";
import type { CallRoute } from "./agent-machines.js";
import { ARCHIVED_AGENT_WORDS, type ConnectFailure } from "./agent-model.js";
import {
  type AgentPictureDoor,
  AgentPicturesProvider,
  ComputerAppsProvider,
} from "./agent-pictures.js";
import { agentCallable, type CallableAgents, ListedAgentCallButton } from "./agent-talk.js";
import { ArchivedDock, type SharedUnarchive, useSharedUnarchive } from "./archived-dock.js";
import type { SkillSource } from "./skill-picker.js";
import { CallPlaceProvider } from "./transcript-blocks.js";
import type { HeldComposer } from "./use-agent-composer.js";
import type { QueueEditing } from "./use-agent-queue.js";
import type { AgentTranscriptControl } from "./use-agent-transcript.js";

const selectEnterQueues = (state: AppStateSnapshot): boolean =>
  selectAppSettingsView(state)?.agentEnter === AGENT_ENTER.QUEUE;

export function boxTakesWords(stands: {
  readonly archived: boolean;
  readonly continued: boolean;
  readonly closed: string | undefined;
}): boolean {
  return !stands.archived && !stands.continued && stands.closed === undefined;
}

function unarchivingSend(
  composer: HeldComposer,
  archived: boolean,
  shared: SharedUnarchive,
): HeldComposer {
  if (!archived) return composer;

  return {
    ...composer,
    sending: composer.sending || shared.unarchiving,
    send: () => shared.unarchiveThen(composer.send),
  };
}

function DrawnComposerDock({
  agent,
  box,
  composer,
  transcript,
  approvalsWaiting,
  onStop,
  onUnarchive,
  continuedNote,
  keywords,
  skills,
  replyDoor,
  closedRemedy,
  queue,
  place,
  wording,
  firstAsk,
  takesFocus = true,
  sendable = true,
  unpaid,
  takesDrops = false,
  suggestsIn,
  modelAsked,
  calls,
}: {
  agent: AgentSummary;
  box: AgentBox;
  composer: HeldComposer;
  transcript: Pick<AgentTranscriptControl, "usage" | "payer" | "payerSubscriptionId" | "context">;
  approvalsWaiting: number;
  onStop: () => Promise<boolean>;
  onUnarchive: (() => Promise<boolean>) | undefined;
  continuedNote: ReactNode;
  keywords: readonly string[] | undefined;
  skills: SkillSource | undefined;
  replyDoor?: RefObject<((words: string) => void) | undefined> | undefined;
  closedRemedy: ReactNode;
  queue:
    | {
        readonly working: boolean;
        readonly editing: QueueEditing;
        readonly mayGoNow?: boolean | undefined;
      }
    | undefined;
  place: {
    readonly owner: Actor | undefined;
    readonly route: CallRoute;
    readonly pictures: AgentPictureDoor;
    readonly computerApps: ComputerApps;
  };
  wording?: ComposerWords | undefined;
  firstAsk?: string | undefined;
  takesFocus?: boolean | undefined;
  sendable?: boolean | undefined;
  unpaid?: ConnectFailure | undefined;
  takesDrops?: boolean | undefined;
  suggestsIn?: string | undefined;
  modelAsked?: number | undefined;
  calls: CallableAgents | undefined;
}): ReactNode {
  const phone = usePhoneRoom();
  const enterQueues = useAppStateSlice(selectEnterQueues) === true;

  const suggestsReplies = useFeatureFlag(FEATURE_FLAG.SUGGESTED_REPLIES) === true;

  const followsSuggestion =
    suggestsReplies &&
    suggestsIn !== undefined &&
    onUnarchive === undefined &&
    continuedNote === undefined;

  const suggestions = useQuery(agentSuggestionQuery(followsSuggestion ? agent.id : undefined)).data;

  const suggestion =
    suggestions === undefined
      ? undefined
      : (suggestions.find((row) => row.threadRoot === suggestsIn) ?? null);

  const queueEditing = queue?.editing;
  const shared = useSharedUnarchive(onUnarchive);

  const archived = onUnarchive !== undefined;

  if (continuedNote !== undefined) return continuedNote;

  return (
    <CallPlaceProvider owner={place.owner} route={place.route}>
      <AgentPicturesProvider value={place.pictures}>
        <ComputerAppsProvider value={place.computerApps}>
          <AgentComposer
            {...box}
            modelAsked={modelAsked}
            idle={
              phone && calls !== undefined && agentCallable(agent, calls) ? (
                <ListedAgentCallButton agent={agent} control={calls} inSendPlace />
              ) : undefined
            }
            uploadsMedia
            takesFocus={takesFocus}
            sendable={sendable}
            unpaid={unpaid}
            takesDrops={takesDrops}
            composer={unarchivingSend(composer, archived, shared)}
            usage={transcript.usage}
            payer={transcript.payer}
            payerSubscriptionId={transcript.payerSubscriptionId}
            approvalsWaiting={approvalsWaiting}
            context={transcript.context}
            brief={agent.brief}
            onStop={onStop}
            followsUp={firstAsk === undefined}
            firstPlaceholder={firstAsk}
            pooledAs={box.agentId}
            suggestion={suggestion}
            keywords={keywords}
            skills={skills}
            replyDoor={replyDoor}
            closedRemedy={closedRemedy}
            wording={wording}
            sendSays={archived ? ARCHIVED_AGENT_WORDS.SEND : undefined}
            over={archived ? <ArchivedDock shared={shared} /> : undefined}
            queueing={
              archived ||
              queue === undefined ||
              queueEditing === undefined ||
              agent.runtime === undefined
                ? undefined
                : {
                    working: queue.working,
                    enterQueues,
                    onQueue: queueEditing.queue,
                    editing: queueEditing.editing !== undefined,
                    onSave: queueEditing.save,
                    onSteer: queue.mayGoNow === false ? undefined : queueEditing.steer,
                    onCancel: queueEditing.cancel,
                  }
            }
          />
        </ComputerAppsProvider>
      </AgentPicturesProvider>
    </CallPlaceProvider>
  );
}

export const AgentComposerDock = memo(DrawnComposerDock);
