import { AGENT_MACHINE, type AgentSummary } from "@repo/features/agent-wire";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import type { CatalogModel } from "@repo/features/models-wire";
import { TASKS_READ } from "@repo/features/tasks-view";
import { managesWorkspace } from "@repo/features/workspace-role";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import {
  BANNER_LOOK,
  CircleCheckIcon,
  GLYPH_INK,
  GlyphSlot,
  LIST_ROW_TITLE_LINES,
  LIST_VARIANT,
  List,
  ListRow,
  MARK_PROVIDER,
  NoticeCard,
  ProviderMark,
  STATUS_TONE,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { type ReactNode, useMemo } from "react";
import { useDraftWriter } from "../composer-drafts.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { repositoryListsQuery, sandboxSetupHeldQuery, useHeld } from "../live-reads.js";
import { useMemberDirectory } from "../member-directory.js";
import { usePhoneRoom } from "../stage-room.js";
import {
  AGENTS_LISTED,
  selectAgentsListed,
  selectListedTasks,
  useAppStateSlice,
} from "../use-app-state.js";
import type { ConnectFailure } from "./agent-model.js";
import { askChiefComposer } from "./chief-composer.js";
import { agentLeftOf } from "./chief-setup.js";
import {
  CHIEF_ASK_KIND,
  CHIEF_START,
  CHIEF_START_SHOWN,
  type ChiefAsk,
  type ChiefStartShown,
  chiefAsks,
  chiefStartShown,
  environmentAsk,
  firstTaskAsk,
  MANAGERS_ASK,
} from "./chief-welcome-model.js";
import { useConnectAgent } from "./connect-agent-banner.js";
import { type Hired, HiredTeam, HireTeam, type TeamHire } from "./hire-team.js";
import {
  type RepositoryMend,
  RepositoryMendDetail,
  useRepositoryMend,
} from "./no-repositories-banner.js";
import { useRepositoryChooser } from "./task-repository-menus.js";
import { agentDraftPlace } from "./use-agent-composer.js";
import { useWorkspaceManagers } from "./workspace-managers.js";

const NO_REPOSITORIES: readonly string[] = [];

const selectWorkspaces = (state: AppStateSnapshot) => selectListedTasks(state).workspaces;

const selectWorkspacesUnread = (state: AppStateSnapshot): boolean => {
  const read = selectListedTasks(state).workspacesStatus;

  return read !== TASKS_READ.READY && read !== TASKS_READ.FAILED;
};

const ASK_GLYPH = {
  [CHIEF_ASK_KIND.MANAGERS]: <GLYPH.MANAGER />,
  [CHIEF_ASK_KIND.ENVIRONMENT]: <GLYPH.CLOUD />,
  [CHIEF_ASK_KIND.ISSUES]: <EntityGlyph kind={ENTITY_KIND.ISSUE} />,
  [CHIEF_ASK_KIND.PULL_REQUESTS]: <EntityGlyph kind={ENTITY_KIND.PULL_REQUEST} />,
  [CHIEF_ASK_KIND.RED_MAIN]: <GLYPH.CHECKS />,
  [CHIEF_ASK_KIND.DIGEST]: <EntityGlyph kind={ENTITY_KIND.AUTOMATION} />,
} as const satisfies Record<ChiefAsk["kind"], ReactNode>;

export interface ChiefStart {
  readonly shown: ChiefStartShown;
  readonly reading: boolean;
  readonly managersLeft: boolean | undefined;
  readonly environmentLeft: boolean | undefined;
  readonly manages: boolean | undefined;
  readonly unpaid: ConnectFailure | undefined;
  readonly models: readonly CatalogModel[] | undefined;
  readonly mend: RepositoryMend | undefined;
  readonly repositoryLeft: boolean | undefined;
  readonly repositories: readonly string[];
}

export function useChiefStart(
  agent: Pick<AgentSummary, "model" | "machine">,
  models: readonly CatalogModel[] | undefined,
  modelsFailed: boolean,
  written: boolean,
  empty: boolean,
  hears: boolean,
): ChiefStart {
  const { workspaceId } = useMemberDirectory();
  const chooser = useRepositoryChooser(hears ? workspaceId : undefined);
  const mend = useRepositoryMend(chooser);

  const workspace = useAppStateSlice(selectWorkspaces)?.find((each) => each.id === chooser.scope);
  const workspacesUnread = useAppStateSlice(selectWorkspacesUnread) !== false;
  const manages = workspace === undefined ? undefined : managesWorkspace(workspace);

  const repositoryLists = useHeld(repositoryListsQuery(hears ? chooser.scope : undefined));
  const listed = heldValue(repositoryLists);

  const agentsListed = useAppStateSlice(selectAgentsListed);

  const { managers } = useWorkspaceManagers(
    chooser.scope,
    hears,
    agentsListed === AGENTS_LISTED.CARRIED,
  );

  const environmentRead = useHeld(sandboxSetupHeldQuery(hears ? chooser.scope : undefined));
  const environment = heldValue(environmentRead);

  const unpaid = agentLeftOf(agent, models);

  const repositories = useMemo(
    () =>
      listed === undefined
        ? NO_REPOSITORIES
        : [...listed.repositories]
            .sort(
              (one, other) => (other.pushedAt ?? other.updatedAt) - (one.pushedAt ?? one.updatedAt),
            )
            .map((repository) => repository.fullName),
    [listed],
  );

  const repositoryLeft = listed === undefined ? undefined : listed.repositories.length === 0;

  const modelsUnread = models === undefined && agent.machine !== AGENT_MACHINE.DEVICE;

  const managersLeft = managers === undefined ? undefined : managers.length === 0;

  const environmentLeft =
    manages === false
      ? false
      : manages === undefined || environment === undefined
        ? undefined
        : environment.install === null && environment.setups.length === 0;

  const state = {
    managersLeft,
    environmentLeft,
    agentLeft: modelsUnread ? undefined : unpaid !== undefined,
    repositoryLeft,
    written,
    empty,
  };

  return {
    shown: hears ? chiefStartShown(state) : CHIEF_START_SHOWN.NONE,
    reading:
      hears &&
      ((modelsUnread && !modelsFailed) ||
        (chooser.scope !== undefined &&
          ((manages === undefined && workspacesUnread) ||
            (managers === undefined && agentsListed !== AGENTS_LISTED.FAILED) ||
            (environmentLeft === undefined && environmentRead.standing === HELD_STANDING.NEVER) ||
            repositoryLists.standing === HELD_STANDING.NEVER))),
    managersLeft,
    environmentLeft,
    manages,
    unpaid,
    models,
    mend,
    repositoryLeft,
    repositories,
  };
}

function useFill(agentId: string, taskId: string | null): (words: string) => void {
  const drafts = useDraftWriter();

  return (words) => {
    drafts.update(agentDraftPlace(taskId, agentId, undefined), (was) => ({ ...was, text: words }));
    askChiefComposer();
  };
}

function AskTitle({ ask }: { ask: ChiefAsk }): React.JSX.Element {
  return (
    <>
      {ask.lead}
      {ask.repository === undefined ? null : <ReplayPrivate>{ask.repository}</ReplayPrivate>}
      {ask.rest}
    </>
  );
}

function Asks({
  repositories,
  fill,
}: {
  repositories: readonly string[];
  fill: (words: string) => void;
}): React.JSX.Element {
  const narrow = usePhoneRoom();

  return (
    <List label={CHIEF_START.ASKS_TITLE} variant={LIST_VARIANT.CARD}>
      {chiefAsks(repositories).map((ask) => (
        <ListRow
          key={ask.kind}
          leading={ASK_GLYPH[ask.kind]}
          title={<AskTitle ask={ask} />}
          titleLines={narrow ? LIST_ROW_TITLE_LINES.TWO : LIST_ROW_TITLE_LINES.ONE}
          description={narrow ? undefined : ask.what}
          chevron
          onPress={() => fill(ask.words)}
        />
      ))}
    </List>
  );
}

const CONNECT_FIRST = "Send waits until it's connected.";

function AgentStep({
  models,
  unpaid,
}: {
  models: readonly CatalogModel[];
  unpaid: ConnectFailure;
}): React.JSX.Element {
  const connect = useConnectAgent(models, unpaid);

  return (
    <ListRow
      leading={<EntityGlyph kind={ENTITY_KIND.AGENT} />}
      title={CHIEF_START.AGENT}
      description={connect.offered.length === 1 ? CONNECT_FIRST : undefined}
      chevron
      onPress={() => connect.connect(connect.offered.length === 1 ? connect.offered[0] : undefined)}
    />
  );
}

function GitHubStep({ mend }: { mend: RepositoryMend }): React.JSX.Element {
  return (
    <ListRow
      leading={<ProviderMark provider={MARK_PROVIDER.GITHUB} />}
      title={mend.state.label}
      description={<RepositoryMendDetail mend={mend} />}
      descriptionWraps
      chevron
      onPress={mend.open}
    />
  );
}

function DoneStep({ title }: { title: string }): React.JSX.Element {
  return (
    <ListRow
      leading={
        <GlyphSlot ink={GLYPH_INK.COMPLETE}>
          <CircleCheckIcon />
        </GlyphSlot>
      }
      title={title}
      muted
    />
  );
}

function AskStep({
  title,
  ask,
  left,
  fill,
}: {
  title: string;
  ask: ChiefAsk;
  left: boolean | undefined;
  fill: (words: string) => void;
}): React.JSX.Element | null {
  if (left === undefined) return null;

  if (!left) return <DoneStep title={title} />;

  return (
    <ListRow
      leading={ASK_GLYPH[ask.kind]}
      title={title}
      description={<AskTitle ask={ask} />}
      chevron
      onPress={() => fill(ask.words)}
    />
  );
}

function Checklist({
  start,
  fill,
}: {
  start: ChiefStart;
  fill: (words: string) => void;
}): React.JSX.Element {
  const { unpaid, models, mend, repositoryLeft } = start;
  const first = firstTaskAsk(start.repositories);

  return (
    <List label={CHIEF_START.SETUP_TITLE} variant={LIST_VARIANT.CARD}>
      {unpaid === undefined || models === undefined ? (
        <DoneStep title={CHIEF_START.AGENT} />
      ) : (
        <AgentStep models={models} unpaid={unpaid} />
      )}
      {repositoryLeft === false ? (
        <DoneStep title={CHIEF_START.GITHUB} />
      ) : mend === undefined ? null : (
        <GitHubStep mend={mend} />
      )}
      <AskStep
        title={CHIEF_START.MANAGERS}
        ask={MANAGERS_ASK}
        left={start.managersLeft}
        fill={fill}
      />
      {start.manages ? (
        <AskStep
          title={CHIEF_START.ENVIRONMENT}
          ask={environmentAsk(start.repositories)}
          left={start.environmentLeft}
          fill={fill}
        />
      ) : null}
      <ListRow
        leading={<EntityGlyph kind={ENTITY_KIND.PLAN} />}
        title={CHIEF_START.FIRST_TASK}
        description={<AskTitle ask={first} />}
        chevron
        onPress={() => fill(first.words)}
      />
    </List>
  );
}

function StartCard({ title, children }: { title: string; children: ReactNode }): React.JSX.Element {
  return (
    <div className="max-w-channel-card">
      <NoticeCard look={BANNER_LOOK.CARD} tone={STATUS_TONE.WORKING} title={title}>
        <div className="flex min-w-0 flex-col pt-control-gap">{children}</div>
      </NoticeCard>
    </div>
  );
}

function Connections({ start }: { start: ChiefStart }): React.JSX.Element | null {
  const { unpaid, models, mend, repositoryLeft } = start;
  const agentLeft = unpaid !== undefined && models !== undefined;
  const githubLeft = repositoryLeft === true && mend !== undefined;

  if (!agentLeft && !githubLeft) return null;

  return (
    <List label={CHIEF_START.SETUP_TITLE} variant={LIST_VARIANT.CARD}>
      {agentLeft ? <AgentStep models={models} unpaid={unpaid} /> : null}
      {githubLeft ? <GitHubStep mend={mend} /> : null}
    </List>
  );
}

export function ChiefStartCard({
  agentId,
  taskId,
  start,
  hire,
  hiring,
  hired,
  suggest,
}: {
  agentId: string;
  taskId: string | null;
  start: ChiefStart;
  hire: TeamHire;
  hiring: boolean;
  hired: readonly Hired[];
  suggest: ((words: string) => void) | undefined;
}): React.JSX.Element | null {
  const fill = useFill(agentId, taskId);

  if (hiring) {
    return (
      <HireTeam
        hire={hire}
        connections={<Connections start={start} />}
        unpaid={start.unpaid !== undefined}
        suggest={
          suggest === undefined || start.repositoryLeft !== false
            ? undefined
            : () => suggest(MANAGERS_ASK.words)
        }
      />
    );
  }

  if (hired.length > 0) return <HiredTeam hired={hired} />;

  if (start.shown === CHIEF_START_SHOWN.NONE) return null;
  const checklist = start.shown === CHIEF_START_SHOWN.CHECKLIST;

  return (
    <StartCard title={checklist ? CHIEF_START.SETUP_TITLE : CHIEF_START.ASKS_TITLE}>
      {checklist ? (
        <Checklist start={start} fill={fill} />
      ) : (
        <Asks repositories={start.repositories} fill={fill} />
      )}
    </StartCard>
  );
}
