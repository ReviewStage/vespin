import assert from "node:assert/strict";
import { AGENT_ATTACHMENT_TYPE } from "@repo/features/agent-wire";
import { messageFileChips } from "@repo/features/message-files";
import { MESSAGE_ROLE, type WireValue } from "@repo/wire";
import { describe, it } from "vitest";
import { type KeptImage, lineParts } from "../attached-file-parts.js";

const SHOT = { name: "flow.png", mediaType: AGENT_ATTACHMENT_TYPE.PNG, data: "iVBORw0KGgo=" };

function chipsOf(kept: KeptImage) {
  const sent: readonly WireValue[] = JSON.parse(
    JSON.stringify(lineParts("Match this.", [{ ...SHOT, kept }])),
  );

  return messageFileChips({ id: "line-1", role: MESSAGE_ROLE.USER, parts: sent });
}

describe("a member's picture kept on a transcript line", () => {
  it("is read back at the size it was kept at, with its attachment as the picture comments are homed on", () => {
    assert.deepEqual(chipsOf({ id: "picture-1", width: 1280, height: 800 }), [
      {
        name: "flow.png",
        mediaType: "image/png",
        url: "",
        pictureId: "picture-1",
        mediaId: "picture-1",
        width: 1280,
        height: 800,
      },
    ]);

    assert.deepEqual(chipsOf({ id: "picture-1" }), [
      {
        name: "flow.png",
        mediaType: "image/png",
        url: "",
        pictureId: "picture-1",
        mediaId: "picture-1",
      },
    ]);
  });
});
