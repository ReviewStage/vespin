import { expect, test } from "vitest";
import { attachmentBlobPath } from "./attachment-blob-paths.js";

const ID = "0b6f9f0e-5a3c-4f7e-9d2a-1c8e4b7a6d10";

test("refuses an id that would name an object outside the attachment's own", () => {
  expect(() => attachmentBlobPath(`${ID}/../other`)).toThrow();
});
