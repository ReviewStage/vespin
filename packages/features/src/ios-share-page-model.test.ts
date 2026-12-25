import { expect, it } from "vitest";
import { sharePickedOf } from "./ios-share-page-model.js";
import { SHARE_DESTINATION_KIND } from "./ios-share-wire.js";

it("shows a thread only while the Manager it belongs to is the one picked", () => {
  const chief = { id: "m-chief", kind: SHARE_DESTINATION_KIND.MANAGER };
  const release = { id: "m-release", kind: SHARE_DESTINATION_KIND.MANAGER };
  const open = { to: "m-chief", root: "root-1" };

  expect(sharePickedOf(chief, open)).toEqual({ ...chief, thread: "root-1" });
  expect(sharePickedOf(chief, undefined)).toEqual(chief);
  expect(sharePickedOf(release, open)).toEqual(release);
  expect(sharePickedOf(undefined, open)).toBeUndefined();
});
