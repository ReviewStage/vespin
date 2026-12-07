import {
  type AnsweredAsk,
  type AnsweredPick,
  answerWords,
  fieldValueWords,
  INBOX_REPLY,
  type InboxReplyKind,
  NONE_OF_THESE,
} from "@repo/features/inbox-wire";
import {
  CHAT_STAMP_MARK,
  type ChatStampMark,
  RESOLVE_SHOWN,
  WITHDRAW_SHOWN,
} from "@repo/features/manager-chat-ask";
import type { ReactNode } from "react";
import { CheckIcon, GLYPH, Undo2Icon } from "../../icons/icons.js";
import { STATUS_TONE, type StatusTone } from "../../status-tone.js";
import { Badge } from "../badge/badge.js";
import type { WordsDrawer } from "../choice-list/choice-list.js";

const RECOMMENDED = "Recommended";

const PICK_REPLIES: ReadonlySet<InboxReplyKind> = new Set([INBOX_REPLY.CHOSE]);

function plainWords(written: string): ReactNode {
  return written;
}

function toneLook(back: boolean): { tone: StatusTone; icon: ReactNode } {
  return back
    ? { tone: STATUS_TONE.NEUTRAL, icon: <Undo2Icon aria-hidden="true" /> }
    : { tone: STATUS_TONE.COMPLETE, icon: <CheckIcon aria-hidden="true" /> };
}

function PickChip({
  pick,
  back,
  words,
}: {
  pick: AnsweredPick;
  back: boolean;
  words: WordsDrawer;
}): React.JSX.Element {
  const { tone, icon } = toneLook(back);

  return (
    <span
      className="ui-answer-pick inline-flex min-w-0 max-w-full items-center gap-icon-gap-compact"
      data-answer-pick=""
    >
      <Badge tone={tone} icon={icon}>
        {words(pick.label)}
      </Badge>
      {pick.recommended ? (
        <span className="ui-answer-recommended text-caption text-muted-foreground">
          {RECOMMENDED}
        </span>
      ) : null}
    </span>
  );
}

function Picks({
  answered,
  back,
  words,
}: {
  answered: AnsweredAsk;
  back: boolean;
  words: WordsDrawer;
}): ReactNode {
  if (answered.picks.length === 0) {
    return (
      <Badge tone={STATUS_TONE.NEUTRAL} icon={<CheckIcon aria-hidden="true" />}>
        {NONE_OF_THESE}
      </Badge>
    );
  }

  return answered.picks.map((pick) => (
    <PickChip key={pick.label} pick={pick} back={back} words={words} />
  ));
}

function Stamp({ answered, back }: { answered: AnsweredAsk; back: boolean }): React.JSX.Element {
  const { tone, icon } = toneLook(back);

  return (
    <span className="ui-answer-stamp inline-flex max-w-full self-start" data-answer-stamp="">
      <Badge tone={tone} icon={icon}>
        {answerWords(answered)}
      </Badge>
    </span>
  );
}

function TickedSteps({
  answered,
  words,
}: {
  answered: AnsweredAsk;
  words: WordsDrawer;
}): React.JSX.Element | null {
  const ticked = answered.steps.filter((step) => step.ticked);

  if (ticked.length === 0) return null;

  return (
    <ul className="ui-answer-steps m-0 flex min-w-0 list-none flex-col gap-tight-gap p-0">
      {ticked.map((step) => (
        <li
          key={step.words}
          className="ui-answer-step flex min-w-0 items-baseline gap-icon-gap-compact"
          data-answer-step=""
        >
          <span className="inline-flex size-ui-12 flex-none [&>svg]:size-ui-12" aria-hidden="true">
            <CheckIcon aria-hidden="true" />
          </span>
          <span className="min-w-0 wrap-anywhere">{words(step.words)}</span>
        </li>
      ))}
    </ul>
  );
}

function ValueRows({ answered }: { answered: AnsweredAsk }): React.JSX.Element | null {
  if (answered.values.length === 0) return null;

  return (
    <dl className="ui-answer-values m-0 grid min-w-0 grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-control-gap gap-y-tight-gap">
      {answered.values.map(({ label, value }) => (
        <div key={label} className="contents" data-answer-value="">
          <dt className="min-w-0 text-muted-foreground wrap-anywhere">{label}</dt>
          <dd className="m-0 min-w-0 wrap-anywhere select-text">{fieldValueWords(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

function stamped(answered: AnsweredAsk): boolean {
  if (PICK_REPLIES.has(answered.reply)) return false;

  if (answered.reply === INBOX_REPLY.ANSWERED) return answered.ticked > 0;

  return answered.reply !== INBOX_REPLY.SUBMITTED || answered.values.length === 0;
}

export function AnswerSummary({
  answered,
  back = false,
  words = plainWords,
}: {
  answered: AnsweredAsk;
  back?: boolean | undefined;
  words?: WordsDrawer | undefined;
}): React.JSX.Element | null {
  const picks = PICK_REPLIES.has(answered.reply);
  const stamp = stamped(answered);

  if (!picks && !stamp && answered.values.length === 0) return null;

  return (
    <div
      className="ui-answer-summary mb-tight-gap flex min-w-0 flex-col gap-tight-gap"
      data-answer-summary={answered.reply}
    >
      {picks ? (
        <div className="ui-answer-picks flex min-w-0 flex-wrap gap-tight-gap">
          <Picks answered={answered} back={back} words={words} />
        </div>
      ) : null}
      {stamp ? <Stamp answered={answered} back={back} /> : null}
      <TickedSteps answered={answered} words={words} />
      <ValueRows answered={answered} />
    </div>
  );
}

function SettleStamp({
  mark,
  icon,
  words,
}: {
  mark: ChatStampMark;
  icon: ReactNode;
  words: string;
}): React.JSX.Element {
  return (
    <span
      className="ui-answer-stamp mb-tight-gap inline-flex max-w-full self-start"
      data-answer-stamp={mark}
    >
      <Badge tone={STATUS_TONE.NEUTRAL} icon={icon}>
        {words}
      </Badge>
    </span>
  );
}

export function ResolveSummary(): React.JSX.Element {
  return (
    <SettleStamp
      mark={CHAT_STAMP_MARK.RESOLVED}
      icon={<GLYPH.RESOLVED aria-hidden="true" />}
      words={RESOLVE_SHOWN.stamp.words}
    />
  );
}

export function WithdrawSummary(): React.JSX.Element {
  return (
    <SettleStamp
      mark={CHAT_STAMP_MARK.WITHDREW}
      icon={<GLYPH.WITHDRAWN aria-hidden="true" />}
      words={WITHDRAW_SHOWN.stamp.words}
    />
  );
}
