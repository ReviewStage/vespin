import { type ProductEvent, productEventFromWire } from "@repo/features/analytics";
import { Option, Schema } from "effect";
import { Settings } from "react-native";
import { type NetworkContext, NetworkContextSchema } from "./network-context.js";
import { type PowerContext, PowerContextSchema } from "./power-context.js";

const KEPT_EVENTS_KEY = "waitingProductEvents";

const KEPT_EVENTS_MOST = 200;

const EventBuildSchema = Schema.Struct({
  app_version: Schema.String,
  ota_update_id: Schema.NullOr(Schema.String),
  ota_channel: Schema.NullOr(Schema.String),
});

export type EventBuild = typeof EventBuildSchema.Type;

interface KeptEvent {
  readonly event: ProductEvent;
  readonly build: EventBuild;
  readonly network?: NetworkContext;
  readonly power?: PowerContext;
}

const keptEventsSchema = Schema.Struct({
  accountId: Schema.optionalKey(Schema.String),
  lines: Schema.Array(Schema.String).check(Schema.isMaxLength(KEPT_EVENTS_MOST)),
});

const decodeKeptEvents = Schema.decodeUnknownOption(keptEventsSchema);

const decodeLine = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      event: Schema.Json,
      build: EventBuildSchema,
      network: Schema.optionalKey(NetworkContextSchema),
      power: Schema.optionalKey(PowerContextSchema),
    }),
  ),
);

export interface KeptEvents {
  readonly add: (kept: KeptEvent) => void;
  readonly holdFor: (accountId: string | undefined) => void;
  readonly take: () => readonly KeptEvent[];
  readonly clear: () => void;
}

function eventOnLine(line: string): readonly KeptEvent[] {
  const kept = Option.getOrUndefined(decodeLine(line));

  if (kept === undefined) return [];
  const event = productEventFromWire(kept.event);

  return event === undefined ? [] : [{ ...kept, event }];
}

export function keptEvents(): KeptEvents {
  let { accountId, lines }: typeof keptEventsSchema.Type = Option.getOrElse(
    decodeKeptEvents(Settings.get(KEPT_EVENTS_KEY)),
    () => ({ lines: [] }),
  );

  const write = (next: readonly string[]) => {
    lines = next;
    Settings.set({
      [KEPT_EVENTS_KEY]:
        lines.length === 0
          ? null
          : { lines, ...(accountId === undefined ? undefined : { accountId }) },
    });
  };

  const clear = () => {
    if (lines.length > 0) write([]);
  };

  return {
    add: (kept) => {
      if (lines.length < KEPT_EVENTS_MOST) write([...lines, JSON.stringify(kept)]);
    },
    holdFor: (next) => {
      if (accountId === next) return;

      if (accountId !== undefined) clear();
      accountId = next;

      if (lines.length > 0) write(lines);
    },
    take: () => {
      const taken = lines;
      clear();

      return taken.flatMap(eventOnLine);
    },
    clear,
  };
}
