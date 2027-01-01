import { describe, expect, it } from "vitest";
import { AGENT_MACHINE } from "./agent-wire.js";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_REPLY,
  type InboxReplyKind,
  SETUP_CARD,
} from "./inbox-wire.js";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "./manager-face.js";
import {
  type InboxSetupReadAsk,
  SETUP_ACT,
  SETUP_NAMED,
  type SetupAct,
  setupActPrimary,
  setupAnsweredWords,
  setupAskCard,
  setupManagerFace,
  setupManagerId,
  setupManagerLock,
  setupResultCard,
} from "./setup-card-model.js";
import { PROPOSAL_SETUP_KEY, SETUP_PROPOSAL_KIND } from "./setup-proposal-wire.js";
import { SETUP_RESULT } from "./tool-call-model.js";
import { WORKSPACE_SETUP_KEY } from "./workspace-setup-wire.js";

const PINNED_INSTALL =
  "npx skills add https://github.com/acme/skills/tree/134446d363ee4c24878f6b605f47174508aef036 --skill release-notes --skill changelog --skill changelog";

function changeOf(key: string) {
  return key === "skill-install-personal" ? { from: "", to: PINNED_INSTALL } : { from: 2, to: 8 };
}

function ask(card: InboxSetupReadAsk["card"], key: string, title: string, answered: boolean) {
  return {
    type: INBOX_ASK.SETUP,
    card,
    key,
    title,
    ...(card === SETUP_CARD.CONFIRM ? { change: changeOf(key) } : undefined),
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
      shows: { title: "Removed release-notes", quiet: false, dismissable: false },
    },
    {
      name: "an applied skill install counts each skill its pinned command named once",
      card: SETUP_CARD.CONFIRM,
      key: "skill-install-personal",
      title: "release-notes, changelog",
      reply: INBOX_REPLY.APPROVED,
      shows: { title: "Installed 2 skills", quiet: false, dismissable: false },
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

describe("setupActPrimary", () => {
  it("fills the act a waiting card asks for, and no act that removes, undoes, or was dismissed", () => {
    const primary = (card: InboxSetupReadAsk["card"], key: string, reply?: InboxReplyKind) =>
      setupActPrimary(setupAskCard(ask(card, key, "Card", reply !== undefined), reply));

    expect(primary(SETUP_CARD.CONNECT, "gmail")).toBe(true);
    expect(primary(SETUP_CARD.CONFIRM, "environment-sandbox")).toBe(true);
    expect(primary(SETUP_CARD.HAND_OFF, "api-key-openai")).toBe(true);
    expect(primary(SETUP_CARD.CONFIRM, WORKSPACE_SETUP_KEY.MEMBER_REMOVE)).toBe(false);
    expect(primary(SETUP_CARD.CONFIRM, WORKSPACE_SETUP_KEY.MCP_CLIENT_REVOKE)).toBe(false);
    expect(primary(SETUP_CARD.CONNECT, "gmail", INBOX_REPLY.DECLINED)).toBe(false);
    expect(setupActPrimary({ act: SETUP_ACT.UNDO, quiet: false })).toBe(false);
  });
});

describe("setupResultCard", () => {
  it("offers Undo on a Done card and words the change with the given labels", () => {
    const drawn = setupResultCard(
      {
        kind: SETUP_RESULT.DONE,
        key: "soundWhen",
        title: "Sounds",
        change: { from: "off", to: "always" },
      },
      { valueLabel: (_, value) => (value === "off" ? "Off" : "Always") },
    );

    expect([drawn.title, drawn.detail, drawn.act]).toEqual([
      "Sounds: Always",
      "Was Off",
      SETUP_ACT.UNDO,
    ]);
  });
});

describe("a confirm card's button", () => {
  const confirm = (key: string, from: string, to: string) => {
    const card = setupAskCard(
      {
        type: INBOX_ASK.SETUP,
        card: SETUP_CARD.CONFIRM,
        key,
        title: "Release desk",
        change: { from, to },
        status: INBOX_ASK_STATUS.OPEN,
      },
      undefined,
      {
        valueLabel: (_key, value) => `<${value}>`,
        actLabel: (named, value) => (named === "soundWhen" ? `<${value}>` : undefined),
      },
    );

    return [card.actLabel, card.detail];
  };

  it("names the value it sets, and says Change with both values where it has no name", () => {
    expect(confirm("soundWhen", "off", "always")).toEqual(["<always>", "Now: <off>"]);
    expect(confirm("workspace-rename", "Acme", "Acme Labs")).toEqual([
      "Change",
      "<Acme> → <Acme Labs>",
    ]);
    expect(confirm(WORKSPACE_SETUP_KEY.MEMBER_ROLE, "member", "admin")[0]).toBe("Make admin");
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

    const added = setupResultCard({
      kind: SETUP_RESULT.DONE,
      key: WORKSPACE_SETUP_KEY.TOKEN_REPOSITORY,
      title: "acme/storefront",
      subject: "acme/storefront",
      change: { from: "not on the token", to: "added to the token" },
    });

    expect([removing.title, removing.named, added.title, added.named]).toEqual([
      "Remove Grace Hopper",
      { kind: SETUP_NAMED.PERSON, id: "user-grace", name: "Grace Hopper" },
      "acme/storefront added to the token",
      { kind: SETUP_NAMED.REPOSITORY, id: "acme/storefront", name: "acme/storefront" },
    ]);
  });
});

describe("a proposal card", () => {
  const proposal = {
    kind: SETUP_PROPOSAL_KIND.MANAGER,
    request: {
      name: "Release desk",
      runsOn: { machine: AGENT_MACHINE.VERCEL },
      model: "anthropic/claude-opus-5.5",
      effort: "high",
    },
  } as const;

  const facts = [{ label: "Watches", words: "Every release branch" }];

  function proposed(answered: boolean) {
    return {
      type: INBOX_ASK.SETUP,
      card: SETUP_CARD.CONFIRM,
      key: PROPOSAL_SETUP_KEY.MANAGER,
      title: "New Manager: Release desk",
      change: { from: "", to: "Release desk" },
      subject: "b1946ac9-2b6e-4c4b-9c1b-1f0d0e0a0b0c",
      facts,
      proposal,
      status: answered ? INBOX_ASK_STATUS.ANSWERED : INBOX_ASK_STATUS.OPEN,
    } as const;
  }

  it("offers Create with its facts while open, and says how it was created once answered", () => {
    const open = setupAskCard(proposed(false), undefined);
    const created = setupAskCard(proposed(true), INBOX_REPLY.APPROVED);
    const edited = setupAskCard(proposed(true), INBOX_REPLY.DONE);
    const declined = setupAskCard(proposed(true), INBOX_REPLY.DECLINED);

    expect({
      open: [open.title, open.act, open.facts, open.proposal?.kind],
      created: [created.title, created.facts, created.proposal],
      edited: [edited.title, edited.detail],
      declined: declined.title.startsWith("Created"),
      heard: [
        setupAnsweredWords(proposed(true), INBOX_REPLY.APPROVED, "Ada"),
        setupAnsweredWords(proposed(true), INBOX_REPLY.DONE, "Ada"),
      ],
    }).toEqual({
      open: ["New Manager: Release desk", SETUP_ACT.CREATE, facts, SETUP_PROPOSAL_KIND.MANAGER],
      created: ["Created Release desk", undefined, undefined],
      edited: ["Created Release desk", "With your edits"],
      declined: false,
      heard: [
        "Ada created the Manager Release desk",
        "Ada created the Manager Release desk with their own edits",
      ],
    });
  });

  it("locks a proposed Manager only where not everyone can open it, and says when only the member can", () => {
    const privateTo = (members: readonly string[]) => ({
      ...proposed(false),
      proposal: { ...proposal, request: { ...proposal.request, privateTo: members } },
    });

    expect(
      [proposed(false), privateTo([]), privateTo(["user-grace"])].map((ask) =>
        setupManagerLock(setupAskCard(ask, undefined)),
      ),
    ).toEqual([undefined, "Only you", "Limited access"]);
  });

  it("wears the created Manager's face, else the proposed one, else none", () => {
    const proposedFace = { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.TEAL };

    const pickedFace = { character: MANAGER_FACE_CHARACTER.MUG, color: MANAGER_FACE_COLOR.PINK };

    const faced = {
      ...proposed(false),
      proposal: { ...proposal, request: { ...proposal.request, face: proposedFace } },
    };

    const open = setupAskCard(faced, undefined);

    const created = setupAskCard(proposed(true), INBOX_REPLY.APPROVED);

    const automation = setupAskCard(
      { ...proposed(false), key: PROPOSAL_SETUP_KEY.AUTOMATION },
      undefined,
    );

    expect({
      id: [
        setupManagerId(proposed(false)),
        setupManagerId({ key: PROPOSAL_SETUP_KEY.AUTOMATION, subject: "x" }),
      ],
      open: setupManagerFace(open, undefined),
      created: setupManagerFace(created, pickedFace),
      unpicked: setupManagerFace(setupAskCard(proposed(false), undefined), undefined),
      automation: setupManagerFace(automation, pickedFace),
    }).toEqual({
      id: ["b1946ac9-2b6e-4c4b-9c1b-1f0d0e0a0b0c", undefined],
      open: proposedFace,
      created: pickedFace,
      unpicked: undefined,
      automation: undefined,
    });
  });
});
