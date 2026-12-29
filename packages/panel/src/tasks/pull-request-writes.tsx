import { REPOSITORY_UNREACHED_NOTE } from "@repo/features/agent-refusal-words";
import {
  AGENT_CALL_FAILURE,
  type AgentCallFailure,
  type AgentPullRequestViewedAnswerView,
  type AgentPullRequestWriteAnswerView,
} from "@repo/features/agent-view";
import { type AgentPullRequest, PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import { saidWords } from "@repo/features/integration-health";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  CLOSE_WORDS,
  PULL_REQUEST_STATE_ACTION_WORDS,
  PULL_REQUEST_STATE_LABEL,
  PULL_REQUEST_TITLE_WORDS,
  PULL_REQUEST_TONE,
  PULL_REQUEST_WRITE_WORDS,
  type PullRequestMarked,
  type PullRequestStateAction,
  pullRequestMarkState,
  pullRequestStateActions,
  queuedLabel,
} from "@repo/features/pull-request-model";
import {
  PULL_REQUEST_ACTION,
  PULL_REQUEST_WRITE_BOUNDS,
  PULL_REQUEST_WRITE_OUTCOME,
  type PullRequestAction,
  type PullRequestActionRequest,
  type PullRequestReactionRequest,
  type PullRequestRefusal,
} from "@repo/features/pull-request-write-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import { SETTINGS_VIEW } from "@repo/settings/settings-views";
import {
  CHIP_LOOK,
  Chip,
  ChipName,
  CONFIRM_LOSS,
  ConfirmDialog,
  type DialogQuestion,
  dropBelowStart,
  EDITABLE_BLOCK_KIND,
  EDITABLE_HEADING_LEAVE,
  EditableBlock,
  EditableHeading,
  ERROR_STATE_PLACEMENT,
  ErrorState,
  headingCaretAtEnd,
  STATUS_TONE,
  StaticChip,
  TEXT_ELEMENT,
  TEXT_VARIANT,
  Text,
  useConfirmDialog,
  useMenu,
} from "@repo/ui";
import type { ConfirmAct } from "@repo/ui/confirm-state";
import {
  GitPullRequestClosedIcon,
  GitPullRequestDraftIcon,
  GitPullRequestIcon,
} from "@repo/ui/icons";
import type { ReportedFailure } from "@repo/ui/reported-failure";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { isDemoRefusal } from "../act.js";
import { inviteFromDemo } from "../demo-invite.js";
import { DEMO_ACT_WORDS } from "../demo-run.js";
import { ActionMenu, type MenuAction } from "../desktop/action-menu.js";
import { confirmFailure, failureShown } from "../failure-report.js";
import { useGitHubConnection } from "../github-connect.js";
import { OPEN_SETTINGS_LABEL, useOpenSettings } from "../open-settings.js";
import { useToast, useWithdrawToast } from "../toast.js";
import { pullRequestChip } from "../toast-chip.js";
import { PullRequestMark } from "./pull-request-mark.js";
import { usePullRequestSource, writeScopeOf } from "./pull-request-source.js";
import { useOpenWorkspaceGitHub } from "./repository-remedy.js";

