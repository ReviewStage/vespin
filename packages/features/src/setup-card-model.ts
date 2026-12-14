import { inboxRowOf } from "./inbox-digest.js";
import { answerOf } from "./inbox-draft.js";
import { knownAsk } from "./inbox-list-model.js";
import {
  fieldValueWords,
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_REPLY,
  type InboxFieldValue,
  type InboxItem,
  type InboxMessage,
  type InboxReadAsk,
  type InboxReplyKind,
  SETUP_CARD,
  type SetupCard,
} from "./inbox-wire.js";
import { SKILL_SETUP_KEY } from "./installed-skill-wire.js";
import {
  INTEGRATION_NAME,
  INTEGRATION_STATUS,
  type IntegrationAccount,
  type IntegrationProvider,
  integrationProviderFromWire,
} from "./integration-wire.js";
import { SETUP_RESULT, type SetupResult } from "./tool-call-model.js";
import { WORKSPACE_SETUP_KEY } from "./workspace-setup-wire.js";

export type InboxSetupReadAsk = Extract<InboxReadAsk, { type: typeof INBOX_ASK.SETUP }>;

export const SETUP_STANDING = {
  OPEN: "open",
  CONNECTED: "connected",
  APPLIED: "applied",
  DECLINED: "declined",
  CLOSED: "closed",
  DONE: "done",
  CANT: "cant",
} as const;

type SetupStanding = (typeof SETUP_STANDING)[keyof typeof SETUP_STANDING];

export const SETUP_ACT = {
  CONNECT: "connect",
  DOWNLOAD: "download",
  CHANGE: "change",
  OPEN_SETTINGS: "open-settings",
  UNDO: "undo",
  INSTALL: "install",
  REMOVE: "remove",
  REVOKE: "revoke",
  DISCONNECT: "disconnect",
  INVITE: "invite",
  CANCEL: "cancel",
} as const;

export type SetupAct = (typeof SETUP_ACT)[keyof typeof SETUP_ACT];

export const SETUP_ACT_WORDS = {
  [SETUP_ACT.CONNECT]: "Connect",
  [SETUP_ACT.DOWNLOAD]: "Download",
  [SETUP_ACT.CHANGE]: "Change",
  [SETUP_ACT.OPEN_SETTINGS]: "Open in Settings",
  [SETUP_ACT.UNDO]: "Undo",
  [SETUP_ACT.INSTALL]: "Install",
  [SETUP_ACT.REMOVE]: "Remove",
  [SETUP_ACT.REVOKE]: "Revoke",
  [SETUP_ACT.DISCONNECT]: "Disconnect",
  [SETUP_ACT.INVITE]: "Invite",
  [SETUP_ACT.CANCEL]: "Cancel",
} as const satisfies Record<SetupAct, string>;

export const SETUP_CARD_WORDS = {
  LABEL: "Setup",
  NOT_NOW: "Not now",
  SETTINGS: "Open in Settings",
  YOUR_MAC: "Your Mac",
} as const;

const OPEN_ACT = {
  [SETUP_CARD.CONNECT]: SETUP_ACT.CONNECT,
  [SETUP_CARD.MAC]: SETUP_ACT.DOWNLOAD,
  [SETUP_CARD.CONFIRM]: SETUP_ACT.CHANGE,
  [SETUP_CARD.HAND_OFF]: SETUP_ACT.OPEN_SETTINGS,
} as const satisfies Record<SetupCard, SetupAct>;

const DISMISSED_LINE = {
  [SETUP_CARD.CONNECT]: "You dismissed this. Connect it anytime.",
  [SETUP_CARD.MAC]: "You dismissed this. Connect it anytime.",
  [SETUP_CARD.CONFIRM]: "You dismissed this. Nothing changed.",
  [SETUP_CARD.HAND_OFF]: "You dismissed this.",
} as const satisfies Record<SetupCard, string>;

type VerbAct =
  | typeof SETUP_ACT.INSTALL
  | typeof SETUP_ACT.REMOVE
  | typeof SETUP_ACT.REVOKE
  | typeof SETUP_ACT.DISCONNECT
  | typeof SETUP_ACT.INVITE
  | typeof SETUP_ACT.CANCEL;

