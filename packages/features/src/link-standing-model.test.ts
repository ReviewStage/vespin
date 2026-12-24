import { expect, test } from "vitest";
import { standingsWorkspaceId } from "./link-standing-model.js";

const workspace = (id: string, active: boolean) => ({
  id,
  github: { login: id, active },
});

const CHOSEN = workspace("chosen", true);
const OTHER = workspace("other", true);
const LISTED = [CHOSEN, OTHER, workspace("disconnected", false)];

test("a chip's status is read through its screen's workspace, and through none until that is known", () => {
  expect(standingsWorkspaceId(LISTED, { id: "other" }, CHOSEN)).toBe("other");
  expect(standingsWorkspaceId(LISTED, { id: undefined }, CHOSEN)).toBeUndefined();
  expect(standingsWorkspaceId(LISTED, { id: "disconnected" }, CHOSEN)).toBeUndefined();
  expect(standingsWorkspaceId(LISTED, undefined, CHOSEN)).toBe("chosen");
});