const ACTION_WORDS = {
  [PULL_REQUEST_ACTION.READY_FOR_REVIEW]:
    PULL_REQUEST_STATE_ACTION_WORDS[PULL_REQUEST_ACTION.READY_FOR_REVIEW],
  [PULL_REQUEST_ACTION.CONVERT_TO_DRAFT]:
    PULL_REQUEST_STATE_ACTION_WORDS[PULL_REQUEST_ACTION.CONVERT_TO_DRAFT],
  [PULL_REQUEST_ACTION.SUBMIT_REVIEW]: "Submit review",
  [PULL_REQUEST_ACTION.REPLY_TO_THREAD]: "Reply",
  [PULL_REQUEST_ACTION.RESOLVE_THREAD]: "Resolve conversation",
  [PULL_REQUEST_ACTION.UNRESOLVE_THREAD]: "Unresolve conversation",
  [PULL_REQUEST_ACTION.MARK_FILE_VIEWED]: "Mark as viewed",
  [PULL_REQUEST_ACTION.UNMARK_FILE_VIEWED]: "Mark as not viewed",
  [PULL_REQUEST_ACTION.MERGE]: "Merge",
  [PULL_REQUEST_ACTION.ENABLE_AUTO_MERGE]: "Enable auto-merge",
  [PULL_REQUEST_ACTION.DISABLE_AUTO_MERGE]: "Disable auto-merge",
  [PULL_REQUEST_ACTION.DEQUEUE]: "Remove from queue",
  [PULL_REQUEST_ACTION.COMMENT]: "Comment",
  [PULL_REQUEST_ACTION.ADD_REVIEW_COMMENT]: "Comment on lines",
  [PULL_REQUEST_ACTION.DISCARD_REVIEW]: "Discard review",
  [PULL_REQUEST_ACTION.EDIT_REVIEW_COMMENT]: "Edit pending comment",
  [PULL_REQUEST_ACTION.DELETE_REVIEW_COMMENT]: "Delete pending comment",
  [PULL_REQUEST_ACTION.CLOSE]: PULL_REQUEST_STATE_ACTION_WORDS[PULL_REQUEST_ACTION.CLOSE],
  [PULL_REQUEST_ACTION.REOPEN]: PULL_REQUEST_STATE_ACTION_WORDS[PULL_REQUEST_ACTION.REOPEN],
  [PULL_REQUEST_ACTION.EDIT_TITLE]: PULL_REQUEST_TITLE_WORDS.EDIT,
  [PULL_REQUEST_ACTION.EDIT_DESCRIPTION]: "Edit description",
  [PULL_REQUEST_ACTION.REQUEST_REVIEW]: "Request review",
  [PULL_REQUEST_ACTION.REMOVE_REVIEW_REQUEST]: "Remove review request",
  [PULL_REQUEST_ACTION.ADD_LABEL]: "Add label",
  [PULL_REQUEST_ACTION.REMOVE_LABEL]: "Remove label",
  [PULL_REQUEST_ACTION.ADD_REACTION]: "Add reaction",
  [PULL_REQUEST_ACTION.REMOVE_REACTION]: "Remove reaction",
  [PULL_REQUEST_ACTION.TICK_TASK]: "Tick task",
} as const satisfies Record<PullRequestAction, string>;

const WRITE_WORDS = {
  SIGN_IN: PULL_REQUEST_WRITE_WORDS.SIGN_IN,
  SIGN_IN_PRESS: "Sign in with GitHub",
  REFUSED: PULL_REQUEST_WRITE_WORDS.REFUSED,
  SOURCE: PULL_REQUEST_WRITE_WORDS.SOURCE,
  UNREACHED: `${REPOSITORY_UNREACHED_NOTE} Choose which repositories ${PRODUCT_NAME} can see.`,
} as const;

function failureWords(failure: AgentCallFailure): string {
  switch (failure) {
    case AGENT_CALL_FAILURE.NOT_FOUND:
      return PULL_REQUEST_WRITE_WORDS.NOT_FOUND;
    case AGENT_CALL_FAILURE.REPOSITORY_NOT_REACHABLE:
      return WRITE_WORDS.UNREACHED;
    default:
      return PULL_REQUEST_WRITE_WORDS.UNREACHED;
  }
}

export const WRITE_NOTE = {
  SIGN_IN: "sign-in",
  WORDS: "words",
} as const;

export type WriteNote =
  | { readonly kind: typeof WRITE_NOTE.SIGN_IN }
  | {
      readonly kind: typeof WRITE_NOTE.WORDS;
      readonly words: string;
      readonly said?: string | undefined;
      readonly reason?: PullRequestRefusal | undefined;
      readonly remedy?: WriteRemedy | undefined;
    };

export interface WritePlace {
  readonly taskId: string | null;
}

const WritePlaceContext = createContext<WritePlace | undefined>(undefined);

export const WritePlaceProvider = WritePlaceContext.Provider;

const WRITE_REMEDY = {
  GITHUB_ACCESS: "github-access",
} as const;

type WriteRemedy = (typeof WRITE_REMEDY)[keyof typeof WRITE_REMEDY];

export type WriteOutcome =
  | { readonly done: true }
  | { readonly done: false; readonly words: string; readonly note: WriteNote };

const NOT_SENT_WORDS = "Another change is on its way to GitHub.";

const NOT_SENT: WriteOutcome = {
  done: false,
  words: NOT_SENT_WORDS,
  note: { kind: WRITE_NOTE.WORDS, words: NOT_SENT_WORDS },
};

function noteWords(note: WriteNote): string {
  if (note.kind === WRITE_NOTE.SIGN_IN) return WRITE_WORDS.SIGN_IN;

  return note.said === undefined ? note.words : `${note.words}\n${note.said}`;
}

function outcomeOf(note: WriteNote | undefined): WriteOutcome {
  if (note === undefined) return { done: true };

  return { done: false, words: noteWords(note), note };
}

