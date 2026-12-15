import { createHash } from "node:crypto";
import { Config, ConfigProvider, Context, Effect, Layer, Option, Schema } from "effect";
import { text } from "../../core.js";
import { present } from "../../environment.js";

export const DURABLE_TURNS_WORK = {
  AFTER_TURN: "afterTurn",
  SUPERVISION: "supervision",
} as const;

export type DurableTurnsWork = (typeof DURABLE_TURNS_WORK)[keyof typeof DURABLE_TURNS_WORK];

export const DURABLE_TURNS_PLACE = {
  CLOUD: "cloud",
  MAC: "mac",
} as const;

export type DurableTurnsPlace = (typeof DURABLE_TURNS_PLACE)[keyof typeof DURABLE_TURNS_PLACE];

export const DURABLE_TURNS_ENVIRONMENT = {
  [DURABLE_TURNS_WORK.AFTER_TURN]: {
    [DURABLE_TURNS_PLACE.CLOUD]: {
      WORKSPACES: "DURABLE_TURNS_AFTER_TURN_CLOUD_WORKSPACES",
      AGENT_PERCENT: "DURABLE_TURNS_AFTER_TURN_CLOUD_AGENT_PERCENT",
    },
    [DURABLE_TURNS_PLACE.MAC]: {
      WORKSPACES: "DURABLE_TURNS_AFTER_TURN_MAC_WORKSPACES",
      AGENT_PERCENT: "DURABLE_TURNS_AFTER_TURN_MAC_AGENT_PERCENT",
    },
  },
  [DURABLE_TURNS_WORK.SUPERVISION]: {
    [DURABLE_TURNS_PLACE.CLOUD]: {
      WORKSPACES: "DURABLE_TURNS_SUPERVISION_CLOUD_WORKSPACES",
      AGENT_PERCENT: "DURABLE_TURNS_SUPERVISION_CLOUD_AGENT_PERCENT",
    },
    [DURABLE_TURNS_PLACE.MAC]: {
      WORKSPACES: "DURABLE_TURNS_SUPERVISION_MAC_WORKSPACES",
      AGENT_PERCENT: "DURABLE_TURNS_SUPERVISION_MAC_AGENT_PERCENT",
    },
  },
} as const satisfies Record<
  DurableTurnsWork,
  Record<DurableTurnsPlace, { readonly WORKSPACES: string; readonly AGENT_PERCENT: string }>
>;

const DURABLE_TURNS_BUCKET = {
  SALT: "durable-turns",
  COUNT: 10_000,
  PER_PERCENT: 100,
} as const;

const AgentPercentSchema = Schema.NumberFromString.pipe(
  Schema.decodeTo(Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 100 }))),
);

const decodeAgentPercent = Schema.decodeUnknownOption(AgentPercentSchema);

interface DurableTurnsRollout {
  readonly workspaces: ReadonlySet<string>;
  readonly agentPercent: number;
}

export type DurableTurnsGateValues = Readonly<
  Record<DurableTurnsWork, Readonly<Record<DurableTurnsPlace, DurableTurnsRollout>>>
>;

export interface DurableTurnsSubject {
  readonly work: DurableTurnsWork;
  readonly place: DurableTurnsPlace;
  readonly workspaceId: string;
  readonly agentId: string;
}

const OFF: DurableTurnsRollout = { workspaces: new Set(), agentPercent: 0 };

export const DURABLE_TURNS_OFF: DurableTurnsGateValues = {
  [DURABLE_TURNS_WORK.AFTER_TURN]: {
    [DURABLE_TURNS_PLACE.CLOUD]: OFF,
    [DURABLE_TURNS_PLACE.MAC]: OFF,
  },
  [DURABLE_TURNS_WORK.SUPERVISION]: {
    [DURABLE_TURNS_PLACE.CLOUD]: OFF,
    [DURABLE_TURNS_PLACE.MAC]: OFF,
  },
};

export const DurableTurnsGate = Context.Reference<DurableTurnsGateValues>(
  "@repo/service/DurableTurnsGate",
  { defaultValue: () => DURABLE_TURNS_OFF },
);

function workspacesOf(listed: string | undefined): ReadonlySet<string> {
  if (listed === undefined) return new Set();

  return new Set(
    listed
      .split(",")
      .map((workspaceId) => text(workspaceId))
      .filter((workspaceId) => workspaceId !== undefined),
  );
}

export function agentBucket(agentId: string): number {
  const digest = createHash("sha256").update(`${DURABLE_TURNS_BUCKET.SALT}:${agentId}`).digest();

  return digest.readUInt32BE(0) % DURABLE_TURNS_BUCKET.COUNT;
}

export function durableTurnsOn(
  gate: DurableTurnsGateValues,
  subject: DurableTurnsSubject,
): boolean {
  const rollout = gate[subject.work][subject.place];

  if (rollout.workspaces.has(subject.workspaceId)) return true;

  if (rollout.agentPercent <= 0) return false;

  return agentBucket(subject.agentId) < rollout.agentPercent * DURABLE_TURNS_BUCKET.PER_PERCENT;
}

export const durableTurnsEnabled = /* @__PURE__ */ Effect.fnUntraced(function* (
  subject: DurableTurnsSubject,
) {
  const gate = yield* DurableTurnsGate;

  return durableTurnsOn(gate, subject);
});

const rolloutRead = (work: DurableTurnsWork, place: DurableTurnsPlace) =>
  Effect.gen(function* () {
    const names = DURABLE_TURNS_ENVIRONMENT[work][place];
    const listed = present(yield* Config.option(Config.String(names.WORKSPACES)));
    const written = present(yield* Config.option(Config.String(names.AGENT_PERCENT)));
    const percent = written === undefined ? Option.some(0) : decodeAgentPercent(written);

    if (Option.isNone(percent)) {
      yield* Effect.logWarning(`${names.AGENT_PERCENT} is not a percent from 0 to 100; read as 0`);
    }

    const rollout: DurableTurnsRollout = {
      workspaces: workspacesOf(listed),
      agentPercent: Option.getOrElse(percent, () => 0),
    };

    return rollout;
  });

export const durableTurnsGateRead = Effect.gen(function* () {
  const gate: DurableTurnsGateValues = {
    [DURABLE_TURNS_WORK.AFTER_TURN]: {
      [DURABLE_TURNS_PLACE.CLOUD]: yield* rolloutRead(
        DURABLE_TURNS_WORK.AFTER_TURN,
        DURABLE_TURNS_PLACE.CLOUD,
      ),
      [DURABLE_TURNS_PLACE.MAC]: yield* rolloutRead(
        DURABLE_TURNS_WORK.AFTER_TURN,
        DURABLE_TURNS_PLACE.MAC,
      ),
    },
    [DURABLE_TURNS_WORK.SUPERVISION]: {
      [DURABLE_TURNS_PLACE.CLOUD]: yield* rolloutRead(
        DURABLE_TURNS_WORK.SUPERVISION,
        DURABLE_TURNS_PLACE.CLOUD,
      ),
      [DURABLE_TURNS_PLACE.MAC]: yield* rolloutRead(
        DURABLE_TURNS_WORK.SUPERVISION,
        DURABLE_TURNS_PLACE.MAC,
      ),
    },
  };

  return gate;
});

export const durableTurnsGateFromEnvironment = Layer.effect(
  DurableTurnsGate,
  durableTurnsGateRead.pipe(
    Effect.provideServiceEffect(
      ConfigProvider.ConfigProvider,
      Effect.sync(() => ConfigProvider.fromEnv()),
    ),
  ),
);
