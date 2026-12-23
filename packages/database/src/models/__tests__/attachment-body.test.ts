import { CONVERSATION_MEDIA_TYPE } from "@repo/features/conversation-picture-wire";
import { describe, expect, it } from "vitest";
import { postableMedia } from "../attachment-body.js";

const ORIGINAL = { blobKey: "attachments/a", byteCount: 900 };
const PHONE = { blobKey: "attachments/a/phone", byteCount: 400 };

describe("postableMedia", () => {
  it.each([
    {
      media: "a WebM with a phone copy as that MP4",
      contentType: CONVERSATION_MEDIA_TYPE.WEBM,
      stored: { ...ORIGINAL, phone: PHONE },
      posted: { contentType: CONVERSATION_MEDIA_TYPE.MP4, ...PHONE },
    },
    {
      media: "a WebM without a phone copy as itself",
      contentType: CONVERSATION_MEDIA_TYPE.WEBM,
      stored: ORIGINAL,
      posted: { contentType: CONVERSATION_MEDIA_TYPE.WEBM, ...ORIGINAL },
    },
    {
      media: "an MP4 as itself",
      contentType: CONVERSATION_MEDIA_TYPE.MP4,
      stored: ORIGINAL,
      posted: { contentType: CONVERSATION_MEDIA_TYPE.MP4, ...ORIGINAL },
    },
    {
      media: "a still as itself",
      contentType: CONVERSATION_MEDIA_TYPE.PNG,
      stored: ORIGINAL,
      posted: { contentType: CONVERSATION_MEDIA_TYPE.PNG, ...ORIGINAL },
    },
  ])("posts $media", ({ contentType, stored, posted }) => {
    expect(postableMedia(contentType, stored)).toEqual(posted);
  });
});
