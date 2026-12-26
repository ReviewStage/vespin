import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import { Viewer } from "./index.js";

const { Member, Agent, Runner, Device, Webhook, System } = Viewer.cases;

const scope = { taskId: "task-1", repository: { ownerId: "user-1", repository: "acme/app" } };

const side = {
  soleReader: null,
  seesPrivate: false,
  privateManagerId: null,
};

const decode = Schema.decodeUnknownSync(Viewer);

describe("Viewer", () => {
  it.each([
    Member.make({ userId: "user-1" }),
    Agent.make({ agentId: "agent-1", userId: "user-1", scope, side }),
    Agent.make({
      agentId: "agent-1",
      userId: "user-1",
      scope: { taskId: null, repository: null },
      side: { ...side, soleReader: "user-1", seesPrivate: true },
    }),
    Runner.make({ conversationId: "conversation-1", userId: "user-1" }),
    Device.make({ deviceId: "device-1", userId: "user-1" }),
    Webhook.make({ source: "github" }),
    System.make({ job: "due-checks" }),
  ])("decodes and encodes $_tag", (viewer) => {
    const encoded = Schema.encodeSync(Viewer)(viewer);

    expect(encoded).toEqual({ ...viewer });
    expect(decode(encoded)).toEqual(viewer);
  });

  it("refuses an agent that acts for no member", () => {
    const agent = Agent.make({ agentId: "agent-1", userId: "user-1", scope, side });

    expect(() => decode({ ...agent, userId: undefined })).toThrow(/userId/);
  });
});
