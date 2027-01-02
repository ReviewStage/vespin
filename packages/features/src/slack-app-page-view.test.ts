import { expect, it } from "vitest";
import { slackManagerGroups } from "./slack-app-page-view.js";
import { SLACK_MANAGER_APP_ROW_STATE, type SlackManagerAppRow } from "./slack-manager-app-wire.js";

const INSTALLED: SlackManagerAppRow = {
  agentId: "installed",
  title: null,
  state: SLACK_MANAGER_APP_ROW_STATE.INSTALLED,
};

const UNMADE: SlackManagerAppRow = {
  agentId: "unmade",
  title: null,
  state: SLACK_MANAGER_APP_ROW_STATE.NONE,
};

it("asks for tokens when a Manager with no Slack app waits on them, and keeps that Manager out of the list", () => {
  const groups = slackManagerGroups([INSTALLED, UNMADE], {
    botConnected: true,
    tokensMissing: true,
  });

  expect(groups).toEqual({ inSlack: [INSTALLED], notInSlack: [], asksTokens: true });
});

it("asks for tokens after a token failure though every Manager is in Slack", () => {
  const standing = { botConnected: true, tokensMissing: false };

  expect(slackManagerGroups([INSTALLED], standing).asksTokens).toBe(false);
  expect(slackManagerGroups([INSTALLED], { ...standing, tokensFailed: true }).asksTokens).toBe(
    true,
  );
});

it("keeps a Manager with no Slack app listed once the bot is disconnected, and asks for no tokens", () => {
  const groups = slackManagerGroups([UNMADE], {
    botConnected: false,
    tokensMissing: true,
    tokensFailed: true,
  });

  expect(groups).toEqual({ inSlack: [], notInSlack: [UNMADE], asksTokens: false });
});