export type ReadAgain = () => PromiseLike<void> | void;

export interface PullRequestWrites {
  readonly pending: PullRequestAction | undefined;
  readonly note: WriteNote | undefined;
  readonly write: (request: PullRequestActionRequest, onDone?: () => void) => Promise<WriteOutcome>;
  readonly dismiss: () => void;
  readonly confirmAct: (request: PullRequestActionRequest) => ConfirmAct;
}

function refusalOf(outcome: WriteOutcome): ActionResult | undefined {
  return outcome.done
    ? undefined
    : { status: ACTION_RESULT_STATUS.REJECTED, reason: outcome.words };
}

export function noteOf(
  answer: AgentPullRequestWriteAnswerView | AgentPullRequestViewedAnswerView,
): WriteNote | undefined {
  if ("failure" in answer) {
    return answer.failure === AGENT_CALL_FAILURE.REPOSITORY_NOT_REACHABLE
      ? {
          kind: WRITE_NOTE.WORDS,
          words: failureWords(answer.failure),
          remedy: WRITE_REMEDY.GITHUB_ACCESS,
        }
      : { kind: WRITE_NOTE.WORDS, words: failureWords(answer.failure) };
  }

  switch (answer.outcome) {
    case PULL_REQUEST_WRITE_OUTCOME.DONE:
      return undefined;
    case PULL_REQUEST_WRITE_OUTCOME.SIGN_IN_REQUIRED:
      return { kind: WRITE_NOTE.SIGN_IN };
    case PULL_REQUEST_WRITE_OUTCOME.REFUSED:
      return {
        kind: WRITE_NOTE.WORDS,
        words: WRITE_WORDS.REFUSED,
        said: saidWords(WRITE_WORDS.SOURCE, answer.words),
        reason: "reason" in answer ? answer.reason : undefined,
      };
  }
}

const DEMO_REFUSED_NOTE: WriteNote = { kind: WRITE_NOTE.WORDS, words: DEMO_ACT_WORDS };

const NO_SOURCE_WRITE = (): Promise<AgentPullRequestWriteAnswerView> =>
  Promise.resolve({ failure: AGENT_CALL_FAILURE.UNANSWERED });

function useWriteMutation<Request extends PullRequestActionRequest>(
  onWritten: ReadAgain,
  run: { readonly mutationKey: readonly unknown[]; readonly scope?: { readonly id: string } },
) {
  const source = usePullRequestSource();

  const send: (request: PullRequestActionRequest) => Promise<AgentPullRequestWriteAnswerView> =
    source?.write ?? NO_SOURCE_WRITE;

  return useMutation({
    ...run,
    mutationFn: async (request: Request) => {
      let refusedInDemo = false;

      const answer = await send(request).catch(
        (cause: unknown): AgentPullRequestWriteAnswerView => {
          refusedInDemo = isDemoRefusal(cause);

          return { failure: AGENT_CALL_FAILURE.UNANSWERED };
        },
      );

      if (refusedInDemo) {
        inviteFromDemo();

        return { answer, note: DEMO_REFUSED_NOTE };
      }

      if (!("failure" in answer)) await Promise.resolve(onWritten()).catch(() => undefined);

      return { answer, note: noteOf(answer) };
    },
  });
}

export interface PullRequestReacting {
  readonly note: WriteNote | undefined;
  readonly dismiss: () => void;
  readonly react: (request: PullRequestReactionRequest) => void;
}

const REACTING = { mutationKey: [ACT_KIND.PULL_REQUESTS_ACTION, "reaction"] } as const;

export function usePullRequestReacting(onWritten: ReadAgain): PullRequestReacting {
  const { data, mutate, reset } = useWriteMutation<PullRequestReactionRequest>(onWritten, REACTING);

  return { note: data?.note, dismiss: reset, react: mutate };
}

