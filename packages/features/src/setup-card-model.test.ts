import { describe, expect, it } from "vitest";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_REPLY,
  type InboxReplyKind,
  SETUP_CARD,
} from "./inbox-wire.js";
import {
  INTEGRATION_PROVIDER,
  INTEGRATION_STATUS,
  type IntegrationAccount,
} from "./integration-wire.js";
import {
  type InboxSetupReadAsk,
  SETUP_ACT,
  SETUP_NAMED,
  type SetupAct,
  setupAskCard,
  setupConnectedAccount,
  setupConnectedAccountName,
  setupResultCard,
} from "./setup-card-model.js";
import { SETUP_RESULT } from "./tool-call-model.js";
import { WORKSPACE_SETUP_KEY } from "./workspace-setup-wire.js";

function ask(card: InboxSetupReadAsk["card"], key: string, title: string, answered: boolean) {
  return {
    type: INBOX_ASK.SETUP,
    card,
    key,
    title,
    ...(card === SETUP_CARD.CONFIRM ? { change: { from: 2, to: 8 } } : undefined),
    status: answered ? INBOX_ASK_STATUS.ANSWERED : INBOX_ASK_STATUS.OPEN,
  } as const;
}

describe("setupAskCard", () => {
  it.each<{
    name: string;
    card: InboxSetupReadAsk["card"];
    key: string;
    title: string;
    reply: InboxReplyKind | undefined;
    shows: {
      title: string;
      account?: string;
      act?: SetupAct;
      quiet: boolean;
      dismissable: boolean;
      gear?: boolean;
    };
  }>([
    {
      name: "a waiting connect offers Connect and Not now",
      card: SETUP_CARD.CONNECT,
      key: "gmail",
      title: "Connect Gmail",
      reply: undefined,
      shows: { title: "Connect Gmail", act: SETUP_ACT.CONNECT, quiet: false, dismissable: true },
    },
    {
      name: "a connected card names the account and offers nothing",
      card: SETUP_CARD.CONNECT,
      key: "gmail",
      title: "Connect Gmail",
      reply: INBOX_REPLY.DONE,
      shows: {
        title: "Gmail connected",
        account: "ada@example.com",
        quiet: false,
        dismissable: false,
      },
    },
    {
      name: "a dismissed connect keeps a quiet Connect",
      card: SETUP_CARD.CONNECT,
      key: "linear",
      title: "Connect Linear",
      reply: INBOX_REPLY.DECLINED,
      shows: { title: "Not now: Linear", act: SETUP_ACT.CONNECT, quiet: true, dismissable: false },
    },
    {
      name: "an applied confirm names the new value",
      card: SETUP_CARD.CONFIRM,
      key: "environment-sandbox",
      title: "Sandbox size",
      reply: INBOX_REPLY.APPROVED,
      shows: { title: "Sandbox size set to 8", quiet: false, dismissable: false },
    },
    {
      name: "a waiting confirm whose key names a verb offers that verb, not Change",
      card: SETUP_CARD.CONFIRM,
      key: "skill-install-personal",
      title: "release-notes",
      reply: undefined,
      shows: {
        title: "Install release-notes",
        act: SETUP_ACT.INSTALL,
        quiet: false,
        dismissable: true,
      },
    },
    {
      name: "an applied confirm whose key names a verb says it was done",
      card: SETUP_CARD.CONFIRM,
      key: "skill-remove",
      title: "release-notes",
      reply: INBOX_REPLY.APPROVED,
      shows: { title: "release-notes removed", quiet: false, dismissable: false },
    },
    {
      name: "a waiting hand-off opens Settings from its act alone, with no gear beside it",
      card: SETUP_CARD.HAND_OFF,
      key: "api-key-openai",
      title: "Add your OpenAI key",
      reply: undefined,
      shows: {
        title: "Add your OpenAI key",
        act: SETUP_ACT.OPEN_SETTINGS,
        quiet: false,
        dismissable: true,
        gear: false,
      },
    },
  ])("$name", ({ card, key, title, reply, shows }) => {
    const drawn = setupAskCard(ask(card, key, title, reply !== undefined), reply, {
      account: "ada@example.com",
    });

    expect({
      title: drawn.title,
      account: drawn.account,
      act: drawn.act,
      quiet: drawn.quiet,
      dismissable: drawn.dismissable,
      gear: drawn.gear,
    }).toEqual({ account: undefined, act: undefined, gear: true, ...shows });
  });
});

