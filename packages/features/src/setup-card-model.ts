import { type CustomMcpServer, serverState } from "./custom-mcp-form.js";
import {
  CUSTOM_MCP_STATUS,
  type CustomMcpSetupProposal,
  customMcpSetupProposalOf,
  sameCustomMcpOrigin,
} from "./custom-mcp-wire.js";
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
  type IntegrationProvider,
  integrationProviderFromWire,
} from "./integration-wire.js";
import type { ManagerFace } from "./manager-face.js";
import { MANAGER_SHARING_WORDS } from "./manager-members-view.js";
import {
  PROPOSAL_SETUP_KEY,
  SETUP_PROPOSAL_KIND,
  type SetupProposal,
  setupProposalName,
  setupProposalOf,
} from "./setup-proposal-wire.js";
import { skillInstallOf } from "./skill-install.js";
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
  CREATE: "create",
  SET_UP: "set-up",
  SIGN_IN: "sign-in",
} as const;

export type SetupAct = (typeof SETUP_ACT)[keyof typeof SETUP_ACT];

const SETUP_ACT_WORDS = {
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
  [SETUP_ACT.CREATE]: "Create",
  [SETUP_ACT.SET_UP]: "Set up",
  [SETUP_ACT.SIGN_IN]: "Sign in",
} as const satisfies Record<SetupAct, string>;

