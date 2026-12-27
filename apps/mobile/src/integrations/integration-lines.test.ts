import { serverRows } from "@repo/features/agent-servers-model";
import { CONNECTION_HEALTH } from "@repo/features/integration-health";
import { INTEGRATION_REFUSED } from "@repo/features/integration-settings-words";
import { SIGN_IN, type SignIn } from "@repo/features/integration-sign-in";
import {
  INTEGRATION_PROVIDER,
  INTEGRATION_STATUS,
  type IntegrationStatus,
} from "@repo/features/integration-wire";
import { expect, test } from "vitest";
import { appLines } from "./integration-lines.js";

const NOTION = INTEGRATION_PROVIDER.NOTION;

function notionLines(
  personal: IntegrationStatus,
  { signIn, refused }: { readonly signIn?: SignIn; readonly refused?: string } = {},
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
    healthOf: () => ({ kind: CONNECTION_HEALTH.CHECKING }),
    signInOf: (server) => (server === "notion-2" ? signIn : undefined),
    accountsOf: (provider) => (provider === NOTION ? accounts : []),
    readFailed: false,
    disabled: [],
  }).filter((row) => row.provider === NOTION);

  return appLines(
    NOTION,
    rows,
    { statusOf },
    new Map(refused === undefined ? [] : [["notion-2", refused]]),
  );
}

test("an app's row names its accounts and says what the app is for", () => {
  expect(notionLines(INTEGRATION_STATUS.CONNECTED)).toEqual([
    { text: "Relay and Personal" },
    { text: "Pages, databases, and comments" },
  ]);
});

test("an app's row keeps a refused act of one account", () => {
  const refused = INTEGRATION_REFUSED.DISCONNECT("Notion · Personal");

  expect(notionLines(INTEGRATION_STATUS.CONNECTED, { refused })).toContainEqual({
    text: refused,
    problem: true,
  });
});

test("an app's row says which account's sign-in did not finish", () => {
  expect(
    notionLines(INTEGRATION_STATUS.EXPIRED, { signIn: { kind: SIGN_IN.UNFINISHED, since: 0 } }),
  ).toEqual([
    { text: "Relay and Personal" },
    { text: expect.stringMatching(/^Personal: Sign-in/) },
  ]);
});
