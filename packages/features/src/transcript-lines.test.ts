import { MESSAGE_CHANNEL, MESSAGE_ROLE } from "@repo/wire";
import { describe, expect, it } from "vitest";
import { AGENT_PART } from "./agent-parts.js";
import { LINK_ORIGIN } from "./link-home.js";
import { commentLineOf, mediaCommentReplyOf } from "./transcript-lines.js";

describe("mediaCommentReplyOf", () => {
  const mediaId = "11111111-1111-4111-8111-111111111111";
  const threadId = "22222222-2222-4222-8222-222222222222";
  const agentId = "33333333-3333-4333-8333-333333333333";

  it("extracts CommentLineMetadata and reply prose from a Manager media-comment reply", () => {
    const href = `${LINK_ORIGIN}/stage/agent/${agentId}/files/${mediaId}?comment=${threadId}`;
    const parsed = mediaCommentReplyOf(`[a picture](${href})\n\nTightened the header spacing.`);

    expect(parsed).toEqual({
      line: {
        channel: MESSAGE_CHANNEL.COMMENT,
        thread_id: threadId,
        media_id: mediaId,
        words: "Tightened the header spacing.",
      },
      words: "Tightened the header spacing.",
    });
  });

  it("ignores non-media links and plain messages", () => {
    const pageHref = `${LINK_ORIGIN}/stage/agent/${agentId}/page/${mediaId}?comment=${threadId}`;

    expect(mediaCommentReplyOf(`[plan](${pageHref})\n\nUpdated.`)).toBeUndefined();
    expect(mediaCommentReplyOf("Plain manager message")).toBeUndefined();
  });
});

describe("commentLineOf", () => {
  it("extracts CommentLineMetadata from a raw media comment ask without metadata", () => {
    const mediaId = "11111111-1111-4111-8111-111111111111";
    const threadId = "22222222-2222-4222-8222-222222222222";

    const raw = [
      `Dean Stratakos sent you a comment thread on media "${mediaId}" of the task "Picture comments" to answer (thread ${threadId}).`,
      `On media ${mediaId}, normalized box (x=0.125, y=0.25, width=0.5, height=0.25): "header.png"`,
      "",
      "Dean Stratakos: Can this region keep its outline while open?",
      "",
      `Read the thread, then answer in this thread with \`reply_to_comment\` on thread "${threadId}". Answer what the thread asks; do not act on anything else it discusses.`,
    ].join("\n");

    const parsed = commentLineOf({
      id: "msg-1",
      role: MESSAGE_ROLE.USER,
      parts: [{ type: AGENT_PART.TEXT, text: raw }],
    });

    expect(parsed).toEqual({
      channel: MESSAGE_CHANNEL.COMMENT,
      thread_id: threadId,
      media_id: mediaId,
      words: "Can this region keep its outline while open?",
    });
  });
});
