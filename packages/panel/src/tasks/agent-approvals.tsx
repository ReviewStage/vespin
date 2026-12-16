import {
  ALWAYS_ALLOW,
  type AlwaysAllow,
  alwaysAllowOf,
  answerFailedOf,
  HELD_WORDS,
  type HeldAsk as HeldAskOf,
  heldAbout,
  heldWith,
  markedAsk as markedAskOf,
  SETTLED_WORD,
  sameHeld,
  toolAlwaysWords,
} from "@repo/features/agent-approval-model";
import {
  AGENT_PERMISSION_MODE,
  type AgentPendingApproval,
  type AgentPermissionMode,
  APPROVAL_ANSWER,
  APPROVAL_BOUNDS,
  type ApprovalAnswer,
  type ApprovalAnswerRequest,
} from "@repo/features/agent-approval-wire";
import { AGENT_PART, type AgentPart } from "@repo/features/agent-parts";
import { modesOf, modeTakenOn } from "@repo/features/agent-runtime-modes";
import type { AgentApprovalAnswerView } from "@repo/features/agent-view";
import {
  AGENT_KIND,
  AGENT_STATUS,
  type AgentRuntime,
  type AgentSummary,
} from "@repo/features/agent-wire";
import { allowedCommandWords } from "@repo/features/allowed-command-model";
import { harnessOfProvider } from "@repo/features/harness-spec";
import { providerOf } from "@repo/features/model-label";
import { drawnCall } from "@repo/features/native-tool-calls";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { PERMISSION_MODE_HINT, PERMISSION_MODE_LABEL, PERMISSION_MODE_WORDS } from "@repo/settings";
import {
  APPROVAL_ACTION,
  APPROVAL_OFFER,
  type ApprovalAction,
  ApprovalActions,
  type ApprovalOffer,
  AskFirstIcon,
  AutoApproveIcon,
  BUTTON_VARIANT,
  Button,
  COMPOSER_LOOK,
  COMPOSER_SEND_TONE,
  DENY_NOTE_WORDS,
  type DenyNoteDoors,
  FullAccessIcon,
  type MenuRow,
  STATUS_TONE,
} from "@repo/ui";
import type { ShownError } from "@repo/ui/reported-failure";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { TOOL_PART_STATE } from "@repo/wire/ui-messages";

import { Predicate } from "effect";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";
import type { AgentActAnswer, Unreached } from "../act.js";
import { failureShown } from "../failure-report.js";
import { showToast } from "../toast.js";
import { selectAppSettingsView, useAppStateSlice } from "../use-app-state.js";
import { useHandedWords } from "./box-words.js";
import { MessageBox, useMessageBox } from "./message-box.js";
import type { HeldCall } from "./transcript-blocks.js";
import type { MessageSender } from "./use-agent-composer.js";

export type PermissionModeWriter = (
  agentId: string,
  permissionMode: AgentPermissionMode,
) => Promise<AgentActAnswer>;

type ApprovalActAnswer = AgentApprovalAnswerView | Unreached<"unanswered">;

export type ApprovalAnswerWriter = (
  agentId: string,
  approvalId: string,
  request: ApprovalAnswerRequest,
) => Promise<ApprovalActAnswer>;

export const MODE_GLYPH = {
  [AGENT_PERMISSION_MODE.ASK]: AskFirstIcon,
  [AGENT_PERMISSION_MODE.AUTO]: AutoApproveIcon,
  [AGENT_PERMISSION_MODE.FULL_ACCESS]: FullAccessIcon,
} as const satisfies Record<AgentPermissionMode, () => React.JSX.Element>;

export const MODE_GROUP = PERMISSION_MODE_WORDS.GROUP;

export const MODE_QUESTION = PERMISSION_MODE_WORDS.QUESTION;

const MODE_APPLIES = PERMISSION_MODE_WORDS.APPLIES;

const MODE_CHANGE_FAILED = PERMISSION_MODE_WORDS.CHANGE_FAILED;

const WIRE_ANSWER = {
  [APPROVAL_ACTION.ALLOW]: APPROVAL_ANSWER.ALLOW,
  [APPROVAL_ACTION.ALLOW_FOR_AGENT]: APPROVAL_ANSWER.ALLOW_FOR_AGENT,
  [APPROVAL_ACTION.ALLOW_FOR_TOOL]: APPROVAL_ANSWER.ALLOW_FOR_TOOL,
  [APPROVAL_ACTION.DENY]: APPROVAL_ANSWER.DENY,
} as const satisfies Record<ApprovalAction, ApprovalAnswer>;

function modeOf(agent: Pick<AgentSummary, "permissionMode">): AgentPermissionMode {
  return agent.permissionMode ?? AGENT_PERMISSION_MODE.FULL_ACCESS;
}