const VERB_DONE = {
  [SETUP_ACT.INSTALL]: "installed",
  [SETUP_ACT.REMOVE]: "removed",
  [SETUP_ACT.REVOKE]: "revoked",
  [SETUP_ACT.DISCONNECT]: "disconnected",
  [SETUP_ACT.INVITE]: "invited",
  [SETUP_ACT.CANCEL]: "canceled",
} as const satisfies Record<VerbAct, string>;

const CONFIRM_KEY_VERB: ReadonlyMap<string, VerbAct> = new Map([
  [SKILL_SETUP_KEY.INSTALL_PERSONAL, SETUP_ACT.INSTALL],
  [SKILL_SETUP_KEY.INSTALL_WORKSPACE, SETUP_ACT.INSTALL],
  [SKILL_SETUP_KEY.REMOVE, SETUP_ACT.REMOVE],
  [WORKSPACE_SETUP_KEY.MEMBER_REMOVE, SETUP_ACT.REMOVE],
  [WORKSPACE_SETUP_KEY.INVITE, SETUP_ACT.INVITE],
  [WORKSPACE_SETUP_KEY.INVITATION_CANCEL, SETUP_ACT.CANCEL],
  [WORKSPACE_SETUP_KEY.INTEGRATION_DISCONNECT, SETUP_ACT.DISCONNECT],
  [WORKSPACE_SETUP_KEY.SENTRY_DISCONNECT, SETUP_ACT.DISCONNECT],
  [WORKSPACE_SETUP_KEY.VARIABLE_DELETE, SETUP_ACT.REMOVE],
  [WORKSPACE_SETUP_KEY.MCP_SERVER_DELETE, SETUP_ACT.REMOVE],
  [WORKSPACE_SETUP_KEY.MCP_CLIENT_REVOKE, SETUP_ACT.REVOKE],
]);

export const SETUP_NAMED = {
  PERSON: "person",
  REPOSITORY: "repository",
  SLACK_CHANNEL: "slack-channel",
} as const;

type SetupNamedKind = (typeof SETUP_NAMED)[keyof typeof SETUP_NAMED];

const KEY_NAMED: ReadonlyMap<string, SetupNamedKind> = new Map([
  [WORKSPACE_SETUP_KEY.MEMBER_REMOVE, SETUP_NAMED.PERSON],
  [WORKSPACE_SETUP_KEY.MEMBER_ROLE, SETUP_NAMED.PERSON],
  [WORKSPACE_SETUP_KEY.REPOSITORY_PIN, SETUP_NAMED.REPOSITORY],
  [WORKSPACE_SETUP_KEY.APP_REPOSITORY, SETUP_NAMED.REPOSITORY],
  [WORKSPACE_SETUP_KEY.TOKEN_REPOSITORY, SETUP_NAMED.REPOSITORY],
  [WORKSPACE_SETUP_KEY.SLACK_CHANNEL, SETUP_NAMED.SLACK_CHANNEL],
]);

export interface SetupNamed {
  readonly kind: SetupNamedKind;
  readonly id: string;
  readonly name: string;
}

export interface SetupCardView {
  readonly named: SetupNamed | undefined;
  readonly key: string;
  readonly provider: IntegrationProvider | undefined;
  readonly standing: SetupStanding;
  readonly title: string;
  readonly account: string | undefined;
  readonly detail: string | undefined;
  readonly act: SetupAct | undefined;
  readonly quiet: boolean;
  readonly dismissable: boolean;
  readonly gear: boolean;
}

export interface SetupCardWords {
  readonly account?: string | undefined;
  readonly valueLabel?: ((key: string, value: InboxFieldValue) => string) | undefined;
}

interface SetupCardFacts {
  readonly key: string;
  readonly card: SetupCard;
  readonly title: string;
  readonly detail?: string | undefined;
  readonly change?: { readonly from: InboxFieldValue; readonly to: InboxFieldValue } | undefined;
  readonly subject?: string | undefined;
}

