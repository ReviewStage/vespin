import { shortCommit } from "@repo/features/code-ref-words";
import {
  ENTITY_KIND,
  type Entity,
  type EntityKind,
  type EntityOf,
} from "@repo/features/entity-kind";
import type { MentionLines } from "@repo/features/mention-link";
import { HoverCardSkeleton } from "@repo/ui";
import type { ReactNode } from "react";
import { tabCard } from "../desktop/tab-card.js";
import {
  AutomationChipCard,
  MessageChipCard,
  PageChipCard,
  PersonChipCard,
  SectionChipCard,
  UnreadMessageCard,
  UnreadPageCard,
  VersionChipCard,
} from "../tasks/chip-cards.js";
import { FileCard } from "../tasks/file-ref.js";
import { InboxItemChipCard } from "../tasks/inbox-item-chip.js";
import { LinkChipCard } from "../tasks/link-preview-card.js";
import { MacAppMentionCard } from "../tasks/mac-app-card.js";
import {
  AgentPullRequestChipCard,
  MentionedAgentCard,
  PullRequestChipCard,
} from "../tasks/mentioned-agent-card.js";
import { ServerCard } from "../tasks/server-card.js";
import { TAB_KIND } from "../tasks/tab-look.js";
import { MachineChipCard } from "../tasks/workspace-machines.js";

export interface EntityCardAt {
  readonly own: ReactNode;
  readonly glyph: ReactNode;
  readonly name: string;
  readonly workspace: string;
  readonly wordsWorkspaceId: string | undefined;
  readonly repository: string | undefined;
  readonly gone: string | undefined;
  readonly threadRoot?: string | undefined;
}

type EntityCard<T> = (entity: T, at: EntityCardAt) => ReactNode;

type EntityCards = { readonly [K in EntityKind]: EntityCard<EntityOf<K>> };

const DEFAULT_BRANCH_WORDS = "On the default branch";

const OWN_CARD: EntityCard<Entity> = (_entity, at) => at.own;

function linesNote(lines: MentionLines | undefined): string | undefined {
  if (lines === undefined) return undefined;

  const span =
    lines.startLine === lines.endLine
      ? `Line ${lines.startLine}`
      : `Lines ${lines.startLine}–${lines.endLine}`;

  return `${span} at ${shortCommit(lines.commit)}`;
}

function reading(at: EntityCardAt): ReactNode {
  return <HoverCardSkeleton glyph={at.glyph} name={at.name} />;
}

const SERVER_CARD: EntityCard<EntityOf<typeof ENTITY_KIND.SERVER | typeof ENTITY_KIND.TOOL>> = (
  server,
  at,
) =>
  "server" in server ? (
    at.own
  ) : (
    <ServerCard provider={server.provider} connection={server.connection} />
  );

const AUTOMATION_CARD: EntityCard<
  EntityOf<typeof ENTITY_KIND.AUTOMATION | typeof ENTITY_KIND.AUTOMATION_RUN>
> = (automation, at) => (
  <AutomationChipCard
    automationId={automation.automationId}
    workspace={at.workspace}
    wordsWorkspaceId={at.wordsWorkspaceId}
    reading={reading(at)}
    fallback={at.own}
  />
);

