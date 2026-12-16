import { describe, expect, it } from "vitest";
import { CONNECTION_PREVIEW_PROVIDER, linkPreviewRouteOf } from "./link-preview-route.js";

describe("linkPreviewRouteOf", () => {
  it("reads a Linear issue and a Notion page through the member's connection", () => {
    expect(
      linkPreviewRouteOf("https://linear.app/ada/issue/rel-42/invite-a-teammate-by-email"),
    ).toEqual({
      provider: CONNECTION_PREVIEW_PROVIDER.LINEAR,
      ref: "REL-42",
      home: "ada",
    });

    expect(
      linkPreviewRouteOf("https://www.notion.so/ada/Launch-plan-368af88350a380f2acedc56d76e57c98"),
    ).toEqual({
      provider: CONNECTION_PREVIEW_PROVIDER.NOTION,
      ref: "368af883-50a3-80f2-aced-c56d76e57c98",
    });
  });

  it("leaves pages with nothing reliable to read on the plain card", () => {
    for (const href of [
      "https://x.com/relayhq/status/1867001234567890123",
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      "https://linear.app/ada/project/invites-1a2b3c",
      "https://www.notion.so/ada",
      "https://us.posthog.com/project/1/insights/abc",
      "https://docs.google.com/document/d/1abc/edit",
      "http://linear.app/ada/issue/REL-42",
    ]) {
      expect(linkPreviewRouteOf(href)).toBeUndefined();
    }
  });
});
