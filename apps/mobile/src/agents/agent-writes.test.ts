import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { ACT_KIND } from "@repo/host/acts";
import { expect, it } from "vitest";
import type { Write } from "../use-write.js";
import { WRITE_SUBJECT } from "../write-subject.js";
import { agentWrites } from "./agent-writes.js";

const refuse = () => Promise.resolve({ failure: AGENT_CALL_FAILURE.UNANSWERED });

const acts = {
  [ACT_KIND.AGENTS_RENAME]: refuse,
  [ACT_KIND.AGENTS_PIN]: refuse,
  [ACT_KIND.AGENTS_ARCHIVE]: refuse,
  [ACT_KIND.AGENTS_DELETE]: refuse,
};

it.each([
  ["a row, which offers Retry", { retry: true }],
  ["the agent's page, which says it in place", { inPlace: () => undefined }],
])("names the agent's name and pin as what a write from %s replaces", async (_from, refusal) => {
  const replaced: object[] = [];

  const write: Write = (_act, saying) => {
    replaced.push({ ...saying?.subject });

    return Promise.resolve(true);
  };

  const writes = agentWrites(acts, write);

  await writes.rename("agent-1", "Ship it", refusal);
  await writes.pin("agent-1", true, refusal);

  expect(replaced).toEqual([
    { kind: WRITE_SUBJECT.AGENT_NAME, id: "agent-1" },
    { kind: WRITE_SUBJECT.AGENT_PIN, id: "agent-1" },
  ]);
});