function namedOf(facts: SetupCardFacts): SetupNamed | undefined {
  const kind = KEY_NAMED.get(facts.key);

  return kind === undefined || facts.subject === undefined
    ? undefined
    : { kind, id: facts.subject, name: facts.title };
}

function valueWords(words: SetupCardWords, key: string, value: InboxFieldValue): string {
  return words.valueLabel?.(key, value) ?? fieldValueWords(value);
}

function subjectOf(facts: SetupCardFacts, provider: IntegrationProvider | undefined): string {
  if (provider !== undefined) return INTEGRATION_NAME[provider];

  return facts.card === SETUP_CARD.MAC ? SETUP_CARD_WORDS.YOUR_MAC : facts.title;
}

function changeWords(facts: SetupCardFacts, words: SetupCardWords): string | undefined {
  const { change, key } = facts;

  return change === undefined
    ? facts.detail
    : `${valueWords(words, key, change.from)} → ${valueWords(words, key, change.to)}`;
}

function cardOf(
  facts: SetupCardFacts,
  standing: SetupStanding,
  rest: Omit<SetupCardView, "key" | "provider" | "standing" | "account" | "gear" | "named"> & {
    readonly account?: string | undefined;
  },
): SetupCardView {
  return {
    named: namedOf(facts),
    key: facts.key,
    provider: integrationProviderFromWire(facts.key),
    standing,
    account: rest.account,
    title: rest.title,
    detail: rest.detail,
    act: rest.act,
    quiet: rest.quiet,
    dismissable: rest.dismissable,
    gear: rest.act !== SETUP_ACT.OPEN_SETTINGS,
  };
}

function verbOf(facts: SetupCardFacts): VerbAct | undefined {
  return facts.card === SETUP_CARD.CONFIRM ? CONFIRM_KEY_VERB.get(facts.key) : undefined;
}

function openCard(facts: SetupCardFacts, words: SetupCardWords): SetupCardView {
  const verb = verbOf(facts);

  if (verb !== undefined) {
    return cardOf(facts, SETUP_STANDING.OPEN, {
      title: `${SETUP_ACT_WORDS[verb]} ${facts.title}`,
      detail: facts.detail,
      act: verb,
      quiet: false,
      dismissable: true,
    });
  }

  return cardOf(facts, SETUP_STANDING.OPEN, {
    title: facts.title,
    detail: facts.card === SETUP_CARD.CONFIRM ? changeWords(facts, words) : facts.detail,
    act: OPEN_ACT[facts.card],
    quiet: false,
    dismissable: true,
  });
}

function declinedCard(facts: SetupCardFacts): SetupCardView {
  const provider = integrationProviderFromWire(facts.key);
  const connects = facts.card === SETUP_CARD.CONNECT || facts.card === SETUP_CARD.MAC;

  return cardOf(facts, SETUP_STANDING.DECLINED, {
    title: `${SETUP_CARD_WORDS.NOT_NOW}: ${subjectOf(facts, provider)}`,
    detail: DISMISSED_LINE[facts.card],
    act: connects ? OPEN_ACT[facts.card] : undefined,
    quiet: true,
    dismissable: false,
  });
}

function doneTitle(facts: SetupCardFacts, words: SetupCardWords): string {
  const provider = integrationProviderFromWire(facts.key);

  switch (facts.card) {
    case SETUP_CARD.CONNECT:
    case SETUP_CARD.MAC:
      return `${subjectOf(facts, provider)} connected`;
    case SETUP_CARD.CONFIRM:
      return facts.change === undefined
        ? `${facts.title}: changed in Settings`
        : `${facts.title}: ${valueWords(words, facts.key, facts.change.to)}`;
    case SETUP_CARD.HAND_OFF:
      return `${facts.title}: done in Settings`;
  }
}