describe("setupResultCard", () => {
  it("offers Undo on a Done card and words the change with the given labels", () => {
    const drawn = setupResultCard(
      {
        kind: SETUP_RESULT.DONE,
        key: "soundWhen",
        title: "Play a sound",
        change: { from: "off", to: "always" },
      },
      { valueLabel: (_, value) => (value === "off" ? "Off" : "Always") },
    );

    expect([drawn.title, drawn.detail, drawn.act]).toEqual([
      "Play a sound: Always",
      "Was Off",
      SETUP_ACT.UNDO,
    ]);
  });
});

describe("a card that names someone or something", () => {
  it("carries the name and id for its chip, and a done repository reads as a sentence", () => {
    const removing = setupAskCard(
      {
        type: INBOX_ASK.SETUP,
        card: SETUP_CARD.CONFIRM,
        key: WORKSPACE_SETUP_KEY.MEMBER_REMOVE,
        title: "Grace Hopper",
        change: { from: "member", to: "removed" },
        subject: "user-grace",
        status: INBOX_ASK_STATUS.OPEN,
      },
      undefined,
    );

    const pinned = setupResultCard({
      kind: SETUP_RESULT.DONE,
      key: WORKSPACE_SETUP_KEY.REPOSITORY_PIN,
      title: "acme/storefront",
      subject: "acme/storefront",
      change: { from: "not pinned", to: "pinned" },
    });

    expect([removing.title, removing.named, pinned.title, pinned.named]).toEqual([
      "Remove Grace Hopper",
      { kind: SETUP_NAMED.PERSON, id: "user-grace", name: "Grace Hopper" },
      "acme/storefront pinned",
      { kind: SETUP_NAMED.REPOSITORY, id: "acme/storefront", name: "acme/storefront" },
    ]);
  });
});

describe("setupConnectedAccountName", () => {
  it("picks the first connected account and returns its raw label without an Account N fallback", () => {
    const accounts: readonly IntegrationAccount[] = [
      {
        provider: INTEGRATION_PROVIDER.GMAIL,
        connection: "gmail",
        label: "offline@example.com",
        status: INTEGRATION_STATUS.DISCONNECTED,
      },
      {
        provider: INTEGRATION_PROVIDER.GMAIL,
        connection: "gmail-2",
        label: "first@example.com",
        status: INTEGRATION_STATUS.CONNECTED,
      },
      {
        provider: INTEGRATION_PROVIDER.GMAIL,
        connection: "gmail-3",
        label: "second@example.com",
        status: INTEGRATION_STATUS.CONNECTED,
      },
    ];

    expect(setupConnectedAccount(accounts)?.connection).toBe("gmail-2");
    expect(setupConnectedAccountName(accounts)).toBe("first@example.com");

    const unlabeled: readonly IntegrationAccount[] = [
      {
        provider: INTEGRATION_PROVIDER.GMAIL,
        connection: "gmail",
        status: INTEGRATION_STATUS.CONNECTED,
      },
      {
        provider: INTEGRATION_PROVIDER.GMAIL,
        connection: "gmail-2",
        label: "second@example.com",
        status: INTEGRATION_STATUS.CONNECTED,
      },
    ];

    expect(setupConnectedAccount(unlabeled)?.connection).toBe("gmail");
    expect(setupConnectedAccountName(unlabeled)).toBeUndefined();
    expect(setupConnectedAccountName([])).toBeUndefined();
  });
});