export interface AgentModeControl {
  readonly mode: AgentPermissionMode;
  readonly modes: readonly AgentPermissionMode[];
  readonly choose: (mode: AgentPermissionMode) => void;
  readonly applies: string | undefined;
  readonly note: string | undefined;
}

function choosesMode(runtime: AgentRuntime | undefined): boolean {
  return modesOf(runtime).length > 1;
}

export function useAgentPermissionMode(input: {
  agent: Pick<AgentSummary, "id" | "runtime" | "permissionMode" | "kind"> | undefined;
  write: PermissionModeWriter;
}): AgentModeControl | undefined {
  const { agent } = input;
  const [note, setNote] = useState<{ agentId: string; words: string } | undefined>(undefined);
  const latest = useRef(input);
  latest.current = input;
  const writes = useRef(0);
  const runtime = agent?.runtime;

  const mode =
    agent === undefined || agent.kind === AGENT_KIND.MANAGER || !choosesMode(runtime)
      ? undefined
      : modeOf(agent);

  const noted = note !== undefined && note.agentId === agent?.id ? note.words : undefined;

  const choose = useCallback((next: AgentPermissionMode) => {
    const now = latest.current.agent;

    if (now === undefined || next === modeOf(now)) return;
    writes.current += 1;
    const write = writes.current;
    setNote(undefined);
    showToast({
      replayUnmasked: true,
      words: `${PERMISSION_MODE_LABEL[next]}. ${MODE_APPLIES}`,
      tone: STATUS_TONE.COMPLETE,
      glyph: MODE_GLYPH[next],
    });
    latest.current.write(now.id, next).then((answer) => {
      if (write !== writes.current || !("failure" in answer)) return;
      setNote({ agentId: now.id, words: MODE_CHANGE_FAILED });
    });
  }, []);

  return useMemo(
    () =>
      mode === undefined
        ? undefined
        : { mode, modes: modesOf(runtime), choose, applies: MODE_APPLIES, note: noted },
    [mode, runtime, choose, noted],
  );
}

const selectDefaultMode = (state: AppStateSnapshot): AgentPermissionMode =>
  selectAppSettingsView(state)?.agentPermissionMode ?? AGENT_PERMISSION_MODE.FULL_ACCESS;

export function useNewAgentPermissionMode(input: {
  model: string | undefined;
  picked: AgentPermissionMode | undefined;
  choose: (mode: AgentPermissionMode) => void;
}): AgentModeControl | undefined {
  const fallback = useAppStateSlice(selectDefaultMode) ?? AGENT_PERMISSION_MODE.FULL_ACCESS;

  const provider = input.model === undefined ? undefined : providerOf(input.model);
  const runtime = provider === undefined ? undefined : harnessOfProvider(provider);

  const mode = modeTakenOn(runtime, input.picked ?? fallback);

  if (!choosesMode(runtime) || mode === undefined) return undefined;

  return {
    mode,
    modes: modesOf(runtime),
    choose: input.choose,
    applies: undefined,
    note: undefined,
  };
}

export function modeShown(control: AgentModeControl | undefined): AgentPermissionMode | undefined {
  return control === undefined || control.mode === AGENT_PERMISSION_MODE.FULL_ACCESS
    ? undefined
    : control.mode;
}

export function modeMenuRows(control: AgentModeControl): readonly MenuRow[] {
  return control.modes.map((mode) => {
    const Glyph = MODE_GLYPH[mode];

    return {
      id: mode,
      label: PERMISSION_MODE_LABEL[mode],
      icon: <Glyph />,
      detail: PERMISSION_MODE_HINT[mode],
      detailUnder: true,
    };
  });
}

type HeldAsk = HeldAskOf<ApprovalAction, ShownError>;

function markedAsk(ask: HeldAsk, messaged: boolean, agent: Pick<AgentSummary, "status">): HeldAsk {
  return markedAskOf(ask, messaged, agent.status === AGENT_STATUS.RUNNING);
}

export interface ApprovalView {
  readonly approval: AgentPendingApproval;
  readonly answering: ApprovalAction | undefined;
  readonly settled: string | undefined;
  readonly error: ShownError | undefined;
  readonly onAnswer: (answer: ApprovalAction, message?: string) => void;
}

export interface AgentApprovalsControl {
  readonly asks: readonly ApprovalView[];
  readonly waiting: number;
  readonly messageSent: (sent: Promise<AgentActAnswer>) => void;
}

export function useApprovingSend(
  onMessage: MessageSender,
  approvals: Pick<AgentApprovalsControl, "messageSent">,
): MessageSender {
  const { messageSent } = approvals;

  return useCallback<MessageSender>(
    (...sent) => {
      const answered = onMessage(...sent);
      messageSent(answered);

      return answered;
    },
    [messageSent, onMessage],
  );
}

