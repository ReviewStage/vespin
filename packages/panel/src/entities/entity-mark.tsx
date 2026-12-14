import { computerAppNamed } from "@repo/features/agent-parts";
import { CHECK_SUMMARY } from "@repo/features/agent-wire";
import { fileName } from "@repo/features/code-ref-words";
import {
  ENTITY_KIND,
  type Entity,
  type EntityKind,
  type EntityOf,
  type KnownNames,
} from "@repo/features/entity-kind";
import { agentGlyphState, GLYPH_STATE } from "@repo/features/glyph-state";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import type { LinkStanding } from "@repo/features/link-standing-model";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import type { MessagePreview } from "@repo/features/message-preview-wire";
import { workspaceOfSlug } from "@repo/features/workspace-wire";
import { AppIcon, ProviderMark } from "@repo/ui";
import {
  ACTOR_KIND,
  ACTOR_STATE,
  type Actor,
  APP_ACTOR,
  SOMEONE_REASON,
} from "@repo/ui/actor-model";
import { MANAGER_FACE_SIZE, ManagerFace } from "@repo/ui/manager-face";

import type { ReactNode } from "react";
import { ACTOR_SIZE, ActorGlyph, ActorMark, automationActor } from "../actor-ref.js";
import { useAutomation } from "../automation-directory.js";
import { TILE_SIZE, WorkspaceTile } from "../desktop/workspace-tile.js";
import { usePerson } from "../member-directory.js";
import { providerOf } from "../tasks/agent-model.js";
import { useComputerApps } from "../tasks/agent-pictures.js";
import { FileTypeIcon } from "../tasks/file-type-icon.js";
import { IssueMark } from "../tasks/issue-mark.js";
import { LinkDirectory, WorkspaceDirectory } from "../tasks/link-workspace.js";
import { useMacAppIconAddress } from "../tasks/mac-app-card.js";
import { ReadAgentModel } from "../tasks/mentioned-agent-card.js";
import { usePreviewPerson } from "../tasks/message-author.js";
import { LINKED_PREVIEW, useChipPreview } from "../tasks/message-preview-read.js";
import { PullRequestMark } from "../tasks/pull-request-mark.js";
import { SkillMark } from "../tasks/skill-ref.js";
import { AgentGlyph, AgentMark, PlanGlyph } from "../tasks/tab-look.js";
import { useAgentFace, useAgentStatus, useTaskStatus } from "../tasks/use-known-names.js";
import { useTaskReadIn } from "../tasks/use-task-outside.js";
import { MachineMark } from "../tasks/workspace-machines.js";
import { selectWorkspaces, useAppStateSlice } from "../use-app-state.js";
import { EntityGlyph } from "./entity-glyph.js";

export interface EntityMarkAt {
  readonly name: string;
  readonly known: KnownNames;
  readonly workspace: string;
  readonly tiles: AgentTiles | undefined;
  readonly standing: LinkStanding | undefined;
}

export interface AgentTiles {
  readonly tileOf: (agentId: string) => Actor | undefined;
}

type EntityMark<T> = (entity: T, at: EntityMarkAt) => ReactNode;

type EntityMarks = { readonly [K in EntityKind]: EntityMark<EntityOf<K>> };

function PlanMark({ taskId }: { taskId: string }): React.JSX.Element {
  useTaskReadIn(taskId);

  return <PlanGlyph status={useTaskStatus(taskId)} />;
}

function harnessMark(model: string | undefined): ReactNode {
  return <AgentMark provider={model === undefined ? undefined : providerOf(model)} />;
}

function KnownAgentMark({ agentId, at }: { agentId: string; at: EntityMarkAt }): ReactNode {
  const model = at.known.agentModels.get(agentId);
  const status = useAgentStatus(agentId);

  if (model !== undefined && status !== undefined) return <AgentGlyph agent={{ model, status }} />;

  if (model !== undefined) return harnessMark(model);

  return <ReadAgentModel agentId={agentId}>{harnessMark}</ReadAgentModel>;
}

function AgentEntityMark({
  agent,
  at,
}: {
  agent: EntityOf<typeof ENTITY_KIND.AGENT>;
  at: EntityMarkAt;
}): React.JSX.Element {
  const { tiles } = at;
  const tile = tiles?.tileOf(agent.agentId);
  const face = useAgentFace(agent.agentId);
  const status = useAgentStatus(agent.agentId);

  if (face !== undefined) {
    return (
      <ManagerFace
        face={face}
        size={MANAGER_FACE_SIZE.WORDS}
        working={status !== undefined && agentGlyphState(status) === GLYPH_STATE.WORKING}
      />
    );
  }

  const harnessless =
    tile === undefined || (tile.kind === ACTOR_KIND.AGENT && tile.provider === undefined);

  return harnessless ? (
    <KnownAgentMark agentId={agent.agentId} at={at} />
  ) : (
    <ActorGlyph actor={tile} />
  );
}

