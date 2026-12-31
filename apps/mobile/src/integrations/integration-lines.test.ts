import { serverRows } from "@repo/features/agent-servers-model";
import { CONNECTION_HEALTH, type ConnectionHealth } from "@repo/features/integration-health";
import { INTEGRATION_REFUSED } from "@repo/features/integration-settings-words";
import { SIGN_IN, type SignIn } from "@repo/features/integration-sign-in";
import {
  INTEGRATION_PROVIDER,
  INTEGRATION_STATUS,
  type IntegrationStatus,
} from "@repo/features/integration-wire";
import { expect, test } from "vitest";
import { appWords } from "./integration-lines.js";

const NOTION = INTEGRATION_PROVIDER.NOTION;

function notionWords(
  personal: IntegrationStatus,
  {
    health = { kind: CONNECTION_HEALTH.CHECKING },
    signIn,
    refused,
  }: {
    readonly health?: ConnectionHealth;
    readonly signIn?: SignIn;
    readonly refused?: string;
  } = {},
) {
  const accounts = [
    {
      provider: NOTION,
      connection: "notion",
      label: "Relay",
      status: INTEGRATION_STATUS.CONNECTED,
    },
    { provider: NOTION, connection: "notion-2", label: "Personal", status: personal },
  ];

  const statusOf = (server: string) =>
    accounts.find((account) => account.connection === server)?.status;

  const rows = serverRows({
    statusOf,
    healthOf: (server) => (server === "notion-2" ? health : { kind: CONNECTION_HEALTH.CHECKING }),
    signInOf: (server) => (server === "notion-2" ? signIn : undefined),
    accountsOf: (provider) => (provider === NOTION ? accounts : []),
    readFailed: false,
    disabled: [],
  }).filter((row) => row.provider === NOTION);

  return appWords(
    rows,
    { statusOf },
    new Map(refused === undefined ? [] : [["notion-2", refused]]),
  );
}

const HEALTHY_LINES = [{ text: "Relay and Personal" }];

test("an app's row names its accounts", () => {
  expect(notionWords(INTEGRATION_STATUS.CONNECTED)).toEqual({
    lines: HEALTHY_LINES,
    warning: undefined,
  });
});

test("an app only the workspace connected names the workspace's accounts", () => {
  expect(appWords([], { statusOf: () => undefined }, new Map(), ["Acme HQ"]).lines).toEqual([
    { text: "Acme HQ" },
  ]);
});

test("an app's row warns of one account's problem without writing it out", () => {
  expect(
    notionWords(INTEGRATION_STATUS.CONNECTED, { health: { kind: CONNECTION_HEALTH.FAILED } }),
  ).toEqual({ lines: HEALTHY_LINES, warning: "Personal: Couldn't load the tools." });

  expect(notionWords(INTEGRATION_STATUS.EXPIRED)).toEqual({
    lines: HEALTHY_LINES,
    warning: "Personal: Sign-in expired",
  });
});

test("an app's row warns of a refused act of one account", () => {
  const refused = INTEGRATION_REFUSED.DISCONNECT("Notion · Personal");

  expect(notionWords(INTEGRATION_STATUS.CONNECTED, { refused }).warning).toBe(refused);
});

test("an app's row says which account's sign-in did not finish", () => {
  expect(
    notionWords(INTEGRATION_STATUS.EXPIRED, { signIn: { kind: SIGN_IN.UNFINISHED, since: 0 } })
      .lines,
  ).toEqual([
    { text: "Relay and Personal" },
    { text: expect.stringMatching(/^Personal: Sign-in/) },
  ]);
});

test("an app's row warns of a failed sign-in to an account not connected yet", () => {
  expect(
    notionWords(INTEGRATION_STATUS.DISCONNECTED, { signIn: { kind: SIGN_IN.FAILED, since: 0 } }),
  ).toEqual({
    lines: [{ text: "Relay" }],
    warning: expect.stringMatching(/^Personal: /),
  });
});