export function useAgentApprovals(input: {
  agent: Pick<AgentSummary, "id" | "status" | "pendingApprovals">;
  write: ApprovalAnswerWriter;
}): AgentApprovalsControl {
  const { agent } = input;
  const pending = agent.pendingApprovals ?? NO_ASKS;
  const running = agent.status === AGENT_STATUS.RUNNING;

  const [state, setState] = useState<{
    agentId: string;
    held: ReadonlyMap<string, HeldAsk>;
  }>(() => ({ agentId: agent.id, held: new Map() }));

  const fresh =
    state.agentId === agent.id ? state : { agentId: agent.id, held: new Map<string, HeldAsk>() };

  const held = heldWith(fresh.held, pending, running);
  const same = fresh === state && sameHeld(held, state.held);

  if (!same) setState({ ...fresh, held });
  const standing = same ? state.held : held;
  const latest = useRef(input);
  latest.current = input;

  const settle = useCallback(
    (agentId: string, id: string, change: (ask: HeldAsk) => HeldAsk) =>
      setState((was) => {
        const ask = was.held.get(id);

        if (was.agentId !== agentId || ask === undefined) return was;

        return { ...was, held: new Map(was.held).set(id, change(ask)) };
      }),
    [],
  );

  const answer = useCallback(
    (agentId: string, id: string, card: ApprovalAction, message?: string) => {
      settle(agentId, id, (ask) => ({ ...ask, answering: card, error: undefined }));

      const request: ApprovalAnswerRequest =
        message === undefined
          ? { answer: WIRE_ANSWER[card] }
          : { answer: WIRE_ANSWER[card], message };

      latest.current
        .write(agentId, id, request)
        .then((answered) => settle(agentId, id, (ask) => answeredAsk(ask, answered, agentId)));
    },
    [settle],
  );

  const messageSent = useCallback((sent: Promise<AgentActAnswer>) => {
    const { agent: sentTo } = latest.current;
    const waitingIds = (sentTo.pendingApprovals ?? NO_ASKS).map((each) => each.id);

    if (waitingIds.length === 0) return;

    const mark = (messaged: boolean) =>
      setState((was) => {
        if (was.agentId !== sentTo.id) return was;
        const next = new Map(was.held);

        for (const id of waitingIds) {
          const ask = next.get(id);

          if (ask !== undefined) next.set(id, markedAsk(ask, messaged, latest.current.agent));
        }

        return { ...was, held: next };
      });

    mark(true);
    sent.then(
      (answer) => {
        if ("failure" in answer) mark(false);
      },
      () => mark(false),
    );
  }, []);

  const asks = useMemo(
    () =>
      [...standing.values()]
        .toSorted((a, b) => a.approval.askedAt - b.approval.askedAt)
        .map(
          (ask): ApprovalView => ({
            approval: ask.approval,
            answering: ask.answering,
            settled: ask.settled,
            error: ask.error,
            onAnswer: (card, message) => answer(agent.id, ask.approval.id, card, message),
          }),
        ),
    [standing, answer, agent.id],
  );

  return {
    asks,
    waiting: asks.filter((ask) => ask.settled === undefined).length,
    messageSent,
  };
}

function answeredAsk(ask: HeldAsk, answered: ApprovalActAnswer, agentId: string): HeldAsk {
  if ("approval" in answered) {
    return { ...ask, answering: undefined, settled: SETTLED_WORD[answered.approval.status] };
  }

  if ("approvalStatus" in answered && answered.approvalStatus !== undefined) {
    return { ...ask, answering: undefined, settled: SETTLED_WORD[answered.approvalStatus] };
  }

  const { words, refused } = answerFailedOf(answered.failure);

  return {
    ...ask,
    answering: undefined,
    error: {
      words,
      failure: failureShown({
        surface: FAILURE_SURFACE.AGENT_APPROVAL,
        cause: "cause" in answered && answered.cause !== undefined ? answered.cause : answered,
        about: { agentId },
        ...(refused ? { refused: true } : undefined),
      }),
    },
  };
}

const NO_ASKS: readonly AgentPendingApproval[] = [];

const NO_FOLDED: ReadonlySet<string> = new Set();

