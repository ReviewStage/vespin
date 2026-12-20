import {
  issueAddressOf,
  LINK_DESTINATION,
  type LinkDestination,
  type LinkDestinationKind,
  type NumberedAddress,
  pageOfPlace,
  pullRequestAddressOf,
} from "./link-grammar.js";
import { MENTION_KIND, type Mention } from "./mention-link.js";
import { PRODUCT_NAME } from "./product-name.js";
import { titlesNothing } from "./task-wire.js";
import { TERM } from "./words.js";

const OWN_KIND = {
  PULL_REQUEST: "pull-request",
  ISSUE: "issue",
  SKILL: "skill",
  REPOSITORY: "repository",
  WORKSPACE: "workspace",
} as const;

export const ENTITY_KIND = {
  PLAN: MENTION_KIND.TASK,
  SECTION: MENTION_KIND.SECTION,
  VERSION: LINK_DESTINATION.VERSION,
  COMMENT: LINK_DESTINATION.COMMENT,
  PAGE: MENTION_KIND.PAGE,
  AGENT: MENTION_KIND.AGENT,
  WORKER: LINK_DESTINATION.WORKER,
  APP: MENTION_KIND.APP,
  CHANGES: LINK_DESTINATION.CHANGES,
  PULL_REQUEST: OWN_KIND.PULL_REQUEST,
  PULL_REQUEST_THREAD: LINK_DESTINATION.PULL_REQUEST_THREAD,
  ISSUE: OWN_KIND.ISSUE,
  LINK: MENTION_KIND.LINK,
  MESSAGE: LINK_DESTINATION.MESSAGE,
  HOME: LINK_DESTINATION.HOME,
  BOARD: LINK_DESTINATION.BOARD,
  INBOX: LINK_DESTINATION.INBOX,
  INBOX_ITEM: LINK_DESTINATION.INBOX_ITEM,
  AUTOMATIONS: LINK_DESTINATION.AUTOMATIONS,
  AUTOMATION: LINK_DESTINATION.AUTOMATION,
  AUTOMATION_RUN: LINK_DESTINATION.AUTOMATION_RUN,
  SETTINGS: LINK_DESTINATION.SETTINGS,
  PERSON: MENTION_KIND.PERSON,
  ADMIN: LINK_DESTINATION.ADMIN,
  FILE: MENTION_KIND.FILE,
  FOLDER: MENTION_KIND.FOLDER,
  SERVER: MENTION_KIND.SERVER,
  TOOL: MENTION_KIND.TOOL,
  SKILL: OWN_KIND.SKILL,
  REPOSITORY: OWN_KIND.REPOSITORY,
  WORKSPACE: OWN_KIND.WORKSPACE,
  DATE: MENTION_KIND.DATE,
  MAC_APP: MENTION_KIND.MAC_APP,
  COMPUTER: MENTION_KIND.COMPUTER,
  MACHINE: MENTION_KIND.MACHINE,
  SLACK_USER: MENTION_KIND.SLACK_USER,
  SLACK_USERGROUP: MENTION_KIND.SLACK_USERGROUP,
} as const satisfies Record<string, Entity["kind"]>;

export type EntityKind = (typeof ENTITY_KIND)[keyof typeof ENTITY_KIND];

type SharedDestinationKind =
  | typeof LINK_DESTINATION.TASK
  | typeof LINK_DESTINATION.SECTION
  | typeof LINK_DESTINATION.PAGE
  | typeof LINK_DESTINATION.AGENT
  | typeof LINK_DESTINATION.PERSON;

export type Entity =
  | Exclude<Mention, { readonly kind: typeof MENTION_KIND.LINK }>
  | Extract<Mention, { readonly kind: typeof MENTION_KIND.LINK }>
  | { readonly kind: typeof OWN_KIND.PULL_REQUEST; readonly url: string }
  | { readonly kind: typeof OWN_KIND.ISSUE; readonly url: string }
  | Exclude<LinkDestination, { readonly kind: SharedDestinationKind }>
  | { readonly kind: typeof OWN_KIND.SKILL; readonly name: string }
  | { readonly kind: typeof OWN_KIND.REPOSITORY; readonly repository: string }
  | { readonly kind: typeof OWN_KIND.WORKSPACE; readonly workspace: string };

export type EntityOf<K extends EntityKind> = Extract<Entity, { readonly kind: K }>;

