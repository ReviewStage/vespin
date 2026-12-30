import { expect, test } from "vitest";
import {
  slackInstalledHandleWords,
  slackManagerAppRenameRefusal,
  slackManagerAppStandingOf,
  slackTokenFailureOf,
} from "./slack-manager-app-view.js";
import {
  SLACK_MANAGER_APP_FAILURE,
  SLACK_MANAGER_APP_ROW_STATE,
} from "./slack-manager-app-wire.js";

test("a rename is refused in the words its answer calls for, and a taken one in none", () => {
  expect(slackManagerAppRenameRefusal({ handle: "Ship captain" })).toBeUndefined();

  expect(slackManagerAppRenameRefusal({ handle: null, clashingChannel: "releases" })).toBe(
    "#releases already has this name, and the app's username would block it. Pick another handle.",
  );

  expect(
    slackManagerAppRenameRefusal({
      handle: null,
      failure: SLACK_MANAGER_APP_FAILURE.NAME_REFUSED,
    }),
  ).toBe("Slack doesn't allow this name. Try another.");

  expect(
    slackManagerAppRenameRefusal({
      handle: null,
      failure: SLACK_MANAGER_APP_FAILURE.TOKEN_MISSING,
    }),
  ).toBe("Add your Slack app configuration tokens, then try again.");

  for (const unexplained of [{ handle: null }, { failure: "unanswered" }]) {
    expect(slackManagerAppRenameRefusal(unexplained)).toBe(
      "This manager's Slack app couldn't be renamed. Try again.",
    );
  }
});

test("only a missing or refused token sends the member to their Slack tokens", () => {
  const { TOKEN_MISSING, TOKEN_REFUSED, SLACK_REFUSED, SLACK_UNANSWERED } =
    SLACK_MANAGER_APP_FAILURE;

  const sent = [TOKEN_MISSING, TOKEN_REFUSED, SLACK_REFUSED, SLACK_UNANSWERED].filter(
    (failure) => slackTokenFailureOf({ failure }) !== undefined,
  );

  expect(sent).toEqual([TOKEN_MISSING, TOKEN_REFUSED]);
});

test("only an installed app with a handle is named by it", () => {
  const { NONE, CREATED, INSTALLED } = SLACK_MANAGER_APP_ROW_STATE;
  const handle = "Release bot";

  expect(slackInstalledHandleWords({ state: INSTALLED, handle })).toBe("@Release bot");
  expect(slackInstalledHandleWords({ state: INSTALLED })).toBeUndefined();
  expect(slackInstalledHandleWords({ state: CREATED, handle })).toBeUndefined();
  expect(slackInstalledHandleWords({ state: NONE })).toBeUndefined();
});

test("a Manager's standing is its own row, and none where the read failed", () => {
  const row = {
    agentId: "81e2a425-6d3f-4a07-92df-9eafb0c1d2e8",
    title: "Release manager",
    state: SLACK_MANAGER_APP_ROW_STATE.INSTALLED,
    handle: "Release bot",
  };

  expect(slackManagerAppStandingOf({ managers: [row] }, row.agentId)).toEqual(row);
  expect(slackManagerAppStandingOf({ managers: [row] }, "another")).toBeUndefined();
  expect(slackManagerAppStandingOf({ failure: "unanswered" }, row.agentId)).toBeUndefined();
});
