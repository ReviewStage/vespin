import type { InboxFields } from "@repo/features/inbox-digest";
import { INBOX_STATUS, INBOX_WIRE_VERSION } from "@repo/features/inbox-wire";
import { SKILL_SETUP_KEY } from "@repo/features/installed-skill-wire";
import { WORKSPACE_SETUP_KEY } from "@repo/features/workspace-setup-wire";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { expect, test } from "vitest";
import { SETTINGS_SEARCH_ROW } from "./settings-anchors.js";
import { pressesSetup } from "./setup-reach.js";

const { OWNER, ADMIN, MEMBER } = WORKSPACE_ROLE;

const ITEM: InboxFields = {
  id: "item",
  agentId: "agent",
  key: "card",
  revision: 1,
  version: INBOX_WIRE_VERSION,
  title: "Card",
  needsReply: false,
  status: INBOX_STATUS.OPEN,
  waitsOn: { userId: "user-ada", name: "Ada" },
  postedAt: 1,
  updatedAt: 1,
};

test.each([
  { key: SKILL_SETUP_KEY.INSTALL_WORKSPACE, change: { from: "", to: "npx" }, by: [OWNER, ADMIN] },
  { key: SETTINGS_SEARCH_ROW.WORKSPACE_RENAME, change: { from: "a", to: "b" }, by: [OWNER, ADMIN] },
  { key: WORKSPACE_SETUP_KEY.INVITE, change: { from: "", to: MEMBER }, by: [OWNER, ADMIN] },
  { key: WORKSPACE_SETUP_KEY.INVITE, change: { from: "", to: ADMIN }, by: [OWNER] },
  { key: WORKSPACE_SETUP_KEY.MEMBER_REMOVE, change: { from: MEMBER, to: "" }, by: [OWNER, ADMIN] },
  { key: WORKSPACE_SETUP_KEY.MEMBER_REMOVE, change: { from: ADMIN, to: "" }, by: [OWNER] },
  { key: WORKSPACE_SETUP_KEY.MEMBER_ROLE, change: { from: MEMBER, to: ADMIN }, by: [OWNER] },
  { key: SKILL_SETUP_KEY.INSTALL_PERSONAL, change: { from: "", to: "npx" }, by: [] },
  { key: WORKSPACE_SETUP_KEY.MCP_SERVER_DELETE, change: { from: "a", to: "" }, by: [] },
  { key: "gmail", change: undefined, by: [] },
])("a teammate's $key card is pressed by $by, and by its addressee", ({ key, change, by }) => {
  const presses = (userId: string, role: typeof OWNER | typeof ADMIN | typeof MEMBER | undefined) =>
    pressesSetup(
      ITEM,
      { key, ...(change === undefined ? undefined : { change }) },
      { userId, role },
    );

  expect([OWNER, ADMIN, MEMBER].filter((role) => presses("user-grace", role))).toEqual(by);
  expect(presses("user-grace", undefined)).toBe(false);
  expect(presses("user-ada", MEMBER)).toBe(true);
});
