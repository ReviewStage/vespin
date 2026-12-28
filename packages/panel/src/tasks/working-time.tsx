import type { TurnRecord } from "@repo/features/agent-wire";
import { persistentStatusWords } from "@repo/features/model-effort";
import type { CatalogModel } from "@repo/features/models-wire";
import {
  WORKED_SEPARATOR,
  WORKED_WORDS,
  WORKING_LINE,
  workedForText,
  workingTime,
} from "@repo/features/time-format";
import { TIME_LOOK } from "@repo/features/time-look";
import {
  ANNOUNCE,
  cn,
  NOTE_LINE_LOOK,
  NoteLine,
  Tooltip,
  useAnnounce,
  useMinute,
  useSecond,
} from "@repo/ui";
import { ReplayWords } from "@repo/ui/session-replay-marks";
import type { ReactNode } from "react";
import { Time } from "../time.js";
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
}: {
  startedAt: number;
  endedAt: number;
  record?: TurnRecord | undefined;
  models?: readonly CatalogModel[] | undefined;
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
        />
      }
    >
      <NoteLine look={NOTE_LINE_LOOK.INSET} selectable data-worked="">
        <span className="tabular-nums" data-worked-length="">
          {WORKED_WORDS}
          {workingTime(endedAt - startedAt)}
        </span>
        {WORKED_SEPARATOR}
        <Time at={endedAt} look={TIME_LOOK.DAY} now={now} hint={false} />
      </NoteLine>
    </Tooltip>
  );
}

export function WorkingLine({
  startedAt,
  words = WORKING_LINE,
  waiting = false,
  masked = false,
  after,
  heard,
}: {
  startedAt: number | undefined;
  words?: string;
  waiting?: boolean;
  masked?: boolean;
  after?: ReactNode;
  heard?: string;
}): ReactNode {
  useAnnounce(ANNOUNCE.POLITE, heard ?? words);

  const look = waiting ? undefined : "shimmer";

  return (
    <NoteLine look={NOTE_LINE_LOOK.INSET} selectable data-working="">
      {after === undefined ? (
        <span className={look}>
          <ReplayWords masked={masked}>{words}</ReplayWords>
        </span>
      ) : (
        <span>
          <span className={look}>
            <ReplayWords masked={masked}>{words.trimEnd()}</ReplayWords>
          </span>{" "}
          {after}
        </span>
      )}
      {startedAt === undefined ? null : <WorkingTime startedAt={startedAt} />}
    </NoteLine>
  );
}

export function PersistentLine({
  startedAt,
  sleeping,
}: {
  startedAt: number | undefined;
  sleeping: boolean;
}): ReactNode {
  const now = useSecond();

  const words = persistentStatusWords(sleeping, startedAt, now);

  useAnnounce(ANNOUNCE.POLITE, persistentStatusWords(sleeping));

  return (
    <NoteLine look={NOTE_LINE_LOOK.INSET} selectable data-working="" data-persistent="">
      <span className="tabular-nums">{words}</span>
    </NoteLine>
  );
}
