import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import { liveActivityContentStateSchema } from "./live-activity-wire.js";

/**
 * The content state as the bytes ActivityKit hands the widget's Swift
 * `AgentsActivityAttributes.ContentState` (`apps/mobile/modules/live-activity/ios/`),
 * whose keys and types the expected JSON is written from: a renamed key, or
 * an instant sent as anything but epoch milliseconds, is a widget that stops
 * decoding. Synthetic ids throughout.
 */
describe("liveActivityContentStateSchema", () => {
  it("encodes to the JSON the widget decodes", () => {
    const encoded = Schema.encodeSync(liveActivityContentStateSchema)({
      running: 2,
      waiting: 1,
      agents: [
        {
          id: "agent-1",
          title: "Fix the refresh",
          startedAt: 1_762_794_528_000,
          harness: "anthropic",
        },
        { id: "agent-2", title: "Resend invites", startedAt: 1_762_794_000_000 },
      ],
      managers: [
        {
          id: "manager-1",
          name: "Release desk",
          face: { character: "cat", color: "teal", emoji: "🚀" },
          working: 1,
        },
      ],
      unmanaged: [{ id: "agent-2", title: "Resend invites", startedAt: 1_762_794_000_000 }],
    });

    expect(JSON.parse(JSON.stringify(encoded))).toStrictEqual({
      running: 2,
      waiting: 1,
      agents: [
        {
          id: "agent-1",
          title: "Fix the refresh",
          startedAt: 1762794528000,
          harness: "anthropic",
        },
        { id: "agent-2", title: "Resend invites", startedAt: 1762794000000 },
      ],
      managers: [
        {
          id: "manager-1",
          name: "Release desk",
          face: { character: "cat", color: "teal", emoji: "🚀" },
          working: 1,
        },
      ],
      unmanaged: [{ id: "agent-2", title: "Resend invites", startedAt: 1762794000000 }],
    });
  });
});
