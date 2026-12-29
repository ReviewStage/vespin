import { Option, Schema } from "effect";
import {
  LIVE_MODE,
  LIVE_PARAM,
  type LiveReadAnswer,
  type LiveRowOf,
  liveRead,
  liveRows,
  ORDER,
  orderedLiveRows,
} from "./live-read.js";
import { LIVE_READ, LIVE_USER_QUERY } from "./live-wire.js";
import {
  type MachineAskDecision,
  type MachineAskSubject,
  machineAskDecisionSchema,
  machineAskSubjectSchema,
} from "./machine-ask-wire.js";
import { HOSTED_SERVICE_PATH } from "./service-paths.js";
import { countedNumber } from "./service-wire.js";

export const MACHINE_ASKS_READ = liveRead({
  name: LIVE_READ.MACHINE_ASKS,
  path: HOSTED_SERVICE_PATH.LIVE_MACHINE_ASKS,
  params: { [LIVE_USER_QUERY]: LIVE_PARAM.USER },
  mode: LIVE_MODE.DELTA,
  parts: {
    asks: liveRows({
      row: Schema.Struct({
        id: Schema.String,
        deviceId: Schema.String,
        agentId: Schema.NullOr(Schema.String),
        subject: Schema.Unknown,
        askedAt: countedNumber,
        expiresAt: countedNumber,
        lapsed: Schema.Boolean,
        decision: Schema.NullOr(Schema.String),
        note: Schema.NullOr(Schema.String),
      }),
      key: "id",
      order: [
        ["askedAt", ORDER.ASC],
        ["id", ORDER.ASC],
      ],
    }),
  },
});

export type MachineAsksLiveAnswer = LiveReadAnswer<typeof MACHINE_ASKS_READ>;

export type MachineAskLiveRow = LiveRowOf<typeof MACHINE_ASKS_READ.parts.asks>;

interface MachineAskAnswerLine {
  readonly decision: MachineAskDecision;
  readonly note?: string;
}

export interface MachineAskLine {
  readonly id: string;
  readonly deviceId: string;
  readonly agentId?: string;
  readonly subject: MachineAskSubject;
  readonly askedAt: number;
  readonly expiresAt: number;
  readonly lapsed: boolean;
  readonly answer?: MachineAskAnswerLine;
}

const readDecision = Schema.decodeUnknownOption(machineAskDecisionSchema);

const readSubject = Schema.decodeUnknownOption(machineAskSubjectSchema);

function answerOf(row: MachineAskLiveRow): MachineAskAnswerLine | undefined {
  const decision = readDecision(row.decision);

  if (Option.isNone(decision)) return undefined;

  return {
    decision: decision.value,
    ...(row.note === null ? undefined : { note: row.note }),
  };
}

export function machineAsksOfLiveRows(
  rows: readonly MachineAskLiveRow[],
): readonly MachineAskLine[] {
  return orderedLiveRows(MACHINE_ASKS_READ.parts.asks, rows).flatMap((row) => {
    const subject = readSubject(row.subject);
    const answer = answerOf(row);

    if (Option.isNone(subject)) return [];

    return [
      {
        id: row.id,
        deviceId: row.deviceId,
        ...(row.agentId === null ? undefined : { agentId: row.agentId }),
        subject: subject.value,
        askedAt: row.askedAt,
        expiresAt: row.expiresAt,
        lapsed: row.lapsed,
        ...(answer === undefined ? undefined : { answer }),
      },
    ];
  });
}

export function waitingMachineAsks(asks: readonly MachineAskLine[]): readonly MachineAskLine[] {
  return asks.filter((ask) => ask.answer === undefined);
}

export function machineAsksByAgent(asks: readonly MachineAskLine[]): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();

  for (const ask of waitingMachineAsks(asks)) {
    if (ask.lapsed || ask.agentId === undefined) continue;
    counts.set(ask.agentId, (counts.get(ask.agentId) ?? 0) + 1);
  }

  return counts;
}
