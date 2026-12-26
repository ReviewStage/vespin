import { QUEUE_PAUSE, type QueuedMessage, type QueuePaused } from "@repo/features/agent-queue-wire";
import { pausedWords, QUEUE_DELETE_QUESTION, QUEUE_WORDS } from "@repo/features/agent-queue-words";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  BANNER_LOOK,
  Banner,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  CONFIRM_LOSS,
  ConfirmDialog,
  type DialogQuestion,
  OneLine,
  PauseIcon,
  PlayIcon,
  STATUS_TONE,
  useConfirmDialog,
} from "@repo/ui";
import { neverBusyAct } from "@repo/ui/confirm-state";
import { GLYPH } from "@repo/ui/icons";
import type { ActionResult } from "@repo/wire";
import { memo, useState } from "react";
import { ACTOR_KIND, type Actor, personActor, SOMEONE_REASON } from "../actor-model.js";
import { ActorRef } from "../actor-ref.js";
import {
  QUEUE_HANDLE,
  Queue,
  QueueItem,
  QueueItemAction,
  QueueItemActions,
  QueueItemAttachment,
  QueueItemContent,
  QueueItemIndicator,
  QueueItemRow,
  QueueList,
  QueueSection,
  QueueSectionContent,
  QueueSectionLabel,
  QueueSectionTrigger,
} from "../ai-elements/queue.js";
import { useRowDrag } from "../desktop/use-row-drag.js";
import { confirmFailure } from "../failure-report.js";
import { type Directory, useMemberDirectory } from "../member-directory.js";
import { COMPOSER_DOCK_CLASS } from "./agent-composer.js";
import { KeptFileChips, WordFilesOf } from "./agent-pictures.js";
import { filesBesideWords } from "./file-chips.js";
import { SentWords } from "./skill-chip.js";

function queuedFileChips(message: QueuedMessage) {
  return (message.files ?? []).map((file) => ({
    name: file.name,
    mediaType: file.mediaType,
    url: "",
    ...(file.id === undefined ? undefined : { pictureId: file.id }),
  }));
}

const UNNAMED_QUEUER: Actor = { kind: ACTOR_KIND.SOMEONE, reason: SOMEONE_REASON.UNNAMED };

function queuerOf(message: QueuedMessage, directory: Directory): Actor | undefined {
  const { queuedBy } = message;
  const { members, readerId, former } = directory;

  if (queuedBy === "" || message.from !== undefined || members === undefined) return undefined;

  if (readerId === undefined || queuedBy === readerId) return undefined;

  const known =
    members.find((each) => each.userId === queuedBy) ??
    former?.find((each) => each.userId === queuedBy);

  return known === undefined
    ? UNNAMED_QUEUER
    : personActor({ userId: queuedBy, name: known.name }, members, readerId, former);
}

const DELETE_QUESTION: DialogQuestion = {
  title: QUEUE_DELETE_QUESTION.TITLE,
  body: QUEUE_DELETE_QUESTION.BODY,
  verb: QUEUE_DELETE_QUESTION.VERB,
  running: "Deleting",
  loss: CONFIRM_LOSS.IRREVERSIBLE,
};