export function usePullRequestWrites(onWritten: ReadAgain): PullRequestWrites {
  const source = usePullRequestSource();
  const queryClient = useQueryClient();
  const scope = source === undefined ? undefined : writeScopeOf(source.pullRequest);

  const mutationKey = useMemo(() => [ACT_KIND.PULL_REQUESTS_ACTION, scope] as const, [scope]);

  const change = useWriteMutation<PullRequestActionRequest>(onWritten, {
    mutationKey,
    ...(scope === undefined ? undefined : { scope: { id: scope } }),
  });

  const { mutateAsync, reset } = change;
  const out = useRef(false);
  const [unsent, setUnsent] = useState<PullRequestAction | undefined>(undefined);

  const write = useCallback(
    async (request: PullRequestActionRequest, onDone?: () => void) => {
      if (out.current || queryClient.isMutating({ mutationKey }) > 0) return NOT_SENT;
      out.current = true;

      const { answer, note } = await mutateAsync(request).finally(() => {
        out.current = false;
      });

      if (!("failure" in answer) && answer.outcome === PULL_REQUEST_WRITE_OUTCOME.DONE) {
        onDone?.();
      }

      return outcomeOf(note);
    },
    [mutateAsync, queryClient, mutationKey],
  );

  const pending = change.isPending ? change.variables.action : undefined;
  const note = change.data?.note;

  const confirmAct = (request: PullRequestActionRequest): ConfirmAct => {
    const asked = change.variables?.action === request.action;

    return {
      run: () => {
        setUnsent(undefined);

        return write(request).then((outcome) => {
          if (outcome === NOT_SENT) setUnsent(request.action);
        });
      },
      busy: change.isPending && asked,
      refused:
        unsent === request.action
          ? refusalOf(NOT_SENT)
          : !change.isPending && asked && change.data !== undefined
            ? refusalOf(outcomeOf(change.data.note))
            : undefined,
      reset: () => {
        setUnsent(undefined);
        reset();
      },
    };
  };

  return { pending, note, write, dismiss: reset, confirmAct };
}

const ACTION_GLYPHS = {
  [PULL_REQUEST_ACTION.READY_FOR_REVIEW]: <GitPullRequestIcon aria-hidden="true" />,
  [PULL_REQUEST_ACTION.CONVERT_TO_DRAFT]: <GitPullRequestDraftIcon aria-hidden="true" />,
  [PULL_REQUEST_ACTION.CLOSE]: <GitPullRequestClosedIcon aria-hidden="true" />,
  [PULL_REQUEST_ACTION.REOPEN]: <GitPullRequestIcon aria-hidden="true" />,
} as const satisfies Record<PullRequestStateAction, React.JSX.Element>;

const CLOSE_QUEUED_QUESTION: DialogQuestion = {
  title: CLOSE_WORDS.QUESTION,
  body: CLOSE_WORDS.QUEUED,
  verb: ACTION_WORDS[PULL_REQUEST_ACTION.CLOSE],
  running: CLOSE_WORDS.RUNNING,
  loss: CONFIRM_LOSS.AFFECTS_OTHERS,
};

const CLOSE_UNKNOWN_QUESTION: DialogQuestion = {
  ...CLOSE_QUEUED_QUESTION,
  body: CLOSE_WORDS.UNKNOWN,
};

