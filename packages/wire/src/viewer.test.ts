import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import { Viewer, viewerUserId } from "./index.js";

const { Member, Agent, Runner, Device, Webhook, System } = Viewer.cases;

const scope = { taskId: "task-1", repository: { ownerId: "user-1", repository: "acme/app" } };

const side = {
  soleReader: null,
  seesPrivate: false,
  onPrivateSide: false,
  privateManagerId: null,
};

const decode = Schema.decodeUnknownSync(Viewer);

describe("Viewer", () => {
  it.each([
    { viewer: Member.make({ userId: "user-1" }), userId: "user-1" },
    { viewer: Agent.make({ agentId: "agent-1", userId: "user-1", scope, side }), userId: "user-1" },
    {
      viewer: Agent.make({
        agentId: "agent-1",
        userId: "user-1",
        scope: { taskId: null, repository: null },
        side: { ...side, soleReader: "user-1", seesPrivate: true },
      }),
      userId: "user-1",
    },
    {
      viewer: Runner.make({ conversationId: "conversation-1", userId: "user-1" }),
      userId: "user-1",
    },
    { viewer: Device.make({ deviceId: "device-1", userId: "user-1" }), userId: "user-1" },
    { viewer: Webhook.make({ source: "github" }), userId: undefined },
    { viewer: System.make({ job: "due-checks" }), userId: undefined },
  ])("decodes and encodes $viewer._tag, and names its user", ({ viewer, userId }) => {
    const encoded = Schema.encodeSync(Viewer)(viewer);

    expect(encoded).toEqual({ ...viewer });
    expect(decode(encoded)).toEqual(viewer);
    expect(viewerUserId(viewer)).toBe(userId);
  });

  it("refuses an agent that acts for no member", () => {
    const agent = Agent.make({ agentId: "agent-1", userId: "user-1", scope, side });

    expect(() => decode({ ...agent, userId: undefined })).toThrow(/userId/);
  });
});
