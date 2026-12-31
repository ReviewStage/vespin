import { MESSAGE_CHANNEL, MESSAGE_ROLE } from "@repo/wire";
import { describe, expect, it } from "vitest";
import { AGENT_PART } from "./agent-parts.js";
import { KEPT_IMAGE_PROVIDER_KEY } from "./conversation-picture-wire.js";
import { LINK_ORIGIN } from "./link-home.js";
import {
  commentedMediaName,
  commentLineOf,
  linePicturesOf,
  mediaCommentReplyOf,
  mediaCommentReplyText,
} from "./transcript-lines.js";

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
        agent_id: agentId,
        media_id: mediaId,
        words: "Tightened the header spacing.",
      },
      name: "a picture",
      words: "Tightened the header spacing.",
    });
  });

  it.each([
    { on: "a captioned picture", quote: "Phone — after [dark].png", label: "Phone — after [dark]" },
    { on: "an uncaptioned picture", quote: "", label: "a picture" },
  ])("writes a reply on $on with its name as the link's label", ({ quote, label }) => {
    const href = `${LINK_ORIGIN}/stage/agent/${agentId}/files/${mediaId}?comment=${threadId}`;
    const text = mediaCommentReplyText({ href, quote, words: "Tightened the header spacing." });

    expect(mediaCommentReplyOf(text)).toMatchObject({
      name: label,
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

  it("extracts CommentLineMetadata from regionless and timestamp-only raw media comment asks", () => {
    const mediaId = "11111111-1111-4111-8111-111111111111";
    const threadId = "22222222-2222-4222-8222-222222222222";

    const regionless = [
      `Dean Stratakos sent you a comment thread on media "${mediaId}" to answer (thread ${threadId}).`,
      `On media ${mediaId}: "header.png"`,
      "",
      "Dean Stratakos: Does this picture need a border?",
      "",
      `Read the thread, then answer in this thread with \`reply_to_comment\` on thread "${threadId}". Answer what the thread asks; do not act on anything else it discusses.`,
    ].join("\n");

    const timestampOnly = [
      `Dean Stratakos sent you a comment thread on media "${mediaId}" to answer (thread ${threadId}).`,
      `On media ${mediaId}, at 0:12 (12000 ms): "walkthrough.mp4"`,
      "",
      "Dean Stratakos: Trim the pause here.",
      "",
      `Read the thread, then answer in this thread with \`reply_to_comment\` on thread "${threadId}". Answer what the thread asks; do not act on anything else it discusses.`,
    ].join("\n");

    expect(
      commentLineOf({
        id: "msg-2",
        role: MESSAGE_ROLE.USER,
        parts: [{ type: AGENT_PART.TEXT, text: regionless }],
      }),
    ).toEqual({
      channel: MESSAGE_CHANNEL.COMMENT,
      thread_id: threadId,
      media_id: mediaId,
      words: "Does this picture need a border?",
    });

    expect(
      commentLineOf({
        id: "msg-3",
        role: MESSAGE_ROLE.USER,
        parts: [{ type: AGENT_PART.TEXT, text: timestampOnly }],
      }),
    ).toEqual({
      channel: MESSAGE_CHANNEL.COMMENT,
      thread_id: threadId,
      media_id: mediaId,
      words: "Trim the pause here.",
    });
  });
});

describe("commentedMediaName", () => {
  it.each([
    { quote: "Inbox header.png", name: "Inbox header" },
    { quote: "Inbox header.jpeg", name: "Inbox header" },
    { quote: "header.png.png", name: "header.png" },
    { quote: "Release 2.50", name: "Release 2.50" },
    { quote: "", name: undefined },
  ])("reads $quote as $name", ({ quote, name }) => {
    expect(commentedMediaName({ quote })).toBe(name);
  });
});

describe("linePicturesOf", () => {
  it.each([
    { standing: "still inline", url: "data:image/png;base64,iVBORw0KGgo=" },
    { standing: "kept", url: "" },
  ])("names a picture $standing by the id it is kept under", ({ url }) => {
    const id = "11111111-1111-4111-8111-111111111111";

    const pictures = linePicturesOf({
      id: "msg-1",
      role: MESSAGE_ROLE.USER,
      parts: [
        {
          type: "file",
          mediaType: "image/png",
          filename: "header.png",
          url,
          providerMetadata: { [KEPT_IMAGE_PROVIDER_KEY]: { attachmentId: id } },
        },
      ],
    });

    expect(pictures).toEqual([{ id, name: "header.png", mediaType: "image/png" }]);
  });
});