export function PullRequestStateMenu({
  pullRequest,
  queued,
  shown = true,
  writes,
}: {
  pullRequest: Pick<AgentPullRequest, "number" | "state" | "checks">;
  queued?: { readonly position?: number | undefined } | null | undefined;
  shown?: boolean;
  writes: PullRequestWrites;
}): React.JSX.Element {
  const inQueue =
    queued !== null && queued !== undefined && pullRequest.state === PULL_REQUEST_STATE.OPEN;

  const actions = pullRequestStateActions(pullRequest.state, inQueue);
  const menu = useMenu(actions.length > 0);
  const toast = useToast();
  const withdrawToast = useWithdrawToast();
  const toastSubject = useId();
  const newestWrites = useRef(writes);
  newestWrites.current = writes;
  const [asked, setAsked] = useState(false);
  const unread = queued === undefined && pullRequest.state === PULL_REQUEST_STATE.OPEN;
  const mayBeQueued = inQueue || unread;

  const confirm = useConfirmDialog(
    writes.confirmAct({ action: PULL_REQUEST_ACTION.CLOSE }),
    confirmFailure(FAILURE_SURFACE.PULL_REQUEST_DEQUEUE),
    { subject: asked && mayBeQueued, surfaceOpen: shown },
  );

  if ((!shown || !mayBeQueued) && asked && !confirm.busy) setAsked(false);

  const marked: PullRequestMarked = inQueue ? { ...pullRequest, queued: true } : pullRequest;

  const words = inQueue
    ? queuedLabel(queued.position)
    : PULL_REQUEST_STATE_LABEL[pullRequest.state];

  const shownWords = writes.pending === undefined ? words : `${ACTION_WORDS[writes.pending]}…`;
  const label = `Pull request ${shownWords}`;
  const tone = PULL_REQUEST_TONE[pullRequestMarkState(marked)];

  const mark = <PullRequestMark pullRequest={marked} />;

  if (actions.length === 0) {
    return (
      <StaticChip tone={tone}>
        {mark}
        <ChipName>{words}</ChipName>
      </StaticChip>
    );
  }

  const select = (action: PullRequestStateAction) => {
    if (action === PULL_REQUEST_ACTION.REOPEN) withdrawToast(toastSubject);

    if (action === PULL_REQUEST_ACTION.CLOSE && mayBeQueued) {
      setAsked(true);
      confirm.ask();

      return;
    }

    void writes.write(
      { action },
      action === PULL_REQUEST_ACTION.CLOSE
        ? () =>
            toast({
              words: CLOSE_WORDS.CLOSED_NAMED,
              tone: STATUS_TONE.COMPLETE,
              chip: pullRequestChip(pullRequest.number),
              subject: toastSubject,
              action: {
                label: CLOSE_WORDS.REOPEN,
                onPress: () =>
                  void newestWrites.current.write({ action: PULL_REQUEST_ACTION.REOPEN }),
              },
            })
        : undefined,
    );
  };

  const changes: MenuAction[] = actions.map((action) => ({
    label: ACTION_WORDS[action],
    icon: ACTION_GLYPHS[action],
    danger: action === PULL_REQUEST_ACTION.CLOSE,
    disabled: writes.pending !== undefined,
    onSelect: () => select(action),
  }));

  return (
    <>
      <Chip
        look={CHIP_LOOK.OUTLINE}
        tone={tone}
        chevron
        aria-label={label}
        aria-busy={writes.pending !== undefined}
        disabled={writes.pending !== undefined}
        {...menu.trigger(dropBelowStart)}
      >
        {mark}
        <ChipName>{shownWords}</ChipName>
      </Chip>
      {menu.drawn === undefined ? null : (
        <ActionMenu label={label} menu={menu.drawn} groups={[changes]} onClose={menu.close} />
      )}
      <ConfirmDialog
        open
        confirm={confirm}
        question={inQueue ? CLOSE_QUEUED_QUESTION : CLOSE_UNKNOWN_QUESTION}
      />
    </>
  );
}

function useOpenRepositoryAccess(): () => void {
  const openSettings = useOpenSettings();
  const openWorkspaceGitHub = useOpenWorkspaceGitHub();
  const place = useContext(WritePlaceContext);

  return () =>
    place?.taskId === null || place?.taskId === undefined
      ? openSettings({
          page: SETTINGS_VIEW.CONNECTED_ACCOUNTS,
          sub: INTEGRATION_PROVIDER.GITHUB,
        })
      : openWorkspaceGitHub(place.taskId);
}

const UNREACHABLE_WORDS = `${PRODUCT_NAME} cannot reach this pull request's repository on GitHub.`;

export function PullRequestUnreachable({
  failure,
  onRetry,
}: {
  failure: ReportedFailure;
  onRetry: () => void;
}): React.JSX.Element {
  const openAccess = useOpenRepositoryAccess();

  return (
    <ErrorState
      exit={{ label: OPEN_SETTINGS_LABEL, onClick: openAccess }}
      onRetry={onRetry}
      failure={failure}
      placement={ERROR_STATE_PLACEMENT.CENTERED}
    >
      {UNREACHABLE_WORDS}
    </ErrorState>
  );
}

export function PullRequestWriteNote({
  writes,
  className = "pull-request-write-note flex-none border-b border-border py-tight-gap pr-column-inset pl-content-inset",
}: {
  writes: Pick<PullRequestWrites, "note" | "dismiss">;
  className?: string;
}): React.JSX.Element | null {
  const { connect } = useGitHubConnection();
  const openAccess = useOpenRepositoryAccess();
  const { note, dismiss } = writes;

  if (note === undefined) return null;

  const failure = failureShown({
    surface: FAILURE_SURFACE.PULL_REQUEST_WRITE,
    cause: note,
    refused: true,
  });

  return (
    <div className={className}>
      {note.kind === WRITE_NOTE.SIGN_IN ? (
        <ErrorState
          remedy={{ label: WRITE_WORDS.SIGN_IN_PRESS, onClick: () => void connect() }}
          onDismiss={dismiss}
          failure={failure}
        >
          {WRITE_WORDS.SIGN_IN}
        </ErrorState>
      ) : note.remedy === WRITE_REMEDY.GITHUB_ACCESS ? (
        <ErrorState
          remedy={{ label: OPEN_SETTINGS_LABEL, onClick: openAccess }}
          onDismiss={dismiss}
          failure={failure}
        >
          {note.words}
        </ErrorState>
      ) : (
        <ErrorState onDismiss={dismiss} failure={failure}>
          {noteWords(note)}
        </ErrorState>
      )}
    </div>
  );
}

