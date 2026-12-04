import type { TurnRecord } from "@repo/features/agent-wire";
import type { CatalogModel } from "@repo/features/models-wire";
import {
  WORKED_SEPARATOR,
  WORKED_WORDS,
  WORKING_LINE,
  workedForText,
  workingTime,
} from "@repo/features/time-format";
import {
  ANNOUNCE,
  cn,
  NOTE_LINE_LOOK,
  NoteLine,
  type RunFact,
  TIME_LOOK,
  Time,
  Tooltip,
  useAnnounce,
  useMinute,
} from "@repo/ui";
import type { ReactNode } from "react";
import { TurnCard } from "./turn-card.js";

export function WorkingTime({
  startedAt,
  className = "ml-item-gap",
}: {
  startedAt: number;
  className?: string;
}): ReactNode {
  return (
    <Time
      at={startedAt}
      look={TIME_LOOK.DURATION}
      className={cn("working-time text-muted-foreground tabular-nums", className)}
    />
  );
}

export function WorkedFor({
  startedAt,
  endedAt,
  record = {},
  models = [],
  facts = [],
}: {
  startedAt: number;
  endedAt: number;
  record?: TurnRecord | undefined;
  models?: readonly CatalogModel[] | undefined;
  facts?: readonly RunFact[] | undefined;
}): ReactNode {
  const now = useMinute();
  const text = workedForText(startedAt, endedAt, now);

  return (
    <Tooltip
      label={text}
      card={
        <TurnCard
          startedAt={startedAt}
          endedAt={endedAt}
          now={now}
          record={record}
          models={models}
          facts={facts}
        />
      }
    >
      <NoteLine look={NOTE_LINE_LOOK.INSET} selectable data-worked="">
        <span className="tabular-nums" data-worked-length="">
          {WORKED_WORDS}
          {workingTime(endedAt - startedAt)}
        </span>
        {WORKED_SEPARATOR}
        <Time at={endedAt} look={TIME_LOOK.DAY} now={now} />
      </NoteLine>
    </Tooltip>
  );
}

export function WorkingLine({
  startedAt,
  words = WORKING_LINE,
  after,
  heard,
}: {
  startedAt: number | undefined;
  words?: string;
  after?: ReactNode;
  heard?: string;
}): ReactNode {
  useAnnounce(ANNOUNCE.POLITE, heard ?? words);

  return (
    <NoteLine look={NOTE_LINE_LOOK.INSET} selectable data-working="">
      {after === undefined ? (
        words
      ) : (
        <span>
          {words.trimEnd()} {after}
        </span>
      )}
      {startedAt === undefined ? null : <WorkingTime startedAt={startedAt} />}
    </NoteLine>
  );
}
