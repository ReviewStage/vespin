import { ConfigProvider, Effect, Layer } from "effect";
import { describe, expect, test } from "vitest";
import {
  agentBucket,
  DURABLE_TURNS_ENVIRONMENT,
  DURABLE_TURNS_OFF,
  DURABLE_TURNS_PLACE,
  DURABLE_TURNS_WORK,
  DurableTurnsGate,
  type DurableTurnsGateValues,
  type DurableTurnsSubject,
  durableTurnsEnabled,
  durableTurnsGateRead,
  durableTurnsOn,
} from "./rollout-gate.js";

const AGENT_IDS = Array.from({ length: 4000 }, (_, index) => `agent-${index}`);

const CLOUD_AFTER_TURN = DURABLE_TURNS_ENVIRONMENT[DURABLE_TURNS_WORK.AFTER_TURN].cloud;
const MAC_AFTER_TURN = DURABLE_TURNS_ENVIRONMENT[DURABLE_TURNS_WORK.AFTER_TURN].mac;
const CLOUD_SUPERVISION = DURABLE_TURNS_ENVIRONMENT[DURABLE_TURNS_WORK.SUPERVISION].cloud;
const MAC_SUPERVISION = DURABLE_TURNS_ENVIRONMENT[DURABLE_TURNS_WORK.SUPERVISION].mac;

function gateOver(variables: Record<string, string>): Promise<DurableTurnsGateValues> {
  return Effect.runPromise(
    durableTurnsGateRead.pipe(
      Effect.provide(
        Layer.succeed(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown(variables)),
      ),
    ),
  );
}

function subject(overrides: Partial<DurableTurnsSubject> = {}): DurableTurnsSubject {
  return {
    work: DURABLE_TURNS_WORK.AFTER_TURN,
    place: DURABLE_TURNS_PLACE.CLOUD,
    workspaceId: "workspace-a",
    agentId: "agent-1",
    ...overrides,
  };
}

function shareOn(gate: DurableTurnsGateValues, of: Partial<DurableTurnsSubject>): number {
  const on = AGENT_IDS.filter((agentId) =>
    durableTurnsOn(gate, subject({ ...of, agentId, workspaceId: "unlisted" })),
  );

  return on.length / AGENT_IDS.length;
}

