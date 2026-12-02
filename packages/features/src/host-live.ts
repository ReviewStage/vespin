import { Option, Schema } from "effect";
import { DEVICE_PLATFORM, DEVICE_SETUP, HOST_UPDATE } from "./device-agent-wire.js";
import type { Host } from "./host-wire.js";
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
import { HOSTED_SERVICE_PATH } from "./service-paths.js";

export const HOSTS_READ = liveRead({
  name: LIVE_READ.HOSTS,
  path: HOSTED_SERVICE_PATH.LIVE_HOSTS,
  params: { [LIVE_USER_QUERY]: LIVE_PARAM.USER },
  mode: LIVE_MODE.SNAPSHOT,
  parts: {
    hosts: liveRows({
      row: Schema.Struct({
        id: Schema.String,
        name: Schema.String,
        platform: Schema.String,
        machineId: Schema.NullOr(Schema.String),
        model: Schema.NullOr(Schema.String),
        update: Schema.NullOr(Schema.String),
        pairingLapsesAt: Schema.optionalKey(Schema.NullOr(Schema.Number)),
        setup: Schema.optionalKey(Schema.NullOr(Schema.String)),
        calledIn: Schema.optionalKey(Schema.Boolean),
        joinedAt: Schema.optionalKey(Schema.Number),
        away: Schema.optionalKey(Schema.Boolean),
      }),
      key: "id",
      order: [
        ["name", ORDER.ASC],
        ["id", ORDER.ASC],
      ],
    }),
  },
  beside: { installScriptUrl: Schema.String },
});

export type HostsLiveAnswer = LiveReadAnswer<typeof HOSTS_READ>;

export type HostLiveRow = LiveRowOf<typeof HOSTS_READ.parts.hosts>;

export type HostLine = Pick<
  Host,
  "id" | "name" | "platform" | "machineId" | "model" | "update" | "setup" | "calledIn"
> & { readonly joinedAt?: number; readonly away?: boolean };

export const hostLineSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  platform: Schema.optionalKey(Schema.Literals(Object.values(DEVICE_PLATFORM))),
  machineId: Schema.optionalKey(Schema.String),
  model: Schema.optionalKey(Schema.String),
  update: Schema.optionalKey(Schema.Literals(Object.values(HOST_UPDATE))),
  setup: Schema.optionalKey(Schema.Literals(Object.values(DEVICE_SETUP))),
  calledIn: Schema.optionalKey(Schema.Boolean),
  joinedAt: Schema.optionalKey(Schema.Number),
  away: Schema.optionalKey(Schema.Boolean),
});

const readPlatform = Schema.decodeUnknownOption(Schema.Literals(Object.values(DEVICE_PLATFORM)));
const readUpdate = Schema.decodeUnknownOption(Schema.Literals(Object.values(HOST_UPDATE)));
const readSetup = Schema.decodeUnknownOption(Schema.Literals(Object.values(DEVICE_SETUP)));

function lapseOf(row: HostLiveRow): number | undefined {
  return row.pairingLapsesAt ?? undefined;
}

export function hostsOfLiveRows(rows: readonly HostLiveRow[], now: number): readonly HostLine[] {
  return orderedLiveRows(HOSTS_READ.parts.hosts, rows).flatMap((row) => {
    const lapse = lapseOf(row);

    if (lapse !== undefined && lapse <= now) return [];
    const platform = readPlatform(row.platform);
    const update = readUpdate(row.update);
    const setup = readSetup(row.setup);

    return [
      {
        id: row.id,
        name: row.name,
        ...(Option.isSome(platform) ? { platform: platform.value } : undefined),
        ...(row.machineId === null ? undefined : { machineId: row.machineId }),
        ...(row.model === null ? undefined : { model: row.model }),
        ...(Option.isSome(update) ? { update: update.value } : undefined),
        ...(Option.isSome(setup) ? { setup: setup.value } : undefined),
        ...(row.calledIn === undefined ? undefined : { calledIn: row.calledIn }),
        ...(row.joinedAt === undefined ? undefined : { joinedAt: row.joinedAt }),
        ...(row.away === undefined ? undefined : { away: row.away }),
      },
    ];
  });
}

export function nextHostLapse(rows: readonly HostLiveRow[], now: number): number | undefined {
  const lapsing = rows.flatMap((row) => {
    const lapse = lapseOf(row);

    return lapse !== undefined && lapse > now ? [lapse] : [];
  });

  return lapsing.length === 0 ? undefined : Math.min(...lapsing);
}
