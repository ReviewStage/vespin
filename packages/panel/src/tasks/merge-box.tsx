import {
  type AgentOverviewPullRequest,
  CHECK_SUMMARY,
  MERGE_STATE,
  PULL_REQUEST_STATE,
  type PullRequestMerging,
  REVIEW_DECISION,
} from "@repo/features/agent-wire";
import {
  bypassSentence,
  isLivePullRequest,
  isMergeWrite,
  MERGE_ACTION,
  MERGE_BUSY_WORDS,
  MERGE_METHOD_WORDS,
  MERGE_PRESS_WORDS,
  MERGE_WORDS,
  type MergeAction,
  type MergeWrite,
  mergeActionFor,
  mergeSentence,
  QUEUE_WARNING,
} from "@repo/features/pull-request-model";
import {
  MERGE_METHOD,
  type MergeMethod,
  PULL_REQUEST_ACTION,
} from "@repo/features/pull-request-write-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  VIEW_CHOICE_KEY,
  VIEW_CHOICE_LIST_BOUNDS,
  type ViewChoiceValue,
} from "@repo/features/view-choice-wire";
import {
  BUTTON_VARIANT,
  Button,
  type ButtonVariant,
  ChipName,
  CONFIRM_LOSS,
  ConfirmDialog,
  type DialogQuestion,
  SPINNER_SIZE,
  SPLIT_BUTTON_WIDTH,
  SpinnerRing,
  SplitButton,
  type SplitButtonWidth,
  STATUS_TONE,
  StaticChip,
  type StatusTone,
  Tooltip,
  useConfirmDialog,
  useMenu,
  VISUALLY_HIDDEN_UNDER,
  VisuallyHidden,
} from "@repo/ui";
import { Schema } from "effect";
import { CircleXIcon, GitMergeIcon, TriangleAlertIcon, UserRoundIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { ActionMenu, type MenuAction } from "../desktop/action-menu.js";
import { confirmFailure } from "../failure-report.js";
import { selectFixtureStaged, useAppStateSlice } from "../use-app-state.js";
import { keptKey, useKeptLeaving } from "../use-kept.js";
import { useAccountChoice } from "../view-choices.js";
import type { PullRequestWrites } from "./pull-request-writes.js";

const storedMethods = Schema.fromJsonString(
  Schema.Record(Schema.String, Schema.Literals(Object.values(MERGE_METHOD))),
);

const KEPT_METHODS = keptKey("app.pullRequestMergeMethods", storedMethods);

type ChosenMethods = ViewChoiceValue<typeof VIEW_CHOICE_KEY.MERGE_METHODS>;

const NONE_CHOSEN: ChosenMethods = [];

function movedMethods(kept: Readonly<Record<string, MergeMethod>>): ChosenMethods {
  return Object.entries(kept)
    .map(([repository, method]) => ({ repository, method }))
    .slice(0, VIEW_CHOICE_LIST_BOUNDS.MERGE_REPOSITORIES);
}

function useMergeMethod(
  repository: string | null,
  allowed: readonly MergeMethod[],
): readonly [MergeMethod | undefined, (method: MergeMethod) => void] {
  const [left, forgetLeft] = useKeptLeaving(KEPT_METHODS);

  const { value: methods, change } = useAccountChoice(
    VIEW_CHOICE_KEY.MERGE_METHODS,
    null,
    NONE_CHOSEN,
    useAppStateSlice(selectFixtureStaged) === true,
    [left === undefined ? undefined : movedMethods(left), forgetLeft],
  );

  const chosen = methods.find((each) => each.repository === repository)?.method;
  const method = chosen !== undefined && allowed.includes(chosen) ? chosen : allowed[0];

  const choose = (next: MergeMethod) => {
    if (repository === null) return;

    change((held) =>
      [
        { repository, method: next },
        ...held.filter((each) => each.repository !== repository),
      ].slice(0, VIEW_CHOICE_LIST_BOUNDS.MERGE_REPOSITORIES),
    );
  };

  return [method, choose];
}

interface ChipFace {
  readonly label: string;
  readonly tone: StatusTone;
  readonly icon: ReactNode;
}

const CHIP_GLYPHS = {
  CHECKING: <SpinnerRing size={SPINNER_SIZE.INLINE} />,
  HELD: <CircleXIcon aria-hidden="true" />,
  BEHIND: <TriangleAlertIcon aria-hidden="true" />,
  REVIEW: <UserRoundIcon aria-hidden="true" />,
  READY: <GitMergeIcon aria-hidden="true" />,
} as const;

function chip(label: string, tone: StatusTone, icon: ReactNode): ChipFace {
  return { label, tone, icon };
}

function blockedChip(merging: PullRequestMerging | undefined): ChipFace | undefined {
  if (merging?.review === REVIEW_DECISION.CHANGES_REQUESTED) {
    return chip("Changes requested", STATUS_TONE.DANGER, CHIP_GLYPHS.HELD);
  }

  if (merging?.review === REVIEW_DECISION.REVIEW_REQUIRED) {
    return chip("Review required", STATUS_TONE.ATTENTION, CHIP_GLYPHS.REVIEW);
  }

  if (merging?.checks === CHECK_SUMMARY.FAILING || merging?.checks === CHECK_SUMMARY.PENDING) {
    return undefined;
  }

  return chip("Blocked", STATUS_TONE.DANGER, CHIP_GLYPHS.HELD);
}

function chipOf(
  pullRequest: AgentOverviewPullRequest,
  action: MergeAction | undefined,
): ChipFace | undefined {
  const { merge, merging } = pullRequest;

  if ((merging?.queued ?? null) !== null || action === MERGE_ACTION.BYPASS) return undefined;

  if (pullRequest.state === PULL_REQUEST_STATE.DRAFT || merge === MERGE_STATE.DRAFT) {
    return undefined;
  }

  switch (merge) {
    case MERGE_STATE.UNKNOWN:
      return chip("Checking", STATUS_TONE.WORKING, CHIP_GLYPHS.CHECKING);
    case MERGE_STATE.CONFLICTS:
      return chip("Conflicts", STATUS_TONE.DANGER, CHIP_GLYPHS.HELD);
    case MERGE_STATE.BEHIND:
      return chip("Behind", STATUS_TONE.ATTENTION, CHIP_GLYPHS.BEHIND);
    case MERGE_STATE.BLOCKED:
      return blockedChip(merging);
    default:
      return action === undefined
        ? chip("Ready", STATUS_TONE.COMPLETE, CHIP_GLYPHS.READY)
        : undefined;
  }
}

function MergeChip({ face, sentence }: { face: ChipFace; sentence: string }): React.JSX.Element {
  return (
    <Tooltip label={sentence}>
      <span className="merge-chip inline-flex min-w-0">
        <StaticChip tone={face.tone} hideWordsUnder={VISUALLY_HIDDEN_UNDER.SNUG}>
          {face.icon}
          <ChipName>{face.label}</ChipName>
        </StaticChip>
        <VisuallyHidden>{`: ${sentence}`}</VisuallyHidden>
      </span>
    </Tooltip>
  );
}

function methodItems(
  methods: readonly MergeMethod[],
  method: MergeMethod | undefined,
  busy: boolean,
  choose: (method: MergeMethod) => void,
): readonly MenuAction[] {
  return methods.map((each) => ({
    label: MERGE_METHOD_WORDS[each],
    checked: each === method,
    disabled: busy,
    onSelect: () => choose(each),
  }));
}

function busyProps(busyLabel: string | undefined) {
  return busyLabel === undefined ? {} : { busy: true, busyLabel };
}

function MethodPress({
  variant,
  words,
  sentence,
  methods,
  method,
  busy,
  busyLabel,
  onChoose,
  onPress,
  width,
}: {
  variant: ButtonVariant;
  words: string;
  sentence?: string | undefined;
  methods: readonly MergeMethod[];
  method: MergeMethod | undefined;
  busy: boolean;
  busyLabel: string | undefined;
  onChoose: (method: MergeMethod) => void;
  onPress: () => void;
  width: SplitButtonWidth;
}): React.JSX.Element {
  const menu = useMenu(methods.length > 1);
  const icon = variant === BUTTON_VARIANT.PRIMARY ? <GitMergeIcon aria-hidden="true" /> : undefined;

  if (methods.length < 2) {
    const press = (
      <Button
        variant={variant}
        icon={icon}
        disabled={busy && busyLabel === undefined}
        onClick={onPress}
        {...busyProps(busyLabel)}
      >
        {words}
      </Button>
    );

    return sentence === undefined ? press : <Tooltip label={sentence}>{press}</Tooltip>;
  }

  return (
    <>
      <SplitButton
        variant={variant}
        icon={icon}
        disabled={busy && busyLabel === undefined}
        width={width}
        hintLabel={sentence}
        onClick={onPress}
        {...busyProps(busyLabel)}
        menu={{ label: MERGE_WORDS.CHOOSE_METHOD, ...menu.trigger() }}
      >
        {words}
      </SplitButton>
      {menu.drawn === undefined ? null : (
        <ActionMenu
          replayUnmasked
          label={MERGE_WORDS.CHOOSE_METHOD}
          heading={sentence}
          menu={menu.drawn}
          groups={[methodItems(methods, method, busy, onChoose)]}
          onClose={menu.close}
        />
      )}
    </>
  );
}

function bypassQuestion(
  pullRequest: AgentOverviewPullRequest,
  method: MergeMethod,
): DialogQuestion {
  return {
    title: MERGE_WORDS.BYPASS_QUESTION,
    body: bypassSentence(pullRequest, method),
    verb: MERGE_WORDS.BYPASS,
    running: MERGE_BUSY_WORDS[PULL_REQUEST_ACTION.MERGE],
    loss: CONFIRM_LOSS.IRREVERSIBLE,
    replayUnmasked: true,
    bodyReplayMasked: true,
  };
}

interface BypassAsked {
  readonly head: string;
  readonly base: string;
}

function BypassPress({
  pullRequest,
  methods,
  method,
  busy,
  busyLabel,
  shown,
  writes,
  width,
  onChoose,
}: {
  pullRequest: AgentOverviewPullRequest;
  methods: readonly MergeMethod[];
  method: MergeMethod;
  busy: boolean;
  busyLabel: string | undefined;
  shown: boolean;
  writes: PullRequestWrites;
  width: SplitButtonWidth;
  onChoose: (method: MergeMethod) => void;
}): React.JSX.Element {
  const headSha = pullRequest.merging?.headSha ?? "";
  const { base } = pullRequest;
  const [asked, setAsked] = useState<BypassAsked | undefined>(undefined);
  const standing = asked !== undefined && asked.head === headSha && asked.base === base;

  const confirm = useConfirmDialog(
    { subject: standing, surfaceOpen: shown },
    writes.confirmAct({
      action: PULL_REQUEST_ACTION.MERGE,
      method,
      headSha: asked?.head ?? headSha,
      bypass: true,
    }),
    confirmFailure(FAILURE_SURFACE.PULL_REQUEST_WRITE),
  );

  if ((!shown || !standing) && asked !== undefined && !confirm.busy) setAsked(undefined);

  return (
    <>
      <MethodPress
        variant={BUTTON_VARIANT.OUTLINE}
        words={MERGE_WORDS.BYPASS}
        sentence={mergeSentence(pullRequest, MERGE_ACTION.BYPASS)}
        methods={methods}
        method={method}
        busy={busy}
        busyLabel={busyLabel}
        onChoose={onChoose}
        width={width}
        onPress={() => {
          setAsked({ head: headSha, base });
          confirm.ask();
        }}
      />
      <ConfirmDialog open confirm={confirm} question={bypassQuestion(pullRequest, method)} />
    </>
  );
}

const DEQUEUE_QUESTION: DialogQuestion = {
  title: MERGE_WORDS.DEQUEUE_QUESTION,
  body: QUEUE_WARNING,
  verb: MERGE_WORDS.DEQUEUE,
  running: MERGE_BUSY_WORDS[PULL_REQUEST_ACTION.DEQUEUE],
  loss: CONFIRM_LOSS.AFFECTS_OTHERS,
  replayUnmasked: true,
};

export function MergeStatus({
  pullRequest,
}: {
  pullRequest: AgentOverviewPullRequest;
}): React.JSX.Element | null {
  if (!isLivePullRequest(pullRequest)) return null;
  const action = mergeActionFor(pullRequest);
  const face = chipOf(pullRequest, action);

  if (face === undefined) return null;

  return <MergeChip face={face} sentence={mergeSentence(pullRequest, action)} />;
}

export function MergeControl({
  pullRequest,
  repository,
  shown,
  writes,
  width = SPLIT_BUTTON_WIDTH.HUG,
}: {
  pullRequest: AgentOverviewPullRequest;
  repository: string | null;
  shown: boolean;
  writes: PullRequestWrites;
  width?: SplitButtonWidth | undefined;
}): React.JSX.Element | null {
  const { merging } = pullRequest;
  const methods = merging?.methods ?? [];
  const [method, choose] = useMergeMethod(repository, methods);
  const [asked, setAsked] = useState(false);
  const inQueue = (merging?.queued ?? null) !== null;

  const confirm = useConfirmDialog(
    { subject: asked && inQueue, surfaceOpen: shown },
    writes.confirmAct({ action: PULL_REQUEST_ACTION.DEQUEUE }),
    confirmFailure(FAILURE_SURFACE.PULL_REQUEST_DEQUEUE),
  );

  if ((!shown || !inQueue) && asked && !confirm.busy) setAsked(false);

  if (!isLivePullRequest(pullRequest)) return null;
  const action = mergeActionFor(pullRequest);
  const pending = isMergeWrite(writes.pending) ? writes.pending : undefined;
  const busy = writes.pending !== undefined;
  const headSha = merging?.headSha ?? "";

  const askDequeue = () => {
    setAsked(true);
    confirm.ask();
  };

  const busyAs = (write: MergeWrite) => (pending === write ? MERGE_BUSY_WORDS[write] : undefined);

  const plain = (variant: ButtonVariant, words: string, write: MergeWrite, onPress: () => void) => (
    <Button
      variant={variant}
      disabled={busy && busyAs(write) === undefined}
      onClick={onPress}
      {...busyProps(busyAs(write))}
    >
      {words}
    </Button>
  );

  const press = (): React.JSX.Element | null => {
    switch (action) {
      case MERGE_ACTION.MERGE:
        if (method === undefined) return null;

        return (
          <MethodPress
            variant={BUTTON_VARIANT.PRIMARY}
            words={MERGE_PRESS_WORDS[method]}
            methods={methods}
            method={method}
            busy={busy}
            busyLabel={busyAs(PULL_REQUEST_ACTION.MERGE)}
            onChoose={choose}
            width={width}
            onPress={() =>
              void writes.write({ action: PULL_REQUEST_ACTION.MERGE, method, headSha })
            }
          />
        );
      case MERGE_ACTION.ENABLE_AUTO_MERGE:
        if (method === undefined) return null;

        return (
          <MethodPress
            variant={BUTTON_VARIANT.OUTLINE}
            words={MERGE_WORDS.ENABLE_AUTO_MERGE}
            methods={methods}
            method={method}
            busy={busy}
            busyLabel={busyAs(PULL_REQUEST_ACTION.ENABLE_AUTO_MERGE)}
            onChoose={choose}
            width={width}
            onPress={() =>
              void writes.write({ action: PULL_REQUEST_ACTION.ENABLE_AUTO_MERGE, method, headSha })
            }
          />
        );
      case MERGE_ACTION.MERGE_WHEN_READY:
        return plain(
          BUTTON_VARIANT.PRIMARY,
          MERGE_WORDS.MERGE_WHEN_READY,
          PULL_REQUEST_ACTION.ENABLE_AUTO_MERGE,
          () => void writes.write({ action: PULL_REQUEST_ACTION.ENABLE_AUTO_MERGE, headSha }),
        );
      case MERGE_ACTION.DISABLE_AUTO_MERGE:
        return plain(
          BUTTON_VARIANT.OUTLINE,
          MERGE_WORDS.DISABLE_AUTO_MERGE,
          PULL_REQUEST_ACTION.DISABLE_AUTO_MERGE,
          () => void writes.write({ action: PULL_REQUEST_ACTION.DISABLE_AUTO_MERGE }),
        );
      case MERGE_ACTION.DEQUEUE:
        return plain(BUTTON_VARIANT.OUTLINE, MERGE_WORDS.DEQUEUE, PULL_REQUEST_ACTION.DEQUEUE, () =>
          askDequeue(),
        );
      case MERGE_ACTION.BYPASS:
        if (method === undefined) return null;

        return (
          <BypassPress
            pullRequest={pullRequest}
            methods={methods}
            method={method}
            busy={busy}
            busyLabel={busyAs(PULL_REQUEST_ACTION.MERGE)}
            shown={shown}
            writes={writes}
            width={width}
            onChoose={choose}
          />
        );
      default:
        return null;
    }
  };

  const drawn = press();

  if (drawn === null && !asked) return null;

  return (
    <span
      className={
        width === SPLIT_BUTTON_WIDTH.FULL
          ? "merge-control flex min-h-control w-full min-w-0 items-center justify-end gap-control-gap"
          : "merge-control flex min-h-control min-w-0 items-center gap-control-gap"
      }
    >
      {drawn}
      <ConfirmDialog open confirm={confirm} question={DEQUEUE_QUESTION} />
    </span>
  );
}
