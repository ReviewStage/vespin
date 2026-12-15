import { describe, expect, it } from "vitest";
import {
  OPTION_MEDIA_KIND,
  optionMediaAddressWords,
  optionMediaCaption,
  optionMediaInfo,
} from "./inbox-option-media.js";
import { INBOX_OPTION_MEDIA } from "./inbox-wire.js";

const ATTACHMENT_ID = "00000000-0000-4000-8000-000000000001";
const PAGE_ID = "00000000-0000-4000-8000-000000000002";
const TASK_ID = "00000000-0000-4000-8000-000000000003";

describe("optionMediaAddressWords", () => {
  it("reads the host from a web address and keeps an unparseable address as-is", () => {
    expect(optionMediaAddressWords("https://docs.vespin.dev/guides/inbox?tab=1#top")).toBe(
      "docs.vespin.dev",
    );
    expect(optionMediaAddressWords("http://localhost:3000/preview")).toBe("localhost:3000");
    expect(optionMediaAddressWords("not a url")).toBe("not a url");
  });
});

describe("optionMediaCaption", () => {
  it("trims surrounding whitespace and falls back to the kind word when blank", () => {
    expect(optionMediaCaption(OPTION_MEDIA_KIND.PICTURE, "  Hero shot  ")).toBe("Hero shot");
    expect(optionMediaCaption(OPTION_MEDIA_KIND.PICTURE, "   ")).toBe("Picture");
    expect(optionMediaCaption(OPTION_MEDIA_KIND.RECORDING, undefined)).toBe("Recording");
    expect(optionMediaCaption(OPTION_MEDIA_KIND.PAGE, "\t\n")).toBe("Page");
    expect(optionMediaCaption(OPTION_MEDIA_KIND.LINK, "")).toBe("Link");
  });
});

describe("optionMediaInfo", () => {
  it("treats audio files as pictures with Picture as the fallback caption", () => {
    expect(
      optionMediaInfo({
        type: INBOX_OPTION_MEDIA.FILE,
        attachmentId: ATTACHMENT_ID,
        mediaType: "audio/mpeg",
      }),
    ).toEqual({
      kind: OPTION_MEDIA_KIND.PICTURE,
      caption: "Picture",
      givenCaption: undefined,
    });

    expect(
      optionMediaInfo({
        type: INBOX_OPTION_MEDIA.FILE,
        attachmentId: ATTACHMENT_ID,
        mediaType: "audio/wav",
        caption: "  Voice note  ",
      }),
    ).toEqual({
      kind: OPTION_MEDIA_KIND.PICTURE,
      caption: "Voice note",
      givenCaption: "Voice note",
    });
  });

  it("classifies video as recording and trims or falls back on file captions", () => {
    expect(
      optionMediaInfo({
        type: INBOX_OPTION_MEDIA.FILE,
        attachmentId: ATTACHMENT_ID,
        mediaType: "video/mp4",
        caption: "   ",
      }),
    ).toEqual({
      kind: OPTION_MEDIA_KIND.RECORDING,
      caption: "Recording",
      givenCaption: undefined,
    });

    expect(
      optionMediaInfo({
        type: INBOX_OPTION_MEDIA.FILE,
        attachmentId: ATTACHMENT_ID,
        mediaType: "image/png",
        caption: "  Before  ",
      }),
    ).toEqual({
      kind: OPTION_MEDIA_KIND.PICTURE,
      caption: "Before",
      givenCaption: "Before",
    });
  });

  it("uses addressWords for links without a filled label", () => {
    expect(
      optionMediaInfo({
        type: INBOX_OPTION_MEDIA.LINK,
        url: "https://example.com/specs/v2",
      }),
    ).toEqual({
      kind: OPTION_MEDIA_KIND.LINK,
      caption: "example.com",
      givenCaption: undefined,
    });

    expect(
      optionMediaInfo({
        type: INBOX_OPTION_MEDIA.LINK,
        url: "https://example.com/specs/v2",
        label: "   ",
      }),
    ).toEqual({
      kind: OPTION_MEDIA_KIND.LINK,
      caption: "example.com",
      givenCaption: undefined,
    });

    expect(
      optionMediaInfo({
        type: INBOX_OPTION_MEDIA.LINK,
        url: "https://example.com/specs/v2",
        label: "  Design spec  ",
      }),
    ).toEqual({
      kind: OPTION_MEDIA_KIND.LINK,
      caption: "Design spec",
      givenCaption: "Design spec",
    });
  });

  it("trims page titles and falls back to Page when blank", () => {
    expect(
      optionMediaInfo({
        type: INBOX_OPTION_MEDIA.PAGE,
        pageId: PAGE_ID,
        version: 1,
        title: "  Rollout plan  ",
        place: { taskId: TASK_ID },
      }),
    ).toEqual({
      kind: OPTION_MEDIA_KIND.PAGE,
      caption: "Rollout plan",
      givenCaption: "Rollout plan",
    });

    expect(
      optionMediaInfo({
        type: INBOX_OPTION_MEDIA.PAGE,
        pageId: PAGE_ID,
        version: 1,
        title: "   ",
        place: { taskId: TASK_ID },
      }),
    ).toEqual({
      kind: OPTION_MEDIA_KIND.PAGE,
      caption: "Page",
      givenCaption: undefined,
    });
  });
});
