import type { ComputerApps } from "@repo/features/agent-parts";
import { offersStop } from "@repo/features/agent-status";
import type { AgentSummary } from "@repo/features/agent-wire";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { AGENT_ENTER } from "@repo/settings";
import type { Actor } from "@repo/ui/actor-model";
import { useQuery } from "@tanstack/react-query";
import { memo, type ReactNode, type RefObject, useRef } from "react";
import { appStateQuery, selectAppSettingsView } from "../use-app-state.js";
import type { AgentBox } from "./agent-box.js";
import { AgentComposer, type ComposerWords } from "./agent-composer.js";
import type { CallRoute } from "./agent-machines.js";
import { ARCHIVED_AGENT_WORDS } from "./agent-model.js";
import {
  type AgentPictureDoor,
  AgentPicturesProvider,
  ComputerAppsProvider,
} from "./agent-pictures.js";
import type { TranscriptCards } from "./agent-tab.js";
import { ARCHIVED_DOCK_PLACE, ArchivedDock } from "./archived-dock.js";
import { SuggestionChip } from "./fork-action.js";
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
  onUnarchive: (() => Promise<boolean>) | undefined,
  unarchiving: RefObject<boolean>,
): HeldComposer {
  if (onUnarchive === undefined) return composer;

  return {
    ...composer,
    send: () => {
      if (unarchiving.current) return;
      unarchiving.current = true;
      void onUnarchive()
        .then((took) => {
          if (took) composer.send();
        })
        .finally(() => {
          unarchiving.current = false;
        });
    },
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
  cards,
  keywords,
  skills,
  replyDoor,
  closedRemedy,
  queue,
  place,
  wording,
  talks = true,
  takesFocus = true,
  sendable = true,
}: {
  agent: AgentSummary;
  box: AgentBox;
  composer: HeldComposer;
  transcript: Pick<AgentTranscriptControl, "usage" | "payer" | "payerSubscriptionId" | "context">;
  approvalsWaiting: number;
  onStop: () => Promise<boolean>;
  onUnarchive: (() => Promise<boolean>) | undefined;
  continuedNote: ReactNode;
  cards: TranscriptCards | undefined;
  keywords: readonly string[] | undefined;
  skills: SkillSource | undefined;
  replyDoor?: RefObject<((words: string) => void) | undefined> | undefined;
  closedRemedy: ReactNode;
  queue:
    | {
        readonly controls: boolean;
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
  talks?: boolean | undefined;
  takesFocus?: boolean | undefined;
  sendable?: boolean | undefined;
}): ReactNode {
  const enterQueues = useQuery({ ...appStateQuery, select: selectEnterQueues }).data === true;
  const queueEditing = queue?.editing;
  const unarchiving = useRef(false);

  const archivedDock =
    onUnarchive === undefined ? null : (
      <ArchivedDock
        place={ARCHIVED_DOCK_PLACE.DOCK}
        onUnarchive={onUnarchive}
        stop={offersStop(agent) ? onStop : undefined}
      />
    );

  if (archivedDock !== null && continuedNote !== undefined) return archivedDock;

  if (continuedNote !== undefined) return continuedNote;

  const archived = onUnarchive !== undefined;

  return (
    <>
      {archivedDock}
      {composer.suggestion === undefined ? null : (
        <SuggestionChip
          suggestion={composer.suggestion}
          source={undefined}
          cards={cards}
          onDrop={composer.dropSuggestion}
        />
      )}
      <CallPlaceProvider owner={place.owner} route={place.route}>
        <AgentPicturesProvider value={place.pictures}>
          <ComputerAppsProvider value={place.computerApps}>
            <AgentComposer
              {...box}
              talksIn={talks && !archived ? agent.taskId : undefined}
              takesFocus={takesFocus}
              sendable={sendable}
              composer={unarchivingSend(composer, onUnarchive, unarchiving)}
              usage={transcript.usage}
              payer={transcript.payer}
              payerSubscriptionId={transcript.payerSubscriptionId}
              approvalsWaiting={approvalsWaiting}
              context={transcript.context}
              brief={agent.brief}
              onStop={onStop}
              followsUp
              keywords={keywords}
              skills={skills}
              replyDoor={replyDoor}
              closedRemedy={closedRemedy}
              wording={wording}
              sendSays={archived ? ARCHIVED_AGENT_WORDS.SEND : undefined}
              queueing={
                archived ||
                queue === undefined ||
                queueEditing === undefined ||
                agent.runtime === undefined ||
                !queue.controls ||
                composer.suggestion !== undefined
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
    </>
  );
}

export const AgentComposerDock = memo(DrawnComposerDock);