describe("durable-turns rollout gate", () => {
  test("an unset environment reads as off for every work and place", async () => {
    const gate = await gateOver({});

    expect(gate).toEqual(DURABLE_TURNS_OFF);

    for (const work of Object.values(DURABLE_TURNS_WORK)) {
      for (const place of Object.values(DURABLE_TURNS_PLACE)) {
        expect(shareOn(gate, { work, place })).toBe(0);
      }
    }
  });

  test("the gate a layer provides nothing to is off", async () => {
    const on = await Effect.runPromise(durableTurnsEnabled(subject()));

    expect(on).toBe(false);
  });

  test("an agent is on where the gate provided to it says so", async () => {
    const gate = await gateOver({ [CLOUD_AFTER_TURN.WORKSPACES]: "workspace-a" });

    const on = await Effect.runPromise(
      durableTurnsEnabled(subject()).pipe(Effect.provideService(DurableTurnsGate, gate)),
    );

    expect(on).toBe(true);
  });

  test("an allowlisted workspace is on for every agent in it, and others stay off", async () => {
    const gate = await gateOver({ [CLOUD_AFTER_TURN.WORKSPACES]: " workspace-a, ,workspace-b " });

    for (const agentId of AGENT_IDS.slice(0, 50)) {
      expect(durableTurnsOn(gate, subject({ agentId, workspaceId: "workspace-a" }))).toBe(true);
      expect(durableTurnsOn(gate, subject({ agentId, workspaceId: "workspace-b" }))).toBe(true);
      expect(durableTurnsOn(gate, subject({ agentId, workspaceId: "workspace-c" }))).toBe(false);
    }
  });

  test("an agent percent turns on about that share of agents", async () => {
    const gate = await gateOver({ [CLOUD_AFTER_TURN.AGENT_PERCENT]: "25" });

    expect(shareOn(gate, {})).toBeGreaterThan(0.22);
    expect(shareOn(gate, {})).toBeLessThan(0.28);
  });

  test("0 percent turns no agent on and 100 percent turns every agent on", async () => {
    expect(shareOn(await gateOver({ [CLOUD_AFTER_TURN.AGENT_PERCENT]: "0" }), {})).toBe(0);
    expect(shareOn(await gateOver({ [CLOUD_AFTER_TURN.AGENT_PERCENT]: "100" }), {})).toBe(1);
  });

  test("an agent's bucket is the same on every read, so its answer never flips", async () => {
    const gate = await gateOver({ [CLOUD_AFTER_TURN.AGENT_PERCENT]: "50" });

    for (const agentId of AGENT_IDS.slice(0, 200)) {
      expect(agentBucket(agentId)).toBe(agentBucket(agentId));
      expect(durableTurnsOn(gate, subject({ agentId }))).toBe(
        durableTurnsOn(gate, subject({ agentId })),
      );
    }
  });

  test("raising the percent keeps every agent that was already on", async () => {
    const lower = await gateOver({ [CLOUD_AFTER_TURN.AGENT_PERCENT]: "10" });
    const higher = await gateOver({ [CLOUD_AFTER_TURN.AGENT_PERCENT]: "50" });

    for (const agentId of AGENT_IDS) {
      if (durableTurnsOn(lower, subject({ agentId }))) {
        expect(durableTurnsOn(higher, subject({ agentId }))).toBe(true);
      }
    }
  });

  test("a percent below 1 still turns on a fraction of agents", async () => {
    const gate = await gateOver({ [CLOUD_AFTER_TURN.AGENT_PERCENT]: "0.5" });
    const share = shareOn(gate, {});

    expect(share).toBeGreaterThan(0);
    expect(share).toBeLessThan(0.02);
  });

  test("a percent that is not a number from 0 to 100 reads as off", async () => {
    for (const written of ["abc", "-5", "101", "Infinity", "  "]) {
      const gate = await gateOver({ [CLOUD_AFTER_TURN.AGENT_PERCENT]: written });

      expect(shareOn(gate, {}), written).toBe(0);
    }
  });

  test("cloud and Mac are controlled apart", async () => {
    const gate = await gateOver({
      [CLOUD_AFTER_TURN.AGENT_PERCENT]: "100",
      [MAC_AFTER_TURN.WORKSPACES]: "workspace-a",
    });

    expect(shareOn(gate, { place: DURABLE_TURNS_PLACE.CLOUD })).toBe(1);
    expect(shareOn(gate, { place: DURABLE_TURNS_PLACE.MAC })).toBe(0);
    expect(durableTurnsOn(gate, subject({ place: DURABLE_TURNS_PLACE.MAC }))).toBe(true);
    expect(
      durableTurnsOn(
        gate,
        subject({ place: DURABLE_TURNS_PLACE.CLOUD, workspaceId: "workspace-z", agentId: "x" }),
      ),
    ).toBe(true);
  });

  test("after-turn work and supervision are controlled apart", async () => {
    const gate = await gateOver({
      [CLOUD_AFTER_TURN.AGENT_PERCENT]: "100",
      [MAC_SUPERVISION.AGENT_PERCENT]: "100",
    });

    expect(shareOn(gate, { work: DURABLE_TURNS_WORK.AFTER_TURN })).toBe(1);
    expect(shareOn(gate, { work: DURABLE_TURNS_WORK.SUPERVISION })).toBe(0);
    expect(
      shareOn(gate, { work: DURABLE_TURNS_WORK.SUPERVISION, place: DURABLE_TURNS_PLACE.MAC }),
    ).toBe(1);
    expect(
      shareOn(gate, { work: DURABLE_TURNS_WORK.AFTER_TURN, place: DURABLE_TURNS_PLACE.MAC }),
    ).toBe(0);
  });

  test("supervision at a lower percent than after-turn work turns on only agents after-turn work has", async () => {
    const gate = await gateOver({
      [CLOUD_AFTER_TURN.AGENT_PERCENT]: "30",
      [CLOUD_SUPERVISION.AGENT_PERCENT]: "10",
    });

    for (const agentId of AGENT_IDS) {
      if (durableTurnsOn(gate, subject({ agentId, work: DURABLE_TURNS_WORK.SUPERVISION }))) {
        expect(durableTurnsOn(gate, subject({ agentId }))).toBe(true);
      }
    }
  });
});