function PersonFace({ userId, name }: { userId: string; name: string }): React.JSX.Element {
  const person = usePerson({ userId, name });

  return <ActorMark actor={person} size={ACTOR_SIZE.INLINE} />;
}

function SlackUserMark({ name, avatar }: { name: string; avatar: string | undefined }): ReactNode {
  if (avatar === undefined) return <ProviderMark provider={INTEGRATION_PROVIDER.SLACK} />;

  const actor: Actor = {
    kind: ACTOR_KIND.SOMEONE,
    reason: SOMEONE_REASON.UNNAMED,
    name,
    pictureUrl: avatar,
  };

  return <ActorMark actor={actor} size={ACTOR_SIZE.INLINE} />;
}

function PersonMark({
  userId,
  name,
  workspace,
}: {
  userId: string;
  name: string;
  workspace: string;
}): React.JSX.Element {
  const listed = useAppStateSlice(selectWorkspaces);
  const named = listed === undefined ? undefined : workspaceOfSlug(listed, workspace);
  const face = <PersonFace userId={userId} name={name} />;

  return named === undefined ? (
    face
  ) : (
    <WorkspaceDirectory workspace={named}>{face}</WorkspaceDirectory>
  );
}

function AutomationTile({
  automationId,
  name,
}: {
  automationId: string;
  name: string;
}): React.JSX.Element {
  const known = useAutomation(automationId);

  return (
    <ActorGlyph
      actor={
        known === undefined
          ? { kind: ACTOR_KIND.AUTOMATION, name, state: ACTOR_STATE.REST }
          : automationActor(known.automation)
      }
    />
  );
}

function WorkspaceMark({ slug }: { slug: string }): React.JSX.Element {
  const workspaces = useAppStateSlice(selectWorkspaces);
  const listed = workspaces === undefined ? undefined : workspaceOfSlug(workspaces, slug);

  return <WorkspaceTile workspace={listed ?? { id: slug, name: slug }} size={TILE_SIZE.INLINE} />;
}

function MacAppMark({
  app,
  machine,
}: {
  app: string;
  machine: string | undefined;
}): React.JSX.Element {
  const apps = useComputerApps();
  const kept = (computerAppNamed(apps, app, machine) ?? computerAppNamed(apps, app))?.icon;

  return <AppIcon src={useMacAppIconAddress(app, kept)} />;
}

function PreviewPersonMark({ preview }: { preview: MessagePreview }): ReactNode {
  const person = usePreviewPerson(preview);

  return person === undefined ? null : <ActorMark actor={person} size={ACTOR_SIZE.INLINE} />;
}

function MessageEntityMark({
  message,
  at,
}: {
  message: EntityOf<typeof ENTITY_KIND.MESSAGE>;
  at: EntityMarkAt;
}): ReactNode {
  const preview = useChipPreview({ agentId: message.agentId, messageId: message.messageId });

  if (preview.state !== LINKED_PREVIEW.SHOWN) {
    return <EntityGlyph kind={ENTITY_KIND.MESSAGE} />;
  }

  if (preview.preview.authorKind === MANAGER_CHAT_AUTHOR.PERSON) {
    return (
      <LinkDirectory workspace={at.workspace}>
        <PreviewPersonMark preview={preview.preview} />
      </LinkDirectory>
    );
  }

  return <AgentEntityMark agent={{ kind: ENTITY_KIND.AGENT, agentId: message.agentId }} at={at} />;
}

const AUTOMATION_MARK: EntityMark<
  EntityOf<typeof ENTITY_KIND.AUTOMATION | typeof ENTITY_KIND.AUTOMATION_RUN>
> = (automation, at) => <AutomationTile automationId={automation.automationId} name={at.name} />;

const SERVER_MARK: EntityMark<EntityOf<typeof ENTITY_KIND.SERVER | typeof ENTITY_KIND.TOOL>> = (
  server,
) =>
  "server" in server ? (
    <EntityGlyph kind={ENTITY_KIND.SERVER} />
  ) : (
    <ProviderMark provider={server.provider} />
  );

