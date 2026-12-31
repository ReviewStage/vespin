import { inboxAttachmentAddress } from "@repo/features/inbox-attachment-link";
import { INBOX_MESSAGE_AUTHOR, type InboxMessage } from "@repo/features/inbox-wire";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { expect, test } from "vitest";
import { itemThreadMedia } from "./thread-gallery-media.js";

const ITEM = { id: "f1b2c3d4-0000-4000-8000-000000000001" };
const AGENT = "f1b2c3d4-0000-4000-8000-000000000005";
const INLINE = "f1b2c3d4-0000-4000-8000-000000000002";
const NAMED = "f1b2c3d4-0000-4000-8000-000000000003";
const read = () => Promise.resolve({ contentType: "image/png", base64: "" } as const);

const drawn = `![Header](${inboxAttachmentAddress({ kind: LINK_DESTINATION.INBOX_ITEM, agentId: AGENT, itemId: ITEM.id }, INLINE, "acme")})`;

function sent(text: string, ids: readonly string[]): InboxMessage {
  return {
    id: "f1b2c3d4-0000-4000-8000-000000000004",
    author: INBOX_MESSAGE_AUTHOR.MEMBER,
    text,
    files: ids.map((attachmentId) => ({
      attachmentId,
      name: attachmentId === NAMED ? "Picture 1" : "header.png",
      mediaType: "image/png",
    })),
    createdAt: 1,
  };
}

test.each([
  [`${drawn} then [Picture 1]`, [INLINE, NAMED]],
  [`[Picture 1] then ${drawn}`, [NAMED, INLINE]],
])("a member's named and inline pictures stand in the order of their words: %s", (text, order) => {
  const media = itemThreadMedia(ITEM, [sent(text, [INLINE, NAMED])], read);

  expect(media.map(({ id }) => id)).toEqual(order);
});

test("a picture in the words stands in the gallery where its message lists no file for it", () => {
  const media = itemThreadMedia(ITEM, [sent(drawn, [])], read);

  expect(media.map(({ id, file }) => [id, file.name])).toEqual([[INLINE, "Header"]]);
});