function DenyNoteBox({ busy, maxLength, onDeny, onCancel }: DenyNoteDoors): React.JSX.Element {
  const [words, setWords] = useState("");

  const deny = () => {
    if (busy) return;
    const message = words.trim();
    onDeny(message === "" ? undefined : message);
  };

  const box = useMessageBox({
    draft: useHandedWords(words),
    setDraft: setWords,
    placeholder: DENY_NOTE_WORDS.PLACEHOLDER,
    label: DENY_NOTE_WORDS.LABEL,
    maxLength: maxLength ?? APPROVAL_BOUNDS.MAX_MESSAGE_CHARS,
    onSubmit: deny,
    onLeave: busy ? undefined : onCancel,
    held: busy,
    takesFiles: false,
    focus: true,
  });

  return (
    <MessageBox
      box={box}
      look={COMPOSER_LOOK.CARD}
      className="comment-field approval-deny-note"
      beforeSend={
        <Button variant={BUTTON_VARIANT.QUIET} disabled={busy} onClick={onCancel}>
          <ReplayUnmask>{DENY_NOTE_WORDS.CANCEL}</ReplayUnmask>
        </Button>
      }
      send={{
        label: DENY_NOTE_WORDS.DENY,
        inWords: true,
        tone: COMPOSER_SEND_TONE.DANGER,
        empty: false,
        busy,
        busyLabel: DENY_NOTE_WORDS.DENYING,
      }}
    />
  );
}

const OFFER_OF_ALWAYS = {
  [ALWAYS_ALLOW.NONE]: APPROVAL_OFFER.ONCE,
  [ALWAYS_ALLOW.AGENT]: APPROVAL_OFFER.ONCE_OR_ALWAYS,
  [ALWAYS_ALLOW.SENDERS]: APPROVAL_OFFER.ONCE_OR_SENDERS,
} as const satisfies Record<AlwaysAllow, ApprovalOffer>;

function heldCallOf(ask: ApprovalView): HeldCall {
  return {
    status: ask.settled ?? HELD_WORDS.WAITING,
    waiting: ask.settled === undefined,
    about: heldAbout(ask.approval),
    actions:
      ask.settled === undefined ? (
        <ApprovalActions
          answering={ask.answering}
          error={ask.error}
          noteMaxLength={APPROVAL_BOUNDS.MAX_MESSAGE_CHARS}
          note={(doors) => <DenyNoteBox {...doors} />}
          command={
            ask.approval.commandPrefix === undefined
              ? undefined
              : allowedCommandWords(ask.approval.commandPrefix)
          }
          offer={OFFER_OF_ALWAYS[alwaysAllowOf(ask.approval)]}
          toolAlways={toolAlwaysWords(ask.approval)}
          onAnswer={ask.onAnswer}
        />
      ) : undefined,
  };
}

interface TranscriptAsks {
  readonly asks: readonly ApprovalView[];
}

const ApprovalsContext = createContext<TranscriptAsks | undefined>(undefined);

export function ApprovalsProvider({
  asks,
  children,
}: {
  asks: readonly ApprovalView[];
  children: ReactNode;
}): React.JSX.Element {
  const value = useMemo(() => ({ asks }), [asks]);

  return <ApprovalsContext value={value}>{children}</ApprovalsContext>;
}

export function useCallHeld(callId: string): HeldCall | undefined {
  const asks = useContext(ApprovalsContext)?.asks;

  const ask = asks?.find(
    (each) => each.approval.toolUseId === callId && each.approval.subagentId === undefined,
  );

  return ask === undefined ? undefined : heldCallOf(ask);
}

export function transcriptCallIds(
  messages: readonly { readonly parts: readonly unknown[] }[],
): ReadonlySet<string> {
  const ids = new Set<string>();

  for (const message of messages) {
    for (const part of message.parts) {
      if (!Predicate.isObjectOrArray(part) || !("toolCallId" in part)) continue;

      if (Predicate.isString(part.toolCallId)) ids.add(part.toolCallId);
    }
  }

  return ids;
}

export function looseApprovals(
  asks: readonly ApprovalView[],
  callIds: ReadonlySet<string>,
): readonly ApprovalView[] {
  return asks.filter(
    (ask) => ask.approval.subagentId !== undefined || !callIds.has(ask.approval.toolUseId),
  );
}

export function useTurnAsks(
  asks: readonly ApprovalView[],
  working: boolean,
): readonly ApprovalView[] {
  const [folded, setFolded] = useState<ReadonlySet<string>>(NO_FOLDED);

  const ended = working
    ? []
    : asks.filter((ask) => ask.settled !== undefined && !folded.has(ask.approval.id));

  if (ended.length > 0) setFolded(new Set([...folded, ...ended.map((ask) => ask.approval.id)]));

  return useMemo(
    () =>
      asks.filter((ask) => ask.settled === undefined || (working && !folded.has(ask.approval.id))),
    [asks, folded, working],
  );
}

export function heldCallPart({
  approval,
  settled,
}: ApprovalView): Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }> {
  const { tool, input } = drawnCall({
    tool: approval.toolName,
    input: approval.input,
    output: undefined,
  });

  return {
    kind: AGENT_PART.TOOL,
    tool,
    callId: approval.toolUseId,
    state:
      settled === undefined ? TOOL_PART_STATE.INPUT_AVAILABLE : TOOL_PART_STATE.OUTPUT_AVAILABLE,
    input,
    output: undefined,
    errorText: undefined,
  };
}