const ENTITY_MARK: EntityMarks = {
  [ENTITY_KIND.PLAN]: (plan) => <PlanMark taskId={plan.taskId} />,
  [ENTITY_KIND.SECTION]: () => <EntityGlyph kind={ENTITY_KIND.SECTION} />,
  [ENTITY_KIND.VERSION]: (version) => <PlanMark taskId={version.taskId} />,
  [ENTITY_KIND.COMMENT]: () => <EntityGlyph kind={ENTITY_KIND.COMMENT} />,
  [ENTITY_KIND.PAGE]: () => <EntityGlyph kind={ENTITY_KIND.PAGE} />,
  [ENTITY_KIND.AGENT]: (agent, at) => <AgentEntityMark agent={agent} at={at} />,
  [ENTITY_KIND.WORKER]: () => <EntityGlyph kind={ENTITY_KIND.WORKER} />,
  [ENTITY_KIND.APP]: () => <ActorMark actor={APP_ACTOR} size={ACTOR_SIZE.INLINE} />,
  [ENTITY_KIND.CHANGES]: () => <EntityGlyph kind={ENTITY_KIND.CHANGES} />,
  [ENTITY_KIND.PULL_REQUEST]: (_pullRequest, { standing }) =>
    standing?.pullRequest === undefined ? (
      <EntityGlyph kind={ENTITY_KIND.PULL_REQUEST} />
    ) : (
      <PullRequestMark pullRequest={{ ...standing.pullRequest, checks: CHECK_SUMMARY.NONE }} />
    ),
  [ENTITY_KIND.PULL_REQUEST_THREAD]: () => <EntityGlyph kind={ENTITY_KIND.PULL_REQUEST_THREAD} />,
  [ENTITY_KIND.ISSUE]: (_issue, { standing }) =>
    standing?.issue === undefined ? (
      <EntityGlyph kind={ENTITY_KIND.ISSUE} />
    ) : (
      <IssueMark issue={standing.issue} />
    ),
  [ENTITY_KIND.LINK]: (link) => (
    <ProviderMark provider={"site" in link ? link.site : link.provider} />
  ),
  [ENTITY_KIND.MESSAGE]: (message, at) => <MessageEntityMark message={message} at={at} />,
  [ENTITY_KIND.HOME]: () => <EntityGlyph kind={ENTITY_KIND.HOME} />,
  [ENTITY_KIND.BOARD]: () => <EntityGlyph kind={ENTITY_KIND.BOARD} />,
  [ENTITY_KIND.INBOX]: () => <EntityGlyph kind={ENTITY_KIND.INBOX} />,
  [ENTITY_KIND.INBOX_ITEM]: () => <EntityGlyph kind={ENTITY_KIND.INBOX} />,
  [ENTITY_KIND.AUTOMATIONS]: () => <EntityGlyph kind={ENTITY_KIND.AUTOMATIONS} />,
  [ENTITY_KIND.AUTOMATION]: AUTOMATION_MARK,
  [ENTITY_KIND.AUTOMATION_RUN]: AUTOMATION_MARK,
  [ENTITY_KIND.SETTINGS]: () => <EntityGlyph kind={ENTITY_KIND.SETTINGS} />,
  [ENTITY_KIND.PERSON]: (person, at) => (
    <PersonMark userId={person.userId} name={at.name} workspace={at.workspace} />
  ),
  [ENTITY_KIND.ADMIN]: () => <EntityGlyph kind={ENTITY_KIND.ADMIN} />,
  [ENTITY_KIND.FILE]: (file) => <FileTypeIcon name={fileName(file.path)} />,
  [ENTITY_KIND.FOLDER]: () => <EntityGlyph kind={ENTITY_KIND.FOLDER} />,
  [ENTITY_KIND.SERVER]: SERVER_MARK,
  [ENTITY_KIND.TOOL]: SERVER_MARK,
  [ENTITY_KIND.SKILL]: () => <SkillMark />,
  [ENTITY_KIND.REPOSITORY]: () => <EntityGlyph kind={ENTITY_KIND.REPOSITORY} />,
  [ENTITY_KIND.WORKSPACE]: (workspace) => <WorkspaceMark slug={workspace.workspace} />,
  [ENTITY_KIND.DATE]: () => <EntityGlyph kind={ENTITY_KIND.DATE} />,
  [ENTITY_KIND.MAC_APP]: (macApp) => <MacAppMark app={macApp.app} machine={macApp.machine} />,
  [ENTITY_KIND.COMPUTER]: () => <EntityGlyph kind={ENTITY_KIND.COMPUTER} />,
  [ENTITY_KIND.MACHINE]: (machine, at) => (
    <MachineMark machineId={machine.machineId} workspace={at.workspace} />
  ),
  [ENTITY_KIND.SLACK_USER]: (slackUser, at) => (
    <SlackUserMark name={at.name} avatar={slackUser.avatar} />
  ),
};

function markOf<K extends EntityKind>(kind: K, entity: EntityOf<K>, at: EntityMarkAt): ReactNode {
  return ENTITY_MARK[kind](entity, at);
}

export function entityMark(entity: Entity, at: EntityMarkAt): ReactNode {
  return markOf(entity.kind, entity, at);
}
