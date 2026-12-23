import { DENIES_WAITING } from "@repo/features/agent-approval-model";
import { runsGoal } from "@repo/features/agent-goal-model";
import { SERVER_HANDED } from "@repo/features/agent-servers-model";
import type { AgentSuggestion } from "@repo/features/agent-suggestion-live";
import {
  AGENT_BOUNDS,
  AGENT_STATUS,
  type AgentBrief,
  type AgentContext,
  type AgentPayer,
  type AgentStatus,
  type AgentUsage,
  hasWordsOrFiles,
  type UploadedAttachment,
} from "@repo/features/agent-wire";
import { FAILURE_REASON, remedyLabel, retriesBesideRemedy } from "@repo/features/failure-remedy";
import { harnessOfProvider } from "@repo/features/harness-spec";
import type { CatalogModel } from "@repo/features/models-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  commandLine,
  SLASH_COMMAND,
  type SlashCommand,
  typedCommand,
} from "@repo/features/slash-command";
import type { ShortcutChord } from "@repo/settings/shortcuts";
import {
  type ComposerNote,
  type ComposerRefusal,
  DROP_PAYLOAD,
  type DropTargetHandlers,
  NOTE_LINE_LOOK,
  NoteLine,
  useDropTarget,
} from "@repo/ui";
import { type Actor, actorName } from "@repo/ui/actor-model";
import { GLYPH } from "@repo/ui/icons";
import { absurd } from "effect";
import {
  type ComponentProps,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { uploadedAttachment } from "../attachment-upload.js";
import { usePrefetchEditorBundle, useWarmComposerWhenIdle } from "../bundle-loader.js";
import { useConnected } from "../connection.js";
import type { MenuEntry } from "../desktop/action-menu.js";
import { modEnterSends } from "../enter-sends.js";
import { failureShown } from "../failure-report.js";
import { useIntegrationStatuses } from "../integration-statuses.js";
import { PANEL_SPAN } from "../panel-spans.js";
import { useSteadyDoor } from "../steady-door.js";
import type { AgentModeControl } from "./agent-approvals.js";
import { AgentContextRing, ContextRingIcon } from "./agent-context.js";
import { contextHint } from "./agent-context-model.js";
import {
  type ConnectFailure,
  noteWhileOffline,
  paidByOf,
  planNameOf,
  providerOf,
} from "./agent-model.js";
import { AgentModelChip } from "./agent-model-chip.js";
import { PayerValue, usePayerPlan } from "./agent-payer.js";
import { type AgentServersControl, serversMenuPanel } from "./agent-servers.js";
import { useWordsOf } from "./box-words.js";
import { CONNECT_AN_AGENT } from "./connect-agent-banner.js";
import { useTakesPaneDrops } from "./drop-pane.js";
import { MENTION_MENU_SIDE, type MentionMenuSide } from "./mention-picker.js";
import {
  FOLD_WIDTH,
  MessageBoxBody,
  type MessageBoxControl,
  MessageBoxFrame,
  OVERFLOW_PRESS,
  UnopenedMessageBody,
  useMessageBox,
} from "./message-box.js";
import { useRepositoryRemedy } from "./repository-remedy.js";
import type { SkillSource } from "./skill-picker.js";
import { useMentionBox } from "./task-mentions.js";
import type { AgentComposerControl } from "./use-agent-composer.js";
import type { AgentModelControl } from "./use-agent-model.js";
import { useModifierHeld } from "./use-modifier-held.js";

export const PLACEHOLDER = {
  FIRST: "Ask to make changes",
  FOLLOW_UP: "Send a follow-up",
} as const;

function teammatePlaceholder(owner: Actor): string {
  return `Message ${actorName(owner, { possessive: true })} agent`;
}

export interface ComposerWords {
  readonly placeholder: string;
  readonly label: string;
  readonly send: string;
  readonly chord?: ShortcutChord | undefined;
  readonly inWords?: boolean | undefined;
}

export const BUTTON = {
  SEND: "Send",
  STOP: "Stop",
  STOPPING: "Stopping",
  SENDING: "Sending",
  QUEUE: "Queue",
  STEER: "Steer",
  SAVE: "Save",
} as const;

const NO_PLUS: readonly MenuEntry[] = [];

const SEND_WAY = {
  SAVE: { label: BUTTON.SAVE, icon: <GLYPH.DONE /> },
  QUEUE: { label: BUTTON.QUEUE, icon: <GLYPH.QUEUED /> },
  STEER: { label: BUTTON.STEER, icon: <GLYPH.STEER /> },
} as const;

export const COMPOSER_ROOM_CLASS =
  "agent-composer relative flex flex-col gap-control-gap px-ui-16 pt-0 pb-list-inset";

const COMPOSER_IN_PLACE_ROOM_CLASS =
  "agent-composer-in-place relative flex flex-col gap-control-gap";

export const COMPOSER_DOCK_CLASS = "px-ui-16 pt-0 pb-row-inset";

export function ComposerCard({
  children,
  inPlace = false,
  ...props
}: Omit<ComponentProps<"div">, "className"> & {
  inPlace?: boolean;
}): React.JSX.Element {
  return (
    <div className={inPlace ? COMPOSER_IN_PLACE_ROOM_CLASS : COMPOSER_ROOM_CLASS} {...props}>
      {children}
    </div>
  );
}

export interface ComposerAnswer {
  readonly question: ReactNode;
  readonly sendable: boolean;
  readonly inWords: boolean;
  readonly refuses: ComposerRefusal | undefined;
  readonly note: ComposerNote | undefined;
}

interface ComposerQueueing {
  readonly working: boolean;
  readonly enterQueues: boolean;
  readonly onQueue: () => void;
  readonly editing: boolean;
  readonly onSave: () => void;
  readonly onSteer: (() => void) | undefined;
  readonly onCancel: () => void;
}

export interface ComposerTaking {
  readonly focus: () => void;
  readonly letGo: () => void;
  readonly files: (files: readonly File[]) => void;
  readonly send: (focused: boolean) => void;
}

function placeholderOf(
  closed: boolean,
  wording: ComposerWords | undefined,
  owner: Actor | undefined,
  followsUp: boolean,
  firstPlaceholder: string | undefined,
): string {
  if (closed) return "";

  return (
    wording?.placeholder ??
    (owner !== undefined
      ? teammatePlaceholder(owner)
      : followsUp
        ? PLACEHOLDER.FOLLOW_UP
        : (firstPlaceholder ?? PLACEHOLDER.FIRST))
  );
}

function boxClassOf(closed: boolean, answer: ComposerAnswer | undefined): string | undefined {
  if (closed) return "opacity-60";

  return answer === undefined ? undefined : "inbox-answer";
}

function labelOf(wording: ComposerWords | undefined): string {
  return wording?.label ?? "Message to the agent";
}

function headOf(
  answer: ComposerAnswer | undefined,
  approvalsWaiting: number,
  closed: boolean,
): ReactNode {
  return (
    answer?.question ??
    (approvalsWaiting > 0 && !closed ? (
      <NoteLine look={NOTE_LINE_LOOK.LIST} data-approval-hint="">
        {DENIES_WAITING}
      </NoteLine>
    ) : undefined)
  );
}

function sendLabelOf(sendSays: string | undefined, wording: ComposerWords | undefined): string {
  return sendSays ?? wording?.send ?? BUTTON.SEND;
}

function sendsInWords(answer: ComposerAnswer | undefined, wording: ComposerWords | undefined) {
  return answer?.inWords === true || wording?.inWords === true;
}

function sendsNothing(
  answer: ComposerAnswer | undefined,
  sendsEmpty: boolean,
  editingQueued: boolean,
  holdsWords: boolean,
): boolean {
  return answer === undefined ? !sendsEmpty && !editingQueued && !holdsWords : !answer.sendable;
}

export interface AgentComposerProps {
  agentId?: string | undefined;
  status: AgentStatus;
  stoppable?: boolean;
  steers?: boolean;
  composer: AgentComposerControl;
  model: AgentModelControl | undefined;
  models: readonly CatalogModel[] | undefined;
  modelsFailed: boolean;
  readModels: () => void;
  usage: AgentUsage | undefined;
  payer?: AgentPayer | undefined;
  payerSubscriptionId?: string | undefined;
  owner?: Actor | undefined;
  servers: AgentServersControl | undefined;
  plus?: readonly MenuEntry[] | undefined;
  context?: AgentContext | undefined;
  brief?: AgentBrief | undefined;
  onStop: () => Promise<boolean>;
  followsUp: boolean;
  firstPlaceholder?: string | undefined;
  keywords?: readonly string[] | undefined;
  skills: SkillSource | undefined;
  replyDoor?: RefObject<((words: string) => void) | undefined> | undefined;
  sendsEmpty?: boolean;
  closedRemedy?: ReactNode;
  takesFiles?: boolean;
  takesWhileSending?: boolean;
  uploadsMedia?: boolean;
  inPlace?: boolean;
  wording?: ComposerWords | undefined;
  sendSays?: string | undefined;
  over?: ReactNode;
  maxLength?: number;
  tools?: ((narrow: boolean) => ReactNode) | undefined;
  actions?: ((narrow: boolean) => ReactNode) | undefined;
  beforeSend?: ((narrow: boolean) => ReactNode) | undefined;
  sendable?: boolean;
  unpaid?: ConnectFailure | undefined;
  onKey?: ((event: KeyboardEvent) => boolean) | undefined;
  onLeave?: (() => void) | undefined;
  focusedByOwner?: boolean;
  takesFocus?: boolean;
  listSide?: MentionMenuSide;
  queueing?: ComposerQueueing | undefined;
  answer?: ComposerAnswer | undefined;
  mode?: AgentModeControl | undefined;
  approvalsWaiting?: number;
  onClear?: (() => Promise<boolean>) | undefined;
  pooledAs?: string | undefined;
  startsGoal?: boolean | undefined;
  takesDrops?: boolean | undefined;
  suggestion?: AgentSuggestion | null | undefined;
  modelAsked?: number | undefined;
  taking?: RefObject<ComposerTaking | undefined> | undefined;
  shell?: ComposerShell | undefined;
}

interface ShellDoor {
  readonly submit: () => void;
  readonly target: DropTargetHandlers | undefined;
}

interface ComposerShell {
  readonly frame: RefObject<HTMLElement | null>;
  readonly door: RefObject<ShellDoor | undefined>;
  readonly dropping: (dropping: boolean) => void;
}

function ComposerCardFrame({
  status,
  closed,
  inPlace,
  over,
  className,
  head,
  frame,
  dropping,
  onSubmit,
  target,
  children,
}: {
  status: AgentStatus;
  closed: boolean;
  inPlace: boolean;
  over: ReactNode;
  className: string | undefined;
  head: ReactNode;
  frame: RefObject<HTMLElement | null>;
  dropping: boolean;
  onSubmit: () => void;
  target: DropTargetHandlers | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <ComposerCard
      data-status={status}
      data-closed={closed ? "" : undefined}
      inPlace={inPlace}
      {...target}
    >
      {over}
      <MessageBoxFrame
        frame={frame}
        className={className}
        dropping={dropping}
        onSubmit={onSubmit}
        head={head}
      >
        {children}
      </MessageBoxFrame>
    </ComposerCard>
  );
}

export function AgentComposer({
  agentId,
  status,
  stoppable = status === AGENT_STATUS.RUNNING,
  steers = stoppable,
  composer,
  model,
  models,
  modelsFailed,
  readModels,
  usage,
  payer,
  payerSubscriptionId,
  owner,
  servers,
  plus = NO_PLUS,
  context,
  brief,
  onStop,
  followsUp,
  firstPlaceholder,
  keywords = [],
  skills,
  replyDoor,
  sendsEmpty = false,
  closedRemedy,
  inPlace = false,
  takesFiles = true,
  takesWhileSending = false,
  uploadsMedia = false,
  wording,
  sendSays,
  over,
  maxLength = AGENT_BOUNDS.MAX_MESSAGE_CHARS,
  tools,
  actions,
  beforeSend,
  sendable = true,
  unpaid,
  onKey,
  onLeave,
  focusedByOwner = false,
  takesFocus = true,
  listSide = MENTION_MENU_SIDE.ABOVE,
  queueing,
  answer,
  mode,
  approvalsWaiting = 0,
  onClear,
  startsGoal = false,
  pooledAs,
  takesDrops = false,
  suggestion,
  modelAsked = 0,
  taking,
  shell,
}: AgentComposerProps): React.JSX.Element {
  const connected = useConnected();
  const provider = model === undefined ? undefined : providerOf(model.choice.model);

  const runtime =
    model?.runtime ?? (provider === undefined ? undefined : harnessOfProvider(provider));

  const paying = model === undefined ? payer : paidByOf(payer, usage, model.runtime);

  const planName = planNameOf(
    usePayerPlan(paying, payerSubscriptionId, (payer ?? usage?.payer) === undefined, owner),
  );

  const payerValue =
    paying === undefined ? undefined : (
      <PayerValue
        payer={paying}
        provider={provider}
        usage={usage}
        owner={owner}
        planName={planName}
      />
    );

  const [contextOpen, setContextOpen] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [modelAsk, setModelAsk] = useState(0);
  const [clearing, setClearing] = useState(false);
  const [unpaidAsked, setUnpaidAsked] = useState(false);

  if (unpaidAsked && unpaid === undefined) setUnpaidAsked(false);

  if (stopping && !stoppable) setStopping(false);
  const latest = useRef(composer);
  latest.current = composer;
  const closed = composer.closed !== undefined;
  const held = composer.sending || closed || clearing;
  const boxHeld = closed || clearing || (composer.sending && !takesWhileSending);
  const editingQueued = queueing?.editing === true;

  const reach = {
    model: model !== undefined,
    session: onClear !== undefined,
    goal: runsGoal(runtime) && (onClear !== undefined || startsGoal),
  };

  const statuses = useIntegrationStatuses();

  const [setAside, setSetAside] = useState<string | undefined>(undefined);

  const suggested =
    suggestion === undefined ||
    suggestion === null ||
    suggestion.text === setAside ||
    closed ||
    editingQueued ||
    answer !== undefined
      ? undefined
      : suggestion;

  const words = composer.held.words;
  const heldFiles = composer.held.attachments;
  const holdsWords = useWordsOf(words, (text) => hasWordsOrFiles(text.trim(), heldFiles));

  const box: MessageBoxControl<UploadedAttachment> = useMessageBox({
    draft: words,
    setDraft: (text) => composer.updateHeld((now) => ({ ...now, text })),
    suggestion: suggested?.text,
    placeholder: placeholderOf(closed, wording, owner, followsUp, firstPlaceholder),
    label: labelOf(wording),
    maxLength,
    held: boxHeld,
    takesFiles,
    upload: uploadsMedia ? uploadedAttachment : undefined,
    holder: {
      attachments: composer.held.attachments,
      update: (next) =>
        composer.updateHeld((now) => ({ ...now, attachments: next(now.attachments) })),
    },
    self: agentId,
    skills,
    commands:
      editingQueued || (!reach.model && !reach.session && !reach.goal)
        ? undefined
        : { reach, onRun: (name) => runCommand(name, true) },
    keywords,
    servers: {
      statuses,
      workspaceId: servers?.workspaceId,
      place: {
        disabled: servers?.disabled ?? [],
        handed: steers ? SERVER_HANDED.STEERS : SERVER_HANDED.OPENS,
      },
    },
    onLeave: editingQueued ? queueing.onCancel : onLeave,
    side: listSide,
    onSubmit: () => submit(),
    onKey: (event) => queueKey(event) || (!files.reading && onKey?.(event) === true),
    takesFocus,
    focusedByOwner,
    keystrokeSpan: answer === undefined ? undefined : PANEL_SPAN.KEYSTROKE_INBOX_ANSWER,
    pooledAs,
    takesDropsFor: takesDrops ? agentId : undefined,
    frame: shell?.frame,
  });

  const { editor, room, frame, files } = box;
  const takeDrop = useSteadyDoor(box.take);
  const inPane = useTakesPaneDrops(boxHeld || !box.takes ? undefined : takeDrop, !inPlace);
  const sendHeld = held || !sendable || unpaid !== undefined || files.reading;

  const empty = sendsNothing(answer, sendsEmpty, editingQueued, holdsWords);

  const showsStop = empty && stoppable && !composer.sending && !editingQueued;
  const queues = queueing?.working && !empty && !held && !files.reading && !editingQueued;
  const steersQueued = editingQueued && queueing.onSteer !== undefined;
  const modifierHeld = useModifierHeld(queues || steersQueued);
  const queuesNow = queues && queueing.enterQueues !== modifierHeld;
  const sendNote = noteWhileOffline(composer.note, connected);
  const repositoryRemedy = useRepositoryRemedy();

  const remedy =
    sendNote === undefined
      ? undefined
      : repositoryRemedy(sendNote, () => {
          if (latest.current.note === sendNote) latest.current.retry();
        });

  const remedyWords = sendNote === undefined ? undefined : remedyLabel(sendNote);

  const refusedNote = (words: string): ComposerNote => ({
    words,
    failure: failureShown({
      surface: FAILURE_SURFACE.AGENT_COMPOSER,
      cause: FAILURE_REASON.OTHER,
      about: { agentId },
      refused: true,
    }),
  });

  const own = box.note?.cut === true && sendNote !== undefined ? undefined : box.note?.note;
  const unpaidRemedy = unpaid === undefined ? undefined : repositoryRemedy(unpaid);
  const unpaidWords = unpaid === undefined ? undefined : remedyLabel(unpaid);

  const unpaidNote: ComposerNote | undefined =
    unpaid === undefined || !unpaidAsked
      ? undefined
      : {
          words: CONNECT_AN_AGENT,
          failure: failureShown({
            surface: FAILURE_SURFACE.AGENT_SEND,
            cause: unpaid,
            about: { agentId },
            refused: true,
          }),
          remedy:
            unpaidWords === undefined || unpaidRemedy === undefined
              ? undefined
              : { label: unpaidWords, onClick: unpaidRemedy },
        };

  const boxNote: ComposerNote | undefined =
    (composer.closed === undefined
      ? undefined
      : { ...refusedNote(composer.closed), mends: closedRemedy }) ??
    own ??
    (sendNote === undefined
      ? (model?.note ?? mode?.note) === undefined
        ? undefined
        : refusedNote(model?.note ?? mode?.note ?? "")
      : {
          words: sendNote.text,
          failure: failureShown({
            surface: FAILURE_SURFACE.AGENT_SEND,
            cause: sendNote.cause ?? sendNote,
            about: { agentId },
          }),
          remedy:
            remedyWords === undefined || remedy === undefined
              ? undefined
              : { label: remedyWords, onClick: remedy },
          onRetry:
            remedyWords === undefined || retriesBesideRemedy(sendNote) ? composer.retry : undefined,
        });

  const sendLabel = sendLabelOf(sendSays, wording);

  const refocus = useRef(false);
  const [sends, setSends] = useState(0);
  useEffect(() => {
    if (sends === 0 || held || !refocus.current) return;
    refocus.current = false;
    const active = document.activeElement;

    const dropped =
      active === null ||
      active === document.body ||
      room.current?.contains(active) === true ||
      (active instanceof HTMLButtonElement &&
        active.type === "submit" &&
        frame.current?.contains(active) === true);

    if (dropped) {
      editor.current?.focus();
    }
  }, [held, sends, room, editor, frame]);

  useEffect(() => {
    if (replyDoor === undefined) return undefined;
    replyDoor.current = (words) => {
      editor.current?.insertQuote(words);
    };

    return () => {
      replyDoor.current = undefined;
    };
  }, [replyDoor, editor]);

  const taken = useRef(files.attach);
  taken.current = files.attach;
  const sentFrom = useRef<(focused: boolean) => void>(() => undefined);

  const focusWaits = useRef(false);

  useLayoutEffect(() => {
    if (taking === undefined) return undefined;
    taking.current = {
      focus: () => {
        focusWaits.current = editor.current === undefined;
        editor.current?.focus();
      },
      letGo: () => {
        focusWaits.current = false;
      },
      files: (dropped) => taken.current(dropped),
      send: (focused) => sentFrom.current(focused),
    };

    return () => {
      taking.current = undefined;
    };
  }, [taking, editor]);

  useLayoutEffect(() => {
    if (!focusWaits.current || editor.current === undefined) return;
    focusWaits.current = false;
    editor.current.focus();
  });

  useMentionBox(
    answer === undefined ? (mention) => editor.current?.insertMention(mention) : undefined,
  );

  const stop = () => {
    setStopping(true);
    onStop().then(
      (took) => setStopping(took),
      () => setStopping(false),
    );
  };

  const sentBy = (
    go: () => void,
    focused = frame.current?.contains(document.activeElement) === true,
  ) => {
    if (suggested !== undefined) setSetAside(suggested.text);
    box.quiet();
    refocus.current = focused;
    go();
    files.settle();
    setSends((count) => count + 1);
  };

  const steer = () => sentBy(composer.send);
  sentFrom.current = (focused) => sentBy(composer.send, focused);

  const runCommand = (name: SlashCommand, chosen: boolean) => {
    switch (name) {
      case SLASH_COMMAND.COMPACT:
      case SLASH_COMMAND.GOAL:
        if (chosen) editor.current?.replace(commandLine(name, words.get()));

        return;

      case SLASH_COMMAND.MODEL:
        editor.current?.clear();
        setModelAsk((was) => was + 1);

        return;
      case SLASH_COMMAND.CLEAR:
      case SLASH_COMMAND.NEW:
        editor.current?.clear();

        if (onClear === undefined) return;
        refocus.current = frame.current?.contains(document.activeElement) === true;
        setClearing(true);
        setSends((count) => count + 1);
        onClear().then(
          () => setClearing(false),
          () => setClearing(false),
        );

        return;
      default:
        return absurd(name);
    }
  };

  const submit = () => {
    const command = editingQueued ? undefined : typedCommand(words.get(), reach);

    if (command !== undefined) return runCommand(command, false);

    if (unpaid !== undefined) return setUnpaidAsked(true);

    if (editingQueued) return sentBy(queueing.onSave);

    if (queuesNow) return sentBy(queueing.onQueue);
    steer();
  };

  const sendOtherWay = (pressQueues: boolean) => {
    if (editingQueued) return queueing.onSteer === undefined ? undefined : sentBy(queueing.onSteer);

    if (pressQueues) return steer();

    if (queueing !== undefined) sentBy(queueing.onQueue);
  };

  const queueKey = (event: KeyboardEvent): boolean => {
    if (queueing === undefined) return false;

    if (!modEnterSends(event)) return false;

    if (editingQueued) {
      if (!sendHeld && steersQueued) sendOtherWay(false);

      return true;
    }

    if (!queues || !sendable) return false;
    sendOtherWay(queueing.enterQueues);

    return true;
  };

  const sendWay =
    editingQueued && !modifierHeld
      ? SEND_WAY.SAVE
      : queuesNow
        ? SEND_WAY.QUEUE
        : (queues || steersQueued) && modifierHeld
          ? SEND_WAY.STEER
          : undefined;

  const narrowTools = box.folds(FOLD_WIDTH.TOOLS);
  const toolsDrawn = useMemo(() => tools?.(narrowTools), [tools, narrowTools]);
  const narrowModel = box.folds(FOLD_WIDTH.MODEL);

  const modelChip = useMemo(
    () =>
      model === undefined ? null : (
        <AgentModelChip
          model={model}
          models={models}
          modelsFailed={modelsFailed}
          readModels={readModels}
          usage={usage}
          payer={payer}
          payerSubscriptionId={payerSubscriptionId}
          owner={owner}
          narrow={narrowModel}
          permissions={mode}
          asked={modelAsk + modelAsked}
        />
      ),
    [
      model,
      models,
      modelsFailed,
      readModels,
      usage,
      payer,
      payerSubscriptionId,
      owner,
      narrowModel,
      mode,
      modelAsk,
      modelAsked,
    ],
  );

  const plusRows: readonly MenuEntry[] = useMemo(
    () => [...(servers === undefined ? [] : [serversMenuPanel(servers, statuses)]), ...plus],
    [servers, statuses, plus],
  );

  const dropping = files.drop.over;
  const target = inPane ? undefined : files.drop.target;
  useLayoutEffect(() => {
    if (shell !== undefined) shell.door.current = { submit: () => submit(), target };
  });
  useEffect(() => shell?.dropping(dropping), [shell, dropping]);

  const body = (
    <MessageBoxBody
      box={box}
      plus={plusRows}
      tools={toolsDrawn}
      actions={
        <>
          {actions?.(box.folds(FOLD_WIDTH.ACTIONS))}
          {modelChip}
          <AgentContextRing
            context={context}
            brief={brief}
            payer={payerValue}
            open={contextOpen}
            onOpenChange={box.handBack(setContextOpen)}
          />
        </>
      }
      more={[
        ...(context === undefined
          ? []
          : [
              {
                press: OVERFLOW_PRESS.CONTEXT,
                entries: [
                  {
                    label: contextHint(context),
                    icon: <ContextRingIcon context={context} />,
                    onSelect: () => setContextOpen(true),
                  },
                ],
              },
            ]),
      ]}
      beforeSend={beforeSend?.(box.folds(FOLD_WIDTH.ACTIONS))}
      send={{
        label: sendWay?.label ?? sendLabel,
        ...(sendWay === undefined ? undefined : { icon: sendWay.icon }),
        inWords: sendsInWords(answer, wording),
        refuses:
          unpaid === undefined
            ? answer?.refuses
            : {
                onRefused: () => setUnpaidAsked(true),
                words: undefined,
                reason: CONNECT_AN_AGENT,
              },
        chord: wording?.chord,
        onHold: queues || steersQueued ? () => sendOtherWay(queuesNow === true) : undefined,
        empty,
        held: sendHeld,
        busy: composer.sending,
        busyLabel: BUTTON.SENDING,
      }}
      stop={
        showsStop
          ? { label: BUTTON.STOP, onStop: stop, busy: stopping, busyLabel: BUTTON.STOPPING }
          : undefined
      }
      notes={[answer?.note, unpaidNote, boxNote]}
    />
  );

  if (shell !== undefined) return body;

  return (
    <ComposerCardFrame
      status={status}
      closed={closed}
      inPlace={inPlace}
      over={over}
      className={boxClassOf(closed, answer)}
      head={headOf(answer, approvalsWaiting, closed)}
      frame={frame}
      dropping={dropping}
      onSubmit={() => submit()}
      target={target}
    >
      {body}
    </ComposerCardFrame>
  );
}

interface UnopenedDoors {
  readonly onFocusIn: () => void;
  readonly onDragIn: () => void;
  readonly onFiles: (files: readonly File[]) => void;
  readonly onSend: () => void;
}

function UnopenedAgentBody({
  composer,
  owner,
  followsUp,
  firstPlaceholder,
  wording,
  sendSays,
  takesFiles = true,
  takesWhileSending = false,
  sendsEmpty = false,
  sendable = true,
  unpaid,
  answer,
  shell,
  onFocusIn,
  onDragIn,
  onFiles,
  onSend,
}: AgentComposerProps & UnopenedDoors & { shell: ComposerShell }): React.JSX.Element {
  const closed = composer.closed !== undefined;
  const held = composer.sending || closed;
  const takes = takesFiles && !closed && (takesWhileSending || !composer.sending);
  const prefetchEditor = usePrefetchEditorBundle();

  useEffect(() => prefetchEditor(), [prefetchEditor]);
  useWarmComposerWhenIdle();

  const drop = useDropTarget(
    (dropped) => {
      if (dropped.kind === DROP_PAYLOAD.FILES) onFiles(dropped.files);
    },
    { open: takes },
  );

  useLayoutEffect(() => {
    shell.door.current = {
      submit: onSend,
      target: {
        onDragOver: (event) => {
          onDragIn();
          drop.target.onDragOver(event);
        },
        onDragLeave: drop.target.onDragLeave,
        onDrop: drop.target.onDrop,
      },
    };
  });

  return (
    <UnopenedMessageBody
      placeholder={placeholderOf(closed, wording, owner, followsUp, firstPlaceholder)}
      label={labelOf(wording)}
      onOpen={onFocusIn}
      send={{
        label: sendLabelOf(sendSays, wording),
        inWords: sendsInWords(answer, wording),
        refuses:
          unpaid === undefined
            ? answer?.refuses
            : { onRefused: onSend, words: undefined, reason: CONNECT_AN_AGENT },
        chord: wording?.chord,
        empty: sendsNothing(answer, sendsEmpty, false, false),
        held: held || !sendable || unpaid !== undefined,
        busy: composer.sending,
        busyLabel: BUTTON.SENDING,
      }}
      notes={[answer?.note]}
    />
  );
}

export function OpeningAgentComposer({
  opened,
  onFocusIn,
  onDragIn,
  onFiles,
  onSend,
  ...props
}: AgentComposerProps & UnopenedDoors & { opened: boolean }): React.JSX.Element {
  const { status, composer, over, inPlace = false, answer, approvalsWaiting = 0 } = props;
  const frame = useRef<HTMLElement>(null);
  const door = useRef<ShellDoor | undefined>(undefined);
  const [dropping, setDropping] = useState(false);
  const shell = useMemo<ComposerShell>(() => ({ frame, door, dropping: setDropping }), []);

  const target = useMemo<DropTargetHandlers | undefined>(
    () => ({
      onDragOver: (event) => door.current?.target?.onDragOver(event),
      onDragLeave: (event) => door.current?.target?.onDragLeave(event),
      onDrop: (event) => door.current?.target?.onDrop(event),
    }),
    [],
  );

  const closed = composer.closed !== undefined;

  return (
    <ComposerCardFrame
      status={status}
      closed={closed}
      inPlace={inPlace}
      over={over}
      className={boxClassOf(closed, answer)}
      head={headOf(answer, approvalsWaiting, closed)}
      frame={frame}
      dropping={dropping}
      onSubmit={() => door.current?.submit()}
      target={target}
    >
      {opened ? (
        <AgentComposer {...props} shell={shell} />
      ) : (
        <UnopenedAgentBody
          {...props}
          shell={shell}
          onFocusIn={onFocusIn}
          onDragIn={onDragIn}
          onFiles={onFiles}
          onSend={onSend}
        />
      )}
    </ComposerCardFrame>
  );
}