const TITLE_WORDS = {
  BLOCK: "Title",
  FIELD: "Pull request title",
  SEND_AGAIN: "Send again",
} as const;

const TITLE_EDIT = {
  VIEWING: "viewing",
  SENDING: "sending",
  HELD: "held",
} as const;

type TitleEdit =
  | { readonly kind: typeof TITLE_EDIT.VIEWING }
  | { readonly kind: typeof TITLE_EDIT.SENDING | typeof TITLE_EDIT.HELD; readonly title: string };

const TITLE_VIEWING: TitleEdit = { kind: TITLE_EDIT.VIEWING };

export function PullRequestTitleLine({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <Text as={TEXT_ELEMENT.H2} variant={TEXT_VARIANT.DIALOG} className="pull-request-title">
      <ReplayPrivate>{children}</ReplayPrivate>
    </Text>
  );
}

export function PullRequestTitle({
  title,
  number,
  writes,
}: {
  title: string;
  number: string;
  writes: PullRequestWrites;
}): React.JSX.Element {
  const block = useRef<HTMLDivElement | null>(null);
  const text = useRef<HTMLElement | null>(null);
  const standing = useRef(title);
  standing.current = title;
  const newestWrites = useRef(writes);
  newestWrites.current = writes;
  const toast = useToast();
  const withdrawToast = useWithdrawToast();
  const toastSubject = useId();
  const edit = useRef<TitleEdit>(TITLE_VIEWING);
  const [drawn, setDrawn] = useState<TitleEdit>(TITLE_VIEWING);

  const move = (next: TitleEdit) => {
    edit.current = next;
    setDrawn(next);
  };

  useLayoutEffect(() => {
    const element = text.current;

    if (element === null || element === document.activeElement) return;
    element.textContent = drawn.kind === TITLE_EDIT.VIEWING ? title : drawn.title;
  }, [title, drawn]);
  useEffect(() => () => withdrawToast(toastSubject), [withdrawToast, toastSubject]);

  const send = (typed: string) => {
    const sent: TitleEdit = { kind: TITLE_EDIT.SENDING, title: typed };
    move(sent);
    void newestWrites.current
      .write({ action: PULL_REQUEST_ACTION.EDIT_TITLE, title: typed })
      .then((outcome) => {
        if (edit.current !== sent) return;

        if (outcome !== NOT_SENT) {
          move(TITLE_VIEWING);

          return;
        }

        move({ kind: TITLE_EDIT.HELD, title: typed });
        toast({
          words: NOT_SENT_WORDS,
          tone: STATUS_TONE.ATTENTION,
          subject: toastSubject,
          persists: true,
          action: {
            label: TITLE_WORDS.SEND_AGAIN,
            onPress: () => send(typed),
          },
          onDismiss: () => move(TITLE_VIEWING),
        });
      });
  };

  const keep = (element: HTMLElement) => {
    withdrawToast(toastSubject);
    const typed = element.textContent.trim();

    if (typed === "" || typed === standing.current) {
      element.textContent = standing.current;
      move(TITLE_VIEWING);

      return;
    }

    send(typed);
  };

  return (
    <EditableBlock
      ref={block}
      label={TITLE_WORDS.BLOCK}
      kind={EDITABLE_BLOCK_KIND.TITLE}
      entry
      onOpen={() => {
        if (text.current !== null) headingCaretAtEnd(text.current);
      }}
      onPress={({ target }) => {
        if (text.current !== null && !text.current.contains(target)) {
          headingCaretAtEnd(text.current);
        }
      }}
    >
      <PullRequestTitleLine>
        <EditableHeading
          ref={text}
          label={TITLE_WORDS.FIELD}
          maxLength={PULL_REQUEST_WRITE_BOUNDS.MAX_TITLE_CHARS}
          onBlur={(event) => keep(event.currentTarget)}
          onLeave={(way, heading) => {
            if (way === EDITABLE_HEADING_LEAVE.BACK) heading.textContent = standing.current;
            block.current?.focus();
          }}
        />
        <span className="pull-request-title-end">
          {" "}
          <span className="pull-request-number">{number}</span>
        </span>
      </PullRequestTitleLine>
    </EditableBlock>
  );
}
