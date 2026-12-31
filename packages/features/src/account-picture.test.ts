import { expect, test } from "vitest";
import { pinnedPictureUrl } from "./account-picture.js";

test("only an https address on a known host is a pinned picture", () => {
  const avatar = "https://avatars.githubusercontent.com/u/1?v=4";

  expect(pinnedPictureUrl(avatar)).toBe(avatar);
  expect(pinnedPictureUrl(` ${avatar.replace("https", "HTTPS")}`)).toBe(avatar);
  expect(pinnedPictureUrl(avatar.replace("https", "http"))).toBeUndefined();
  expect(pinnedPictureUrl("https://example.com/u/1")).toBeUndefined();
  expect(pinnedPictureUrl("data:image/png;base64,AAAA")).toBeUndefined();
  expect(pinnedPictureUrl("https://")).toBeUndefined();
  expect(pinnedPictureUrl(null)).toBeUndefined();
});