function settledCard(
  facts: SetupCardFacts,
  reply: InboxReplyKind,
  words: SetupCardWords,
): SetupCardView {
  if (reply === INBOX_REPLY.DECLINED) return declinedCard(facts);

  const applied = reply === INBOX_REPLY.APPROVED;
  const change = facts.change;
  const verb = verbOf(facts);

  if (applied && verb !== undefined) {
    return cardOf(facts, SETUP_STANDING.APPLIED, {
      title: `${facts.title} ${VERB_DONE[verb]}`,
      detail: facts.detail,
      act: undefined,
      quiet: false,
      dismissable: false,
    });
  }

  const title =
    applied && change !== undefined
      ? `${facts.title} set to ${valueWords(words, facts.key, change.to)}`
      : doneTitle(facts, words);

  return cardOf(facts, applied ? SETUP_STANDING.APPLIED : SETUP_STANDING.CONNECTED, {
    title,
    account: facts.card === SETUP_CARD.CONNECT ? words.account : undefined,
    detail:
      applied && change !== undefined
        ? `Was ${valueWords(words, facts.key, change.from)}`
        : undefined,
    act: undefined,
    quiet: false,
    dismissable: false,
  });
}

function closedCard(facts: SetupCardFacts): SetupCardView {
  return cardOf(facts, SETUP_STANDING.CLOSED, {
    title: facts.title,
    detail: facts.detail,
    act: undefined,
    quiet: false,
    dismissable: false,
  });
}

function setupAskOf(ask: InboxReadAsk | undefined): InboxSetupReadAsk | undefined {
  return ask !== undefined && knownAsk(ask) && ask.type === INBOX_ASK.SETUP ? ask : undefined;
}

export function setupConnectedAccount(
  accounts: readonly IntegrationAccount[],
): IntegrationAccount | undefined {
  return accounts.find((account) => account.status === INTEGRATION_STATUS.CONNECTED);
}

export function setupConnectedAccountName(
  accounts: readonly IntegrationAccount[],
): string | undefined {
  return setupConnectedAccount(accounts)?.label;
}

export function setupAskCard(
  ask: InboxSetupReadAsk,
  reply: InboxReplyKind | undefined,
  words: SetupCardWords = {},
): SetupCardView {
  if (ask.status === INBOX_ASK_STATUS.OPEN) return openCard(ask, words);

  return reply === undefined ? closedCard(ask) : settledCard(ask, reply, words);
}

export interface SetupAsked {
  readonly ask: InboxSetupReadAsk;
  readonly reply: InboxReplyKind | undefined;
}

export interface SetupThreadCard extends SetupAsked {
  readonly messageId: string;
}

export function setupThreadCard(thread: readonly InboxMessage[]): SetupThreadCard | undefined {
  const asked = thread.findLast((message) => message.ask !== undefined);
  const ask = setupAskOf(asked?.ask);

  if (asked === undefined || ask === undefined) return undefined;

  return { messageId: asked.id, ask, reply: answerOf(thread, asked.id)?.answers?.reply };
}

export function setupItemAsked(item: InboxItem): SetupAsked | undefined {
  if (item.thread !== undefined) return setupThreadCard(item.thread);
  const { digest } = inboxRowOf(item);
  const open = setupAskOf(digest.openAsks.at(-1)?.ask);

  if (open !== undefined) return { ask: open, reply: undefined };
  const answered = setupAskOf(digest.answeredAsk);

  return answered === undefined
    ? undefined
    : { ask: answered, reply: digest.tail.at(-1)?.answers?.reply };
}

export function setupResultCard(result: SetupResult, words: SetupCardWords = {}): SetupCardView {
  const facts = { ...result, card: SETUP_CARD.CONFIRM };

  if (result.kind === SETUP_RESULT.CANT) {
    return cardOf(facts, SETUP_STANDING.CANT, {
      title: result.title,
      detail: result.reason,
      act: undefined,
      quiet: false,
      dismissable: false,
    });
  }

  const to = valueWords(words, result.key, result.change.to);

  return cardOf(facts, SETUP_STANDING.DONE, {
    title: namedOf(facts) === undefined ? `${result.title}: ${to}` : `${result.title} ${to}`,
    detail: result.detail ?? `Was ${valueWords(words, result.key, result.change.from)}`,
    act: SETUP_ACT.UNDO,
    quiet: false,
    dismissable: false,
  });
}