export const SETUP_CARD_WORDS = {
  LABEL: "Setup",
  NOT_NOW: "Not now",
  SETTINGS: "Open in Settings",
  YOUR_MAC: "Your Mac",
  EDIT: "Edit…",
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
  | typeof SETUP_ACT.CANCEL
  | typeof SETUP_ACT.CREATE;

const VERB_DONE = {
  [SETUP_ACT.INSTALL]: "Installed",
  [SETUP_ACT.REMOVE]: "Removed",
  [SETUP_ACT.REVOKE]: "Revoked",
  [SETUP_ACT.DISCONNECT]: "Disconnected",
  [SETUP_ACT.INVITE]: "Invited",
  [SETUP_ACT.CANCEL]: "Canceled",
  [SETUP_ACT.CREATE]: "Created",
} as const satisfies Record<VerbAct, string>;

const SKILLS_WORD = "skills";

const SETUP_PRESS_WORDS = {
  COULD_NOT: "Couldn't",
  NOT_NOW: "chose Not now, so nothing changed",
  SET: "set",
  WAS: "was",
  CONNECTED: "connected",
  IN_SETTINGS: "in Settings",
  CHANGED: "changed",
  DID: "did",
  UNHEARD: "no answer came back",
  NOW: "Now:",
  MAKE: "Make",
  OWN_EDITS: "with their own edits",
} as const;

const PROPOSAL_WORDS = {
  YOUR_EDITS: "With your edits",
  KIND: {
    [SETUP_PROPOSAL_KIND.AUTOMATION]: "the automation",
    [SETUP_PROPOSAL_KIND.MANAGER]: "the Manager",
  },
} as const;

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
  [PROPOSAL_SETUP_KEY.AUTOMATION, SETUP_ACT.CREATE],
  [PROPOSAL_SETUP_KEY.MANAGER, SETUP_ACT.CREATE],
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

interface SetupFact {
  readonly label: string;
  readonly words: string;
}

export interface SetupCardView {
  readonly facts: readonly SetupFact[] | undefined;
  readonly proposal: SetupProposal | undefined;
  readonly named: SetupNamed | undefined;
  readonly key: string;
  readonly provider: IntegrationProvider | undefined;
  readonly standing: SetupStanding;
  readonly title: string;
  readonly account: string | undefined;
  readonly detail: string | undefined;
  readonly act: SetupAct | undefined;
  readonly actLabel: string | undefined;
  readonly to: InboxFieldValue | undefined;
  readonly quiet: boolean;
  readonly dismissable: boolean;
  readonly gear: boolean;
}

export interface SetupCardWords {
  readonly account?: string | undefined;
  readonly valueLabel?: ((key: string, value: InboxFieldValue) => string) | undefined;
  readonly actLabel?: ((key: string, value: InboxFieldValue) => string | undefined) | undefined;
}

export interface SetupCardFacts {
  readonly key: string;
  readonly card: SetupCard;
  readonly title: string;
  readonly detail?: string | undefined;
  readonly change?: { readonly from: InboxFieldValue; readonly to: InboxFieldValue } | undefined;
  readonly subject?: string | undefined;
  readonly facts?: readonly SetupFact[] | undefined;
  readonly proposal?: unknown;
}

export function setupManagerId(ask: {
  readonly key: string;
  readonly subject?: string | undefined;
}): string | undefined {
  return ask.key === PROPOSAL_SETUP_KEY.MANAGER ? ask.subject : undefined;
}

export function setupManagerFace(
  card: SetupCardView,
  created: ManagerFace | undefined,
): ManagerFace | undefined {
  if (card.key !== PROPOSAL_SETUP_KEY.MANAGER) return undefined;

  return (
    created ??
    (card.proposal?.kind === SETUP_PROPOSAL_KIND.MANAGER ? card.proposal.request.face : undefined)
  );
}

export function setupManagerLock(card: SetupCardView): string | undefined {
  if (card.proposal?.kind !== SETUP_PROPOSAL_KIND.MANAGER) return undefined;
  const { privateTo } = card.proposal.request;

  if (privateTo === undefined) return undefined;

  return privateTo.length === 0 ? MANAGER_SHARING_WORDS.ONLY_YOU : MANAGER_SHARING_WORDS.LIMITED;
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

function changeActLabel(facts: SetupCardFacts, words: SetupCardWords): string | undefined {
  const { change, key } = facts;

  if (facts.card !== SETUP_CARD.CONFIRM || change === undefined) return undefined;

  return key === WORKSPACE_SETUP_KEY.MEMBER_ROLE
    ? `${SETUP_PRESS_WORDS.MAKE} ${fieldValueWords(change.to)}`
    : words.actLabel?.(key, change.to);
}

function changeWords(
  facts: SetupCardFacts,
  words: SetupCardWords,
  actLabel: string | undefined,
): string | undefined {
  const { change, key } = facts;

  if (change === undefined) return facts.detail;
  const from = valueWords(words, key, change.from);

  if (actLabel === undefined) return `${from} → ${valueWords(words, key, change.to)}`;

  return from === "" ? undefined : `${SETUP_PRESS_WORDS.NOW} ${from}`;
}

function cardOf(
  facts: SetupCardFacts,
  standing: SetupStanding,
  rest: Omit<
    SetupCardView,
    | "key"
    | "provider"
    | "standing"
    | "account"
    | "gear"
    | "named"
    | "facts"
    | "proposal"
    | "actLabel"
    | "to"
  > & {
    readonly account?: string | undefined;
    readonly actLabel?: string | undefined;
  },
): SetupCardView {
  const open = standing === SETUP_STANDING.OPEN;

  return {
    facts: open ? facts.facts : undefined,
    proposal: open ? setupProposalOf(facts) : undefined,
    named: namedOf(facts),
    key: facts.key,
    provider: integrationProviderFromWire(facts.key),
    standing,
    account: rest.account,
    title: rest.title,
    detail: rest.detail,
    act: rest.act,
    actLabel: rest.act === undefined ? undefined : (rest.actLabel ?? SETUP_ACT_WORDS[rest.act]),
    to: facts.change?.to,
    quiet: rest.quiet,
    dismissable: rest.dismissable,
    gear: rest.act !== SETUP_ACT.OPEN_SETTINGS,
  };
}

const PRIMARY_ACTS: ReadonlySet<SetupAct> = new Set([
  SETUP_ACT.CONNECT,
  SETUP_ACT.DOWNLOAD,
  SETUP_ACT.CHANGE,
  SETUP_ACT.OPEN_SETTINGS,
  SETUP_ACT.INSTALL,
  SETUP_ACT.INVITE,
  SETUP_ACT.CREATE,
  SETUP_ACT.SET_UP,
  SETUP_ACT.SIGN_IN,
]);

export function setupActPrimary(card: Pick<SetupCardView, "act" | "quiet">): boolean {
  return card.act !== undefined && !card.quiet && PRIMARY_ACTS.has(card.act);
}

function verbOf(facts: Pick<SetupCardFacts, "card" | "key">): VerbAct | undefined {
  return facts.card === SETUP_CARD.CONFIRM ? CONFIRM_KEY_VERB.get(facts.key) : undefined;
}

interface VerbDone {
  readonly what: string;
  readonly detail: string | undefined;
  readonly listed: string;
}

function proposalDone(facts: SetupCardFacts): VerbDone {
  const proposal = setupProposalOf(facts);

  if (proposal === undefined) return { what: facts.title, detail: undefined, listed: facts.title };
  const name = setupProposalName(proposal);

  return { what: name, detail: undefined, listed: `${PROPOSAL_WORDS.KIND[proposal.kind]} ${name}` };
}

function verbDone(facts: SetupCardFacts, verb: VerbAct): VerbDone {
  if (verb === SETUP_ACT.CREATE) return proposalDone(facts);
  const install = verb === SETUP_ACT.INSTALL ? skillInstallOf(facts) : undefined;
  const skills = install?.skills ?? [];
  const [only] = skills;

  if (install === undefined || only === undefined) {
    return { what: facts.title, detail: facts.detail, listed: facts.title };
  }

  const names = skills.join(", ");

  return skills.length === 1
    ? { what: only, detail: facts.detail, listed: only }
    : {
        what: `${skills.length} ${SKILLS_WORD}`,
        detail: names,
        listed: `${skills.length} ${SKILLS_WORD}: ${names}`,
      };
}

function openCard(facts: SetupCardFacts, words: SetupCardWords): SetupCardView {
  const verb = verbOf(facts);

  if (verb !== undefined) {
    return cardOf(facts, SETUP_STANDING.OPEN, {
      title: verb === SETUP_ACT.CREATE ? facts.title : `${SETUP_ACT_WORDS[verb]} ${facts.title}`,
      detail: facts.detail,
      act: verb,
      quiet: false,
      dismissable: true,
    });
  }

  const actLabel = changeActLabel(facts, words);

  return cardOf(facts, SETUP_STANDING.OPEN, {
    title: facts.title,
    detail: facts.card === SETUP_CARD.CONFIRM ? changeWords(facts, words, actLabel) : facts.detail,
    act: OPEN_ACT[facts.card],
    actLabel,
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

  if (reply === INBOX_REPLY.DONE && verb === SETUP_ACT.CREATE) {
    return cardOf(facts, SETUP_STANDING.APPLIED, {
      title: `${VERB_DONE[verb]} ${proposalDone(facts).what}`,
      detail: PROPOSAL_WORDS.YOUR_EDITS,
      act: undefined,
      quiet: false,
      dismissable: false,
    });
  }

  if (applied && verb !== undefined) {
    const done = verbDone(facts, verb);

    return cardOf(facts, SETUP_STANDING.APPLIED, {
      title: `${VERB_DONE[verb]} ${done.what}`,
      detail: done.detail,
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
  readonly messageId?: string | undefined;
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

function setupFailedWords(ask: InboxSetupReadAsk, why: string): string {
  const proposed = customMcpSetupOf(ask) === undefined ? undefined : SETUP_ACT.SET_UP;
  const act = verbOf(ask) ?? proposed ?? OPEN_ACT[ask.card];

  return `${SETUP_PRESS_WORDS.COULD_NOT} ${SETUP_ACT_WORDS[act].toLowerCase()}: ${why}`;
}

export function setupAnsweredWords(
  ask: SetupCardFacts,
  reply: InboxReplyKind,
  member: string,
): string {
  if (reply === INBOX_REPLY.DECLINED) return `${member} ${SETUP_PRESS_WORDS.NOT_NOW}`;
  const verb = verbOf(ask);

  if (reply === INBOX_REPLY.APPROVED && verb !== undefined) {
    return `${member} ${VERB_DONE[verb].toLowerCase()} ${verbDone(ask, verb).listed}`;
  }

  if (reply === INBOX_REPLY.DONE && verb === SETUP_ACT.CREATE) {
    return `${member} ${VERB_DONE[verb].toLowerCase()} ${proposalDone(ask).listed} ${SETUP_PRESS_WORDS.OWN_EDITS}`;
  }

  if (reply === INBOX_REPLY.APPROVED && ask.change !== undefined) {
    const { from, to } = ask.change;

    return `${member} ${SETUP_PRESS_WORDS.SET} ${ask.title} to ${fieldValueWords(to)} (${SETUP_PRESS_WORDS.WAS} ${fieldValueWords(from)})`;
  }

  switch (ask.card) {
    case SETUP_CARD.CONNECT:
    case SETUP_CARD.MAC:
      return `${member} ${SETUP_PRESS_WORDS.CONNECTED} ${subjectOf(ask, integrationProviderFromWire(ask.key))}`;
    case SETUP_CARD.HAND_OFF:
      return `${member} ${SETUP_PRESS_WORDS.DID} "${ask.title}" ${SETUP_PRESS_WORDS.IN_SETTINGS}`;
    case SETUP_CARD.CONFIRM:
      return `${member} ${SETUP_PRESS_WORDS.CHANGED} ${ask.title} ${SETUP_PRESS_WORDS.IN_SETTINGS}`;
  }
}

export const SETUP_PRESS = { PENDING: "pending", FAILED: "failed" } as const;

export type SetupPress =
  | { readonly kind: typeof SETUP_PRESS.PENDING }
  | { readonly kind: typeof SETUP_PRESS.FAILED; readonly why?: string | undefined };

export function setupPressedCard(
  asked: SetupAsked,
  press: SetupPress | undefined,
  words: SetupCardWords = {},
): SetupCardView {
  if (press === undefined) return setupAskCard(asked.ask, asked.reply, words);
  const open = openCard(asked.ask, words);

  if (press.kind === SETUP_PRESS.PENDING) return open;

  if (asked.reply !== undefined) return setupAskCard(asked.ask, asked.reply, words);

  return { ...open, detail: setupFailedWords(asked.ask, press.why ?? SETUP_PRESS_WORDS.UNHEARD) };
}

const CUSTOM_MCP_CARD_WORDS = {
  ADDED: "added",
  SIGN_IN_TO: "Sign in to",
  DISMISSED: "You dismissed this. Set it up anytime.",
} as const;

export function customMcpSetupOf(ask: InboxSetupReadAsk): CustomMcpSetupProposal | undefined {
  return ask.card === SETUP_CARD.HAND_OFF ? customMcpSetupProposalOf(ask) : undefined;
}

export function customMcpSetupCard(
  asked: SetupAsked,
  proposal: CustomMcpSetupProposal,
  ownServers: readonly CustomMcpServer[] | undefined,
  press: SetupPress | undefined,
): SetupCardView {
  const { ask } = asked;
  const stood = setupPressedCard(asked, press);

  if (stood.standing === SETUP_STANDING.CLOSED) return { ...stood, detail: proposal.url };

  const server = ownServers?.find(
    (each) =>
      each.name === proposal.name &&
      sameCustomMcpOrigin(each.url, proposal.url) &&
      each.status !== CUSTOM_MCP_STATUS.DRAFT,
  );

  if (server?.status === CUSTOM_MCP_STATUS.CONNECTED) {
    return cardOf(ask, SETUP_STANDING.CONNECTED, {
      title: `${server.name} ${SETUP_PRESS_WORDS.CONNECTED}`,
      detail: serverState(server),
      act: undefined,
      quiet: false,
      dismissable: false,
    });
  }

  if (server !== undefined) {
    return cardOf(ask, SETUP_STANDING.OPEN, {
      title: `${CUSTOM_MCP_CARD_WORDS.SIGN_IN_TO} ${server.name}`,
      detail: serverState(server),
      act: SETUP_ACT.SIGN_IN,
      quiet: false,
      dismissable: stood.dismissable,
    });
  }

  if (stood.standing === SETUP_STANDING.DECLINED) {
    return cardOf(ask, SETUP_STANDING.DECLINED, {
      title: `${SETUP_CARD_WORDS.NOT_NOW}: ${proposal.name}`,
      detail: CUSTOM_MCP_CARD_WORDS.DISMISSED,
      act: SETUP_ACT.SET_UP,
      quiet: true,
      dismissable: false,
    });
  }

  if (stood.standing !== SETUP_STANDING.OPEN && ownServers === undefined) {
    return { ...stood, title: `${proposal.name} ${CUSTOM_MCP_CARD_WORDS.ADDED}` };
  }

  return cardOf(ask, SETUP_STANDING.OPEN, {
    title: ask.title,
    detail: stood.detail ?? proposal.url,
    act: SETUP_ACT.SET_UP,
    quiet: false,
    dismissable: stood.dismissable,
  });
}
