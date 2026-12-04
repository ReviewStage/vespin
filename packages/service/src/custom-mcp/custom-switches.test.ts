import assert from "node:assert/strict";
import { AGENT_BOUNDS } from "@repo/features/agent-wire";
import { CLIENT_HEADER, CLIENT_PLATFORM, clientHeaders } from "@repo/features/client-identity";
import { describe, it } from "vitest";
import { switchedOffServers } from "./custom-switches.js";

/**
 * A desktop build from before members' own servers drops their names as it
 * reads an agent's switched-off servers, so the list it writes back keeps the
 * custom names the agent already held off; a current client's list is taken
 * as it stands.
 */

const STANDING = ["linear", "tracker"];

const OLDER = new Request("https://vespin.example.test/api/agents/a", {
  headers: {
    [CLIENT_HEADER.CLIENT]: `${CLIENT_PLATFORM.DESKTOP}/0.29.0`,
    [CLIENT_HEADER.API_VERSION]: "13",
  },
});

describe("an agent's switched-off servers as a client writes them", () => {
  it("keeps a member's own servers off where an older desktop wrote the list", () => {
    assert.deepEqual(switchedOffServers(OLDER, STANDING, []), ["tracker"]);
  });

  it("refuses an older desktop's list where the kept switches would pass the bound", () => {
    const written = Array.from({ length: AGENT_BOUNDS.MAX_SERVERS }, (_, at) => `server-${at}`);

    assert.equal(switchedOffServers(OLDER, STANDING, written), undefined);
  });

  it("takes a current client's list as it stands", () => {
    const current = new Request("https://vespin.example.test/api/agents/a", {
      headers: clientHeaders({ platform: CLIENT_PLATFORM.DESKTOP, version: "0.30.0" }),
    });

    assert.deepEqual(switchedOffServers(current, STANDING, []), []);
  });
});
