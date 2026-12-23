import { expect, it } from "vitest";
import { MERGE_ACTION, mergeRequestOf } from "./pull-request-model.js";
import { MERGE_METHOD, PULL_REQUEST_ACTION } from "./pull-request-write-wire.js";

const HEAD = "a".repeat(40);

it("sends a method with auto-merge, and none with merge when ready", () => {
  expect(mergeRequestOf(MERGE_ACTION.ENABLE_AUTO_MERGE, MERGE_METHOD.SQUASH, HEAD)).toEqual({
    words: "Enable auto-merge",
    request: {
      action: PULL_REQUEST_ACTION.ENABLE_AUTO_MERGE,
      method: MERGE_METHOD.SQUASH,
      headSha: HEAD,
    },
  });
  expect(mergeRequestOf(MERGE_ACTION.MERGE_WHEN_READY, MERGE_METHOD.SQUASH, HEAD)).toEqual({
    words: "Merge when ready",
    request: { action: PULL_REQUEST_ACTION.ENABLE_AUTO_MERGE, headSha: HEAD },
  });
});

it("bypasses the rules only for a bypass", () => {
  expect(mergeRequestOf(MERGE_ACTION.MERGE, MERGE_METHOD.SQUASH, HEAD)).toEqual({
    words: "Squash and merge",
    request: { action: PULL_REQUEST_ACTION.MERGE, method: MERGE_METHOD.SQUASH, headSha: HEAD },
  });
  expect(mergeRequestOf(MERGE_ACTION.BYPASS, MERGE_METHOD.SQUASH, HEAD)).toEqual({
    words: "Bypass rules and merge",
    request: {
      action: PULL_REQUEST_ACTION.MERGE,
      method: MERGE_METHOD.SQUASH,
      headSha: HEAD,
      bypass: true,
    },
  });
});

it("offers nothing where a needed method is missing", () => {
  expect(mergeRequestOf(MERGE_ACTION.MERGE, undefined, HEAD)).toBeUndefined();
  expect(mergeRequestOf(MERGE_ACTION.ENABLE_AUTO_MERGE, undefined, HEAD)).toBeUndefined();
  expect(mergeRequestOf(MERGE_ACTION.BYPASS, undefined, HEAD)).toBeUndefined();
  expect(mergeRequestOf(MERGE_ACTION.MERGE_WHEN_READY, undefined, HEAD)).toBeDefined();
});
