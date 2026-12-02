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
  IconButton,
  LIST_ROW_ACTIONS,
  LIST_VARIANT,
  List,
  ListRow,
  OneLine,
  PauseIcon,
  PlayIcon,
  STATUS_TONE,
  useConfirmDialog,
} from "@repo/ui";
import { ACTOR_KIND, type Actor, personActor, SOMEONE_REASON } from "@repo/ui/actor-model";
import { neverBusyAct } from "@repo/ui/confirm-state";
import { GLYPH } from "@repo/ui/icons";
import type { ActionResult } from "@repo/wire";
import { useState } from "react";
import { ActorRef } from "../actor-ref.js";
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
  replayUnmasked: true,
};

export function AgentQueueDock({
  messages,
  controls,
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
  controls: boolean;
  paused: QueuePaused | undefined;
  editing: string | undefined;
  onCancelEdit: (message: QueuedMessage) => void;
  onMove: (from: number, to: number) => void;
  onSteer: ((message: QueuedMessage) => void) | undefined;
  onEdit: ((message: QueuedMessage) => void) | undefined;
  onDelete: (message: QueuedMessage) => Promise<ActionResult>;
  onResume: () => void;
}): React.JSX.Element | null {
  const drag = useRowDrag(onMove, { handle: "[data-queue-handle]" });
  const directory = useMemberDirectory();
  const [doomed, setDoomed] = useState<QueuedMessage>();
  const asked = doomed !== undefined && messages.some((message) => message.id === doomed.id);

  const confirm = useConfirmDialog(
    { subject: asked, surfaceOpen: true },
    neverBusyAct(() => {
      if (doomed !== undefined) void onDelete(doomed);
    }),
    confirmFailure(FAILURE_SURFACE.AGENT_QUEUE_DELETE),
  );

  if (messages.length === 0) return null;
  const movable = controls && messages.length > 1;

  return (
    <div className={`agent-queue-dock ${COMPOSER_DOCK_CLASS}`}>
      {paused === undefined || paused.because === QUEUE_PAUSE.BOOT_FAILED ? null : (
        <Banner
          look={BANNER_LOOK.INSET}
          tone={paused.because === QUEUE_PAUSE.REFUSED ? STATUS_TONE.DANGER : STATUS_TONE.NEUTRAL}
          glyph={<PauseIcon />}
          actions={
            controls ? (
              <Button
                size={BUTTON_SIZE.COMPACT}
                variant={BUTTON_VARIANT.QUIET}
                icon={<PlayIcon />}
                onClick={onResume}
              >
                {QUEUE_WORDS.RESUME}
              </Button>
            ) : undefined
          }
        >
          {pausedWords(paused)}
        </Banner>
      )}
      <div className="agent-queue-rows">
        <List label={QUEUE_WORDS.LIST} variant={LIST_VARIANT.CARD} fingerTall onPointerDown={drag}>
          {messages.map((message) => {
            const edited = message.id === editing || message.editing === true;
            const queuer = queuerOf(message, directory);
            const files = queuedFileChips(message);
            const beside = filesBesideWords(files, message.text);

            return (
              <ListRow
                key={message.id}
                leading={
                  <span
                    className="agent-queue-lead"
                    {...(movable && !edited ? { "data-queue-handle": "" } : undefined)}
                  >
                    <span className="agent-queue-glyph">
                      <GLYPH.QUEUED />
                    </span>
                    <span className="agent-queue-grip">
                      <GLYPH.DRAG_HANDLE />
                    </span>
                  </span>
                }
                title={
                  <WordFilesOf files={files} words={message.text}>
                    <OneLine words={message.text}>
                      <SentWords text={message.text} line />
                    </OneLine>
                  </WordFilesOf>
                }
                attachments={beside.length === 0 ? undefined : <KeptFileChips files={beside} />}
                attachmentsOpen
                meta={queuer === undefined ? undefined : <ActorRef actor={queuer} faceOnly />}
                muted={edited}
                actionsAt={edited ? LIST_ROW_ACTIONS.ALWAYS : LIST_ROW_ACTIONS.HOVER}
                actions={
                  !controls ? undefined : edited ? (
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
                        <IconButton
                          size={BUTTON_SIZE.COMPACT}
                          label={QUEUE_WORDS.EDIT}
                          icon={<GLYPH.RENAME />}
                          onClick={() => onEdit(message)}
                        />
                      )}
                      <IconButton
                        variant={BUTTON_VARIANT.DANGER_QUIET}
                        size={BUTTON_SIZE.COMPACT}
                        label={QUEUE_WORDS.DELETE}
                        icon={<GLYPH.DELETE />}
                        onClick={() => {
                          setDoomed(message);
                          confirm.ask();
                        }}
                      />
                    </>
                  )
                }
              />
            );
          })}
        </List>
      </div>
      <ConfirmDialog open confirm={confirm} question={DELETE_QUESTION} />
    </div>
  );
}
