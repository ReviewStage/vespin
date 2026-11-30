import assert from "node:assert/strict";
import { NO_EXPERIMENTS } from "@repo/settings";
import { SETTINGS_VIEW } from "@repo/settings/settings-views";
import { test } from "vitest";
import { inboxRouteStands, settingsSubRouteStands, workspaceRouteStands } from "./route-gates.js";

/**
 * route-gates.test.ts -- a workspace's place waits on the reader's workspaces
 * while they are unread, as a reloaded address's does, rather than giving way
 * for good before the read answers.
 */

test("a workspace's place stands while the reader's workspaces are unread, under a former slug of theirs, and gives way under one they are not in", () => {
  const unread = {
    admin: false,
    experiments: NO_EXPERIMENTS,
    experimentsRead: true,
    workspaces: [],
    listed: undefined,
    inbox: true,
  };

  const read = {
    ...unread,
    workspaces: [{ id: "workspace-acme", slug: "acme", formerSlugs: ["acme-old"] }],
  };

  assert.equal(workspaceRouteStands("left", unread), true);
  assert.equal(workspaceRouteStands("acme-old", read), true);
  assert.equal(workspaceRouteStands("left", read), false);
});

test("the Inbox stands under the reader's workspace only while the account keeps one", () => {
  const access = {
    admin: false,
    experiments: NO_EXPERIMENTS,
    experimentsRead: true,
    workspaces: [{ id: "workspace-acme", slug: "acme" }],
    listed: "acme",
    inbox: true,
  };

  assert.equal(inboxRouteStands("acme", access), true);
  assert.equal(inboxRouteStands("acme", { ...access, inbox: false }), false);
});

test("a page of a Settings page's own stands only under the page that holds it", () => {
  assert.equal(settingsSubRouteStands(SETTINGS_VIEW.WORKSPACE, "github"), true);
  assert.equal(settingsSubRouteStands(SETTINGS_VIEW.WORKSPACE, "linear"), false);
  assert.equal(settingsSubRouteStands(SETTINGS_VIEW.INTEGRATIONS, "linear"), true);
  assert.equal(settingsSubRouteStands(SETTINGS_VIEW.AGENTS, "github"), false);
});