type DestinationOf<K extends LinkDestinationKind> = Extract<LinkDestination, { readonly kind: K }>;

export interface KnownNames {
  readonly tasks: ReadonlyMap<string, string>;
  readonly agents: ReadonlyMap<string, string>;
  readonly agentModels: ReadonlyMap<string, string>;
  readonly pages: ReadonlyMap<string, string>;
  readonly inboxItems: ReadonlyMap<string, string>;
  readonly people: ReadonlyMap<string, string>;
  readonly automations: ReadonlyMap<string, string>;
}

export interface EntitySaid {
  readonly heading: string | undefined;
  readonly answered: { readonly key: string; readonly title: string } | undefined;
  readonly repository: string | null;
}

interface EntityName<T> {
  readonly live: boolean;
  readonly held: (entity: T, known: KnownNames, said: EntitySaid) => string | undefined;
  readonly blank?: (held: string) => boolean;
}

type EntityNames = { readonly [K in EntityKind]: EntityName<EntityOf<K>> };

export interface EntityNameHeld {
  readonly live: boolean;
  readonly held: string | undefined;
}

export const NOTHING_SAID: EntitySaid = {
  heading: undefined,
  answered: undefined,
  repository: null,
};

const NO_LIVE_NAME: EntityName<Entity> = { live: false, held: () => undefined };

const ANSWERED_NAME: EntityName<Entity> = {
  live: false,
  held: (_entity, _known, { answered }) =>
    answered === undefined ? undefined : `${answered.key} ${answered.title}`,
};

function numberedKey(address: NumberedAddress, repository: string | null): string {
  if (repository !== null && address.repository.toLowerCase() === repository.toLowerCase()) {
    return `#${address.number}`;
  }

  return `${address.repository.split("/")[1] ?? address.repository}#${address.number}`;
}

function numberedName(
  addressOf: (url: string) => NumberedAddress | undefined,
): EntityName<{ readonly url: string }> {
  return {
    live: false,
    held: ({ url }, _known, { answered, repository }) => {
      if (answered !== undefined) return `${answered.key} ${answered.title}`;
      const address = addressOf(url);

      return address === undefined ? undefined : numberedKey(address, repository);
    },
  };
}

function byAgent(words: string, agentId: string, known: KnownNames): string | undefined {
  const agent = known.agents.get(agentId);

  return agent === undefined ? undefined : `${words} ${agent}`;
}