export const AgentQueueDock = memo(function AgentQueueDock({
  messages,
  paused,
  editing,
  onMove,
  onSteer,
  onEdit,
  onCancelEdit,
  onDelete,
  onResume,
}: {
  messages: readonly QueuedMessage[];
  paused: QueuePaused | undefined;
  editing: string | undefined;
  onCancelEdit: (message: QueuedMessage) => void;
  onMove: (from: number, to: number) => void;
  onSteer: ((message: QueuedMessage) => void) | undefined;
  onEdit: ((message: QueuedMessage) => void) | undefined;
  onDelete: (message: QueuedMessage) => Promise<ActionResult>;
  onResume: () => void;
}): React.JSX.Element | null {
  const drag = useRowDrag(onMove, { handle: QUEUE_HANDLE });
  const directory = useMemberDirectory();
  const [doomed, setDoomed] = useState<QueuedMessage>();
  const asked = doomed !== undefined && messages.some((message) => message.id === doomed.id);

  const confirm = useConfirmDialog(
    neverBusyAct(() => {
      if (doomed !== undefined) void onDelete(doomed);
    }),
    confirmFailure(FAILURE_SURFACE.AGENT_QUEUE_DELETE),
    { subject: asked },
  );

  if (messages.length === 0) return null;
  const movable = messages.length > 1;

  return (
    <Queue className={`agent-queue-dock ${COMPOSER_DOCK_CLASS}`}>
      {paused === undefined || paused.because === QUEUE_PAUSE.BOOT_FAILED ? null : (
        <Banner
          look={BANNER_LOOK.INSET}
          tone={paused.because === QUEUE_PAUSE.REFUSED ? STATUS_TONE.DANGER : STATUS_TONE.NEUTRAL}
          glyph={<PauseIcon />}
          actions={
            <Button
              size={BUTTON_SIZE.COMPACT}
              variant={BUTTON_VARIANT.QUIET}
              icon={<PlayIcon />}
              onClick={onResume}
            >
              {QUEUE_WORDS.RESUME}
            </Button>
          }
        >
          {pausedWords(paused)}
        </Banner>
      )}
      <QueueSection>
        <QueueSectionTrigger>
          <QueueSectionLabel count={messages.length} label={QUEUE_WORDS.QUEUED} />
        </QueueSectionTrigger>
        <QueueSectionContent>
          <QueueList aria-label={QUEUE_WORDS.LIST} onPointerDown={drag}>
            {messages.map((message) => {
              const edited = message.id === editing || message.editing === true;
              const queuer = queuerOf(message, directory);
              const files = queuedFileChips(message);
              const beside = filesBesideWords(files, message.text);

              return (
                <QueueItem key={message.id}>
                  <QueueItemRow>
                    <QueueItemIndicator movable={movable && !edited} />
                    <QueueItemContent muted={edited}>
                      <WordFilesOf files={files} words={message.text}>
                        <OneLine className="min-w-0 flex-1" words={message.text}>
                          <SentWords text={message.text} line />
                        </OneLine>
                      </WordFilesOf>
                    </QueueItemContent>
                    {queuer === undefined ? null : <ActorRef actor={queuer} faceOnly />}
                    <QueueItemActions always={edited}>
                      {edited ? (
                        <Button
                          size={BUTTON_SIZE.COMPACT}
                          variant={BUTTON_VARIANT.QUIET}
                          onClick={() => onCancelEdit(message)}
                        >
                          {QUEUE_WORDS.CANCEL}
                        </Button>
                      ) : (
                        <>
                          {onSteer === undefined ? null : (
                            <Button
                              size={BUTTON_SIZE.COMPACT}
                              variant={BUTTON_VARIANT.QUIET}
                              icon={<GLYPH.STEER />}
                              onClick={() => onSteer(message)}
                            >
                              {QUEUE_WORDS.STEER}
                            </Button>
                          )}
                          {onEdit === undefined ? null : (
                            <QueueItemAction
                              label={QUEUE_WORDS.EDIT}
                              icon={<GLYPH.RENAME />}
                              onClick={() => onEdit(message)}
                            />
                          )}
                          <QueueItemAction
                            variant={BUTTON_VARIANT.DANGER_QUIET}
                            label={QUEUE_WORDS.DELETE}
                            icon={<GLYPH.DELETE />}
                            onClick={() => {
                              setDoomed(message);
                              confirm.ask();
                            }}
                          />
                        </>
                      )}
                    </QueueItemActions>
                  </QueueItemRow>
                  {beside.length === 0 ? null : (
                    <QueueItemAttachment>
                      <KeptFileChips files={beside} />
                    </QueueItemAttachment>
                  )}
                </QueueItem>
              );
            })}
          </QueueList>
        </QueueSectionContent>
      </QueueSection>
      <ConfirmDialog open confirm={confirm} question={DELETE_QUESTION} />
    </Queue>
  );
});
