import { Schema as EffectSchema, Option } from "effect";
import type { AgentOrigin } from "./agent-wire.js";
import {
  AUTOMATION_FIRING,
  type AutomationFiring,
  automationFiringReadSchema,
} from "./automation-wire.js";
import { refuses } from "./contract/base.js";
import {
  LIVE_MODE,
  LIVE_PARAM,
  type LiveReadAnswer,
  type LiveRowOf,
  liveRead,
  liveRows,
  ORDER,
} from "./live-read.js";
import { LIVE_USER_QUERY } from "./live-wire.js";
import { HOSTED_SERVICE_PATH } from "./service-paths.js";
import { HOSTED_API_ERROR } from "./service-wire.js";

export const AGENT_ORIGIN_READ = liveRead({
  name: "agentOrigin",
  path: HOSTED_SERVICE_PATH.LIVE_AGENT_ORIGIN,
  params: { id: LIVE_PARAM.ID, [LIVE_USER_QUERY]: LIVE_PARAM.USER },
  mode: LIVE_MODE.SNAPSHOT,
  parts: {
    origin: liveRows({
      row: EffectSchema.Struct({
        origin: EffectSchema.Struct({
          firing: automationFiringReadSchema,
          prompt: EffectSchema.String,
          body: EffectSchema.optionalKey(EffectSchema.String),
        }),
        runnerName: EffectSchema.NullOr(EffectSchema.String),
      }),
      key: "runnerName",
      order: [["runnerName", ORDER.ASC]],
    }),
  },
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND),
});

export type AgentOriginLiveAnswer = LiveReadAnswer<typeof AGENT_ORIGIN_READ>;

type OriginLiveRow = LiveRowOf<typeof AGENT_ORIGIN_READ.parts.origin>;

const readRows = EffectSchema.decodeUnknownOption(AGENT_ORIGIN_READ.rows.fields.origin);

export function originSubjectsOf(firing: AutomationFiring): Pick<AgentOrigin, "subject" | "issue"> {
  if (firing.kind === AUTOMATION_FIRING.INTEGRATION) {
    const { title, url } = firing.subject;

    return {
      issue: {
        provider: firing.provider,
        ...(title === undefined ? undefined : { title }),
        ...(url === undefined ? undefined : { url }),
      },
    };
  }

  if (firing.kind !== AUTOMATION_FIRING.GITHUB || firing.number === undefined) return {};

  return {
    subject: {
      number: firing.number,
      ...(firing.title === undefined ? undefined : { title: firing.title }),
      ...(firing.url === undefined ? undefined : { url: firing.url }),
    },
  };
}

function originOf({ origin, runnerName }: OriginLiveRow): AgentOrigin {
  const { firing } = origin;

  const runner =
    firing.kind === AUTOMATION_FIRING.MANUAL && firing.userId !== undefined
      ? firing.userId
      : undefined;

  return {
    prompt: origin.prompt,
    ...originSubjectsOf(firing),
    ...(origin.body === undefined ? undefined : { body: origin.body }),
    ...(runner === undefined || runnerName === null
      ? undefined
      : { runBy: { userId: runner, name: runnerName } }),
  };
}

export function agentOriginOfLive(rows: readonly unknown[]): AgentOrigin | null | undefined {
  const read = readRows(rows);

  if (Option.isNone(read)) return undefined;
  const [row] = read.value;

  return row === undefined ? null : originOf(row);
}
