import { TRANSCRIPT_KIND } from "@repo/features/agent-view";
import { expect, it } from "vitest";
import { ACT_KIND } from "../acts.js";
import { OWN_TRANSCRIPT } from "../app-state.js";
import { poolTurnsQuery, transcriptQuery } from "./index.js";

const kind = TRANSCRIPT_KIND.AGENT;

const OWN = { kind, agentId: "ada" };

const SUBAGENT = { ...OWN, callId: "call-1" };

it.each([
  { on: "an agent's own turns, naming no call", transcript: OWN, id: OWN_TRANSCRIPT, key: {} },
  {
    on: "a subagent's turns by its call",
    transcript: SUBAGENT,
    id: "call-1",
    key: { call: "call-1" },
  },
  {
    on: "no count below the fewest",
    transcript: OWN,
    shows: 0,
    id: OWN_TRANSCRIPT,
    key: {},
  },
  {
    on: "a viewport's count rounded up",
    transcript: SUBAGENT,
    shows: 12.5,
    id: "call-1",
    key: { call: "call-1", shows: 13 },
  },
  {
    on: "a count held to the most",
    transcript: OWN,
    shows: 900,
    id: OWN_TRANSCRIPT,
    key: { shows: 500 },
  },
])("a transcript's turns are followed with $on", ({ transcript, shows, id, key }) => {
  expect(poolTurnsQuery(transcript, shows).asked).toEqual({
    ids: ["ada", id],
    follow: {
      kind: ACT_KIND.POOL_TURNS_FOLLOW,
      retry: ACT_KIND.POOL_TURNS_RETRY,
      key: { agentId: "ada", ...key },
    },
  });
});

it("a transcript at rest keeps its retry and its place, and holds no follow", () => {
  const { asked } = transcriptQuery(OWN);

  expect(transcriptQuery(OWN, { rests: true }).asked).toEqual({ ...asked, rests: true });
  expect(transcriptQuery(undefined).asked).toBeUndefined();
  expect(poolTurnsQuery(undefined).asked).toBeUndefined();
});