const ENTITY_CARD: EntityCards = {
  [ENTITY_KIND.PLAN]: (plan, at) =>
    tabCard({ kind: TAB_KIND.PLAN, taskId: plan.taskId, name: at.name }),
  [ENTITY_KIND.SECTION]: (section, at) => (
    <SectionChipCard
      taskId={section.taskId}
      anchor={section.anchor}
      name={at.name}
      gone={at.gone}
      fallback={at.own}
    />
  ),
  [ENTITY_KIND.VERSION]: (version, at) => (
    <VersionChipCard taskId={version.taskId} revision={version.revision} fallback={at.own} />
  ),
  [ENTITY_KIND.COMMENT]: OWN_CARD,
  [ENTITY_KIND.PAGE]: (page, at) => (
    <PageChipCard
      place={"taskId" in page ? { taskId: page.taskId } : { agentId: page.agentId }}
      pageId={page.pageId}
      reading={reading(at)}
      fallback={<UnreadPageCard glyph={at.glyph} name={at.name} />}
    />
  ),
  [ENTITY_KIND.AGENT]: (agent, at) => (
    <MentionedAgentCard agentId={agent.agentId} reading={reading(at)} fallback={at.own} />
  ),
  [ENTITY_KIND.WORKER]: OWN_CARD,
  [ENTITY_KIND.APP]: () => undefined,
  [ENTITY_KIND.CHANGES]: (changes, at) => (
    <AgentPullRequestChipCard
      agentId={changes.agentId}
      taskId={changes.taskId}
      reading={reading(at)}
      fallback={at.own}
    />
  ),
  [ENTITY_KIND.PULL_REQUEST]: (pullRequest, at) => (
    <PullRequestChipCard url={pullRequest.url} reading={reading(at)} fallback={at.own} />
  ),
  [ENTITY_KIND.PULL_REQUEST_THREAD]: OWN_CARD,
  [ENTITY_KIND.ISSUE]: OWN_CARD,
  [ENTITY_KIND.LINK]: (link, at) => (
    <LinkChipCard href={link.url} glyph={at.glyph} name={at.name} fallback={at.own} />
  ),
  [ENTITY_KIND.MESSAGE]: (message, at) => (
    <MessageChipCard
      agentId={message.agentId}
      messageId={message.messageId}
      workspace={at.workspace}
      threadRoot={at.threadRoot}
      reading={reading(at)}
      fallback={<UnreadMessageCard glyph={at.glyph} name={at.name} />}
    />
  ),
  [ENTITY_KIND.HOME]: OWN_CARD,
  [ENTITY_KIND.BOARD]: OWN_CARD,
  [ENTITY_KIND.INBOX]: OWN_CARD,
  [ENTITY_KIND.INBOX_ITEM]: (item, at) => <InboxItemChipCard place={item} fallback={at.own} />,
  [ENTITY_KIND.AUTOMATIONS]: OWN_CARD,
  [ENTITY_KIND.AUTOMATION]: AUTOMATION_CARD,
  [ENTITY_KIND.AUTOMATION_RUN]: AUTOMATION_CARD,
  [ENTITY_KIND.SETTINGS]: OWN_CARD,
  [ENTITY_KIND.PERSON]: (person, at) => (
    <PersonChipCard
      userId={person.userId}
      workspace={at.workspace}
      reading={reading(at)}
      fallback={at.own}
    />
  ),
  [ENTITY_KIND.ADMIN]: OWN_CARD,
  [ENTITY_KIND.FILE]: (file, at) => (
    <FileCard
      path={file.path}
      repository={at.repository}
      note={linesNote(file.lines) ?? branchNote(at.repository)}
    />
  ),
  [ENTITY_KIND.FOLDER]: OWN_CARD,
  [ENTITY_KIND.SERVER]: SERVER_CARD,
  [ENTITY_KIND.TOOL]: SERVER_CARD,
  [ENTITY_KIND.SKILL]: OWN_CARD,
  [ENTITY_KIND.REPOSITORY]: OWN_CARD,
  [ENTITY_KIND.WORKSPACE]: OWN_CARD,
  [ENTITY_KIND.DATE]: OWN_CARD,
  [ENTITY_KIND.MAC_APP]: (macApp, at) => (
    <MacAppMentionCard
      app={macApp.app}
      machineId={macApp.machine}
      name={at.name}
      wordsWorkspaceId={at.wordsWorkspaceId}
    />
  ),
  [ENTITY_KIND.COMPUTER]: OWN_CARD,
  [ENTITY_KIND.MACHINE]: (machine, at) => (
    <MachineChipCard machineId={machine.machineId} workspace={at.workspace} name={at.name} />
  ),
  [ENTITY_KIND.SLACK_USER]: OWN_CARD,
  [ENTITY_KIND.SLACK_USERGROUP]: OWN_CARD,
};

function cardOf<K extends EntityKind>(kind: K, entity: EntityOf<K>, at: EntityCardAt): ReactNode {
  return ENTITY_CARD[kind](entity, at);
}

export function branchNote(repository: string | undefined): string | undefined {
  return repository === undefined ? undefined : DEFAULT_BRANCH_WORDS;
}

export function entityHasCard(entity: Entity, hasOwn: boolean): boolean {
  switch (entity.kind) {
    case ENTITY_KIND.APP:
      return false;
    case ENTITY_KIND.COMMENT:
    case ENTITY_KIND.WORKER:
    case ENTITY_KIND.PULL_REQUEST_THREAD:
    case ENTITY_KIND.ISSUE:
    case ENTITY_KIND.LINK:
    case ENTITY_KIND.HOME:
    case ENTITY_KIND.BOARD:
    case ENTITY_KIND.INBOX:
    case ENTITY_KIND.AUTOMATIONS:
    case ENTITY_KIND.SETTINGS:
    case ENTITY_KIND.ADMIN:
    case ENTITY_KIND.FOLDER:
    case ENTITY_KIND.SKILL:
    case ENTITY_KIND.REPOSITORY:
    case ENTITY_KIND.WORKSPACE:
    case ENTITY_KIND.DATE:
    case ENTITY_KIND.COMPUTER:
    case ENTITY_KIND.SLACK_USER:
    case ENTITY_KIND.SLACK_USERGROUP:
      return hasOwn;
    case ENTITY_KIND.SERVER:
    case ENTITY_KIND.TOOL:
      return "server" in entity ? hasOwn : true;
    default:
      return true;
  }
}

export function entityCard(entity: Entity, at: EntityCardAt): ReactNode {
  return cardOf(entity.kind, entity, at);
}