const ENTITY_NAME: EntityNames = {
  [ENTITY_KIND.PLAN]: {
    live: true,
    blank: titlesNothing,
    held: (plan, known) => known.tasks.get(plan.taskId),
  },
  [ENTITY_KIND.SECTION]: { live: true, held: (_section, _known, { heading }) => heading },
  [ENTITY_KIND.VERSION]: {
    live: false,
    held: (version, known) => {
      const taskName = known.tasks.get(version.taskId);

      return taskName === undefined ? undefined : `${taskName}, version ${version.revision}`;
    },
  },
  [ENTITY_KIND.COMMENT]: {
    live: true,
    held: (comment, known) => {
      const pageId = pageOfPlace(comment)?.pageId;
      const page = pageId === undefined ? undefined : known.pages.get(pageId);

      return page === undefined ? undefined : `Comment on ${page}`;
    },
  },
  [ENTITY_KIND.PAGE]: {
    live: true,
    held: (page, known) => known.pages.get(page.pageId),
  },
  [ENTITY_KIND.AGENT]: { live: true, held: (agent, known) => known.agents.get(agent.agentId) },
  [ENTITY_KIND.WORKER]: NO_LIVE_NAME,
  [ENTITY_KIND.APP]: { live: true, held: () => PRODUCT_NAME },
  [ENTITY_KIND.CHANGES]: {
    live: false,
    held: (changes, known) => byAgent("Changes by", changes.agentId, known),
  },
  [ENTITY_KIND.PULL_REQUEST]: numberedName(pullRequestAddressOf),
  [ENTITY_KIND.PULL_REQUEST_THREAD]: NO_LIVE_NAME,
  [ENTITY_KIND.ISSUE]: numberedName(issueAddressOf),
  [ENTITY_KIND.LINK]: ANSWERED_NAME,
  [ENTITY_KIND.MESSAGE]: {
    live: false,
    held: (message, known) => byAgent("Message from", message.agentId, known),
  },
  [ENTITY_KIND.HOME]: NO_LIVE_NAME,
  [ENTITY_KIND.BOARD]: NO_LIVE_NAME,
  [ENTITY_KIND.INBOX]: NO_LIVE_NAME,
  [ENTITY_KIND.INBOX_ITEM]: {
    live: true,
    held: (item, known) => known.inboxItems.get(item.itemId),
  },
  [ENTITY_KIND.AUTOMATIONS]: NO_LIVE_NAME,
  [ENTITY_KIND.AUTOMATION]: {
    live: true,
    held: (automation, known) => known.automations.get(automation.automationId),
  },
  [ENTITY_KIND.AUTOMATION_RUN]: {
    live: false,
    held: (run, known) => known.automations.get(run.automationId),
  },
  [ENTITY_KIND.SETTINGS]: NO_LIVE_NAME,
  [ENTITY_KIND.PERSON]: { live: true, held: (person, known) => known.people.get(person.userId) },
  [ENTITY_KIND.ADMIN]: NO_LIVE_NAME,
  [ENTITY_KIND.FILE]: NO_LIVE_NAME,
  [ENTITY_KIND.FOLDER]: NO_LIVE_NAME,
  [ENTITY_KIND.SERVER]: NO_LIVE_NAME,
  [ENTITY_KIND.TOOL]: NO_LIVE_NAME,
  [ENTITY_KIND.SKILL]: NO_LIVE_NAME,
  [ENTITY_KIND.REPOSITORY]: NO_LIVE_NAME,
  [ENTITY_KIND.WORKSPACE]: NO_LIVE_NAME,
  [ENTITY_KIND.DATE]: NO_LIVE_NAME,
  [ENTITY_KIND.MAC_APP]: NO_LIVE_NAME,
  [ENTITY_KIND.COMPUTER]: NO_LIVE_NAME,
  [ENTITY_KIND.MACHINE]: NO_LIVE_NAME,
  [ENTITY_KIND.SLACK_USER]: NO_LIVE_NAME,
  [ENTITY_KIND.SLACK_USERGROUP]: NO_LIVE_NAME,
};

export const ENTITY_WORD: Readonly<Record<EntityKind, string>> = {
  [ENTITY_KIND.PLAN]: TERM.TASK.one,
  [ENTITY_KIND.SECTION]: TERM.SECTION.one,
  [ENTITY_KIND.VERSION]: "version",
  [ENTITY_KIND.COMMENT]: "comment",
  [ENTITY_KIND.PAGE]: TERM.PAGE.one,
  [ENTITY_KIND.AGENT]: TERM.AGENT.one,
  [ENTITY_KIND.WORKER]: TERM.WORKER.one,
  [ENTITY_KIND.APP]: PRODUCT_NAME,
  [ENTITY_KIND.CHANGES]: "changes",
  [ENTITY_KIND.PULL_REQUEST]: TERM.PULL_REQUEST.one,
  [ENTITY_KIND.PULL_REQUEST_THREAD]: "review thread",
  [ENTITY_KIND.ISSUE]: "issue",
  [ENTITY_KIND.LINK]: "link",
  [ENTITY_KIND.MESSAGE]: "message",
  [ENTITY_KIND.HOME]: "Home",
  [ENTITY_KIND.BOARD]: "tasks",
  [ENTITY_KIND.INBOX]: "Inbox",
  [ENTITY_KIND.INBOX_ITEM]: `Inbox ${TERM.INBOX_ITEM.one}`,
  [ENTITY_KIND.AUTOMATIONS]: "automations",
  [ENTITY_KIND.AUTOMATION]: "automation",
  [ENTITY_KIND.AUTOMATION_RUN]: "automation run",
  [ENTITY_KIND.SETTINGS]: "settings",
  [ENTITY_KIND.PERSON]: TERM.MEMBER.one,
  [ENTITY_KIND.ADMIN]: "admin",
  [ENTITY_KIND.FILE]: TERM.FILE.one,
  [ENTITY_KIND.FOLDER]: "folder",
  [ENTITY_KIND.SERVER]: TERM.INTEGRATION.one,
  [ENTITY_KIND.TOOL]: "tool",
  [ENTITY_KIND.SKILL]: TERM.SKILL.one,
  [ENTITY_KIND.REPOSITORY]: TERM.REPOSITORY.one,
  [ENTITY_KIND.WORKSPACE]: "workspace",
  [ENTITY_KIND.DATE]: "date",
  [ENTITY_KIND.MAC_APP]: "app",
  [ENTITY_KIND.COMPUTER]: "computer",
  [ENTITY_KIND.MACHINE]: "machine",
  [ENTITY_KIND.SLACK_USER]: "Slack user",
  [ENTITY_KIND.SLACK_USERGROUP]: "Slack user group",
};

