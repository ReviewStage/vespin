import { describe, expect, it } from "vitest";
import {
  CONNECTION_PREVIEW_PROVIDER,
  EMBED_SITE,
  LINK_PREVIEW_SOURCE,
  linkPreviewRouteOf,
} from "./link-preview-route.js";

describe("linkPreviewRouteOf", () => {
  it("previews an X post and a YouTube video from their public embeds", () => {
    expect(linkPreviewRouteOf("https://x.com/relayhq/status/1867001234567890123")).toEqual({
      source: LINK_PREVIEW_SOURCE.EMBED,
      site: EMBED_SITE.X,
    });

    expect(linkPreviewRouteOf("https://youtu.be/dQw4w9WgXcQ")).toEqual({
      source: LINK_PREVIEW_SOURCE.EMBED,
      site: EMBED_SITE.YOUTUBE,
    });

    expect(linkPreviewRouteOf("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42")).toEqual({
      source: LINK_PREVIEW_SOURCE.EMBED,
      site: EMBED_SITE.YOUTUBE,
    });
  });

  it("reads a Linear issue and a Notion page through the member's connection", () => {
    expect(
      linkPreviewRouteOf("https://linear.app/ada/issue/rel-42/invite-a-teammate-by-email"),
    ).toEqual({
      source: LINK_PREVIEW_SOURCE.CONNECTION,
      provider: CONNECTION_PREVIEW_PROVIDER.LINEAR,
      ref: "REL-42",
      home: "ada",
    });

    expect(
      linkPreviewRouteOf("https://www.notion.so/ada/Launch-plan-368af88350a380f2acedc56d76e57c98"),
    ).toEqual({
      source: LINK_PREVIEW_SOURCE.CONNECTION,
      provider: CONNECTION_PREVIEW_PROVIDER.NOTION,
      ref: "368af883-50a3-80f2-aced-c56d76e57c98",
    });
  });

  it("leaves pages with nothing reliable to read on the plain card", () => {
    for (const href of [
      "https://x.com/relayhq",
      "https://www.youtube.com/@relayhq",
      "https://linear.app/ada/project/invites-1a2b3c",
      "https://www.notion.so/ada",
      "https://us.posthog.com/project/1/insights/abc",
      "https://docs.google.com/document/d/1abc/edit",
      "http://x.com/relayhq/status/1867001234567890123",
    ]) {
      expect(linkPreviewRouteOf(href)).toBeUndefined();
    }
  });
});