export function entityWordHeard(kind: EntityKind, name: string): string | undefined {
  const word = ENTITY_WORD[kind];
  const lead = name.slice(0, word.length);
  const said = lead.localeCompare(word, undefined, { sensitivity: "base" }) === 0;
  const whole = !/^[\p{L}\p{N}]/u.test(name.slice(word.length));

  return said && whole ? undefined : word;
}

export function entityKindName(kind: EntityKind): string {
  const word = ENTITY_WORD[kind];

  return `${word.charAt(0).toUpperCase()}${word.slice(1)}`;
}

function asEntity<P extends Entity>(place: P): Entity {
  return place;
}

type DestinationEntities = {
  readonly [K in LinkDestinationKind]: (place: DestinationOf<K>) => Entity;
};

const DESTINATION_ENTITY: DestinationEntities = {
  [LINK_DESTINATION.TASK]: (place) => ({ kind: ENTITY_KIND.PLAN, taskId: place.taskId }),
  [LINK_DESTINATION.SECTION]: (place) => ({
    kind: ENTITY_KIND.SECTION,
    taskId: place.taskId,
    anchor: place.anchor,
  }),
  [LINK_DESTINATION.PAGE]: (place) => ({ ...place, kind: ENTITY_KIND.PAGE }),
  [LINK_DESTINATION.AGENT]: (place) => ({ kind: ENTITY_KIND.AGENT, agentId: place.agentId }),
  [LINK_DESTINATION.PERSON]: (place) => ({ kind: ENTITY_KIND.PERSON, userId: place.userId }),
  [LINK_DESTINATION.COMMENT]: asEntity,
  [LINK_DESTINATION.VERSION]: asEntity,
  [LINK_DESTINATION.WORKER]: asEntity,
  [LINK_DESTINATION.CHANGES]: asEntity,
  [LINK_DESTINATION.PULL_REQUEST_THREAD]: asEntity,
  [LINK_DESTINATION.MESSAGE]: asEntity,
  [LINK_DESTINATION.HOME]: asEntity,
  [LINK_DESTINATION.BOARD]: asEntity,
  [LINK_DESTINATION.INBOX]: asEntity,
  [LINK_DESTINATION.INBOX_ITEM]: asEntity,
  [LINK_DESTINATION.AUTOMATIONS]: asEntity,
  [LINK_DESTINATION.AUTOMATION]: asEntity,
  [LINK_DESTINATION.AUTOMATION_RUN]: asEntity,
  [LINK_DESTINATION.SETTINGS]: asEntity,
  [LINK_DESTINATION.ADMIN]: asEntity,
};

function destinationEntity<K extends LinkDestinationKind>(
  kind: K,
  place: DestinationOf<K>,
): Entity {
  return DESTINATION_ENTITY[kind](place);
}

function nameOf<K extends EntityKind>(
  kind: K,
  entity: EntityOf<K>,
  known: KnownNames,
  said: EntitySaid,
): EntityNameHeld {
  const { live, held, blank } = ENTITY_NAME[kind];
  const name = held(entity, known, said);
  const placeholder = name !== undefined && blank !== undefined && blank(name);

  return { live: live && !placeholder, held: name };
}

export function entityOfMention(mention: Mention): Entity {
  if (mention.kind !== MENTION_KIND.LINK) return mention;

  if (pullRequestAddressOf(mention.url) !== undefined) {
    return { kind: ENTITY_KIND.PULL_REQUEST, url: mention.url };
  }

  if (issueAddressOf(mention.url) !== undefined) {
    return { kind: ENTITY_KIND.ISSUE, url: mention.url };
  }

  return mention;
}

export function entityOfDestination(place: LinkDestination): Entity {
  return destinationEntity(place.kind, place);
}

export function entityName(entity: Entity, known: KnownNames, said: EntitySaid): EntityNameHeld {
  return nameOf(entity.kind, entity, known, said);
}
