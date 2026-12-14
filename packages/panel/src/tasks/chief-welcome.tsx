import { AGENT_MACHINE, type AgentSummary } from "@repo/features/agent-wire";
import {
  CHIEF_ASK_KIND,
  CHIEF_START,
  CHIEF_START_SHOWN,
  CHIEF_STEP_COUNT,
  type ChiefAsk,
  type ChiefStartShown,
  chiefAsks,
  chiefStartShown,
  firstTaskAsk,
  setupDoneCount,
} from "@repo/features/chief-welcome";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import type { CatalogModel } from "@repo/features/models-wire";
import { EVERY_WORKSPACE } from "@repo/host/app-state";
import {
  BANNER_GLYPH,
  BANNER_LOOK,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  CircleCheckIcon,
  LIST_VARIANT,
  List,
  ListRow,
  MARK_PROVIDER,
  NoticeCard,
  ProviderMark,
  RunAgentsIcon,
  STATUS_TONE,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayPrivate, ReplayUnmask } from "@repo/ui/session-replay-marks";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useMemo } from "react";
import { useDraftWriter } from "../composer-drafts.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { repositoryListsQuery } from "../live-reads.js";
import { useTaskListCollections, useTaskListRowAs } from "../task-list-collections.js";
import type { ConnectFailure } from "./agent-model.js";
import { askChiefComposer } from "./chief-composer.js";
import { agentLeftOf } from "./chief-setup.js";
import { ConnectAgentMenu, NOTICE_LOOK, useConnectAgent } from "./connect-agent-banner.js";
import {
  type RepositoryMend,
  RepositoryMendDetail,
  useRepositoryMend,
} from "./no-repositories-banner.js";
import { useRepositoryChooser } from "./task-repository-menus.js";
import { agentDraftPlace } from "./use-agent-composer.js";

const NO_REPOSITORIES: readonly string[] = [];

const ASK_GLYPH = {
  [CHIEF_ASK_KIND.ISSUES]: <EntityGlyph kind={ENTITY_KIND.ISSUE} />,
  [CHIEF_ASK_KIND.PULL_REQUESTS]: <EntityGlyph kind={ENTITY_KIND.PULL_REQUEST} />,
  [CHIEF_ASK_KIND.RED_MAIN]: <GLYPH.CHECKS />,
  [CHIEF_ASK_KIND.DIGEST]: <EntityGlyph kind={ENTITY_KIND.AUTOMATION} />,
} as const satisfies Record<ChiefAsk["kind"], ReactNode>;

export interface ChiefStart {
  readonly shown: ChiefStartShown;
  readonly done: number;
  readonly written: boolean;
  readonly unpaid: ConnectFailure | undefined;
  readonly models: readonly CatalogModel[] | undefined;
  readonly mend: RepositoryMend | undefined;
  readonly repositories: readonly string[];
}

export function useChiefStart(
  agent: Pick<AgentSummary, "id" | "model" | "machine">,
  models: readonly CatalogModel[] | undefined,
  written: boolean,
  hears: boolean,
): ChiefStart {
  const collections = useTaskListCollections();
  const workspaceId = useTaskListRowAs(collections.agents, agent.id, (row) => row?.workspaceId);
  const chooser = useRepositoryChooser(hears ? workspaceId : undefined);
  const mend = useRepositoryMend(chooser);

  const listed = useQuery({
    ...repositoryListsQuery(chooser.scope ?? EVERY_WORKSPACE),
    enabled: hears && chooser.scope !== undefined,
  }).data;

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

  const state = {
    agentLeft:
      models === undefined && agent.machine !== AGENT_MACHINE.DEVICE
        ? undefined
        : unpaid !== undefined,
    repositoryLeft: listed === undefined ? undefined : mend !== undefined,
    written,
  };

  return {
    shown: hears ? chiefStartShown(state) : CHIEF_START_SHOWN.NONE,
    done: setupDoneCount(state),
    written,
    unpaid,
    models,
    mend,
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
  return (
    <List label={CHIEF_START.ASKS_TITLE} variant={LIST_VARIANT.CARD}>
      {chiefAsks(repositories).map((ask) => (
        <ListRow
          key={ask.kind}
          leading={ASK_GLYPH[ask.kind]}
          title={<AskTitle ask={ask} />}
          description={<ReplayUnmask>{ask.what}</ReplayUnmask>}
          chevron
          onPress={() => fill(ask.words)}
        />
      ))}
    </List>
  );
}

function AgentStep({
  models,
  unpaid,
}: {
  models: readonly CatalogModel[];
  unpaid: ConnectFailure;
}): React.JSX.Element {
  const connect = useConnectAgent(models, unpaid, NOTICE_LOOK.CHAT);

  return (
    <ListRow
      leading={<EntityGlyph kind={ENTITY_KIND.AGENT} />}
      title={<ReplayUnmask>{CHIEF_START.AGENT}</ReplayUnmask>}
      description={<ReplayUnmask>{connect.line}</ReplayUnmask>}
      actions={<ConnectAgentMenu connect={connect} size={BUTTON_SIZE.COMPACT} />}
    />
  );
}

function DoneStep({ title }: { title: string }): React.JSX.Element {
  return (
    <ListRow leading={<CircleCheckIcon />} title={<ReplayUnmask>{title}</ReplayUnmask>} muted />
  );
}

function Checklist({
  start,
  fill,
}: {
  start: ChiefStart;
  fill: (words: string) => void;
}): React.JSX.Element {
  const { unpaid, models, mend, written } = start;
  const ready = unpaid === undefined && mend === undefined;
  const first = firstTaskAsk(start.repositories);

  return (
    <List label={CHIEF_START.SETUP_TITLE} variant={LIST_VARIANT.CARD}>
      {unpaid === undefined || models === undefined ? (
        <DoneStep title={CHIEF_START.AGENT} />
      ) : (
        <AgentStep models={models} unpaid={unpaid} />
      )}
      {mend === undefined ? (
        <DoneStep title={CHIEF_START.GITHUB} />
      ) : (
        <ListRow
          leading={<ProviderMark provider={MARK_PROVIDER.GITHUB} />}
          title={<ReplayUnmask>{mend.state.label}</ReplayUnmask>}
          description={<RepositoryMendDetail mend={mend} />}
          actions={
            <Button
              size={BUTTON_SIZE.COMPACT}
              variant={BUTTON_VARIANT.OUTLINE}
              icon={mend.manages ? <ProviderMark provider={MARK_PROVIDER.GITHUB} /> : undefined}
              onClick={mend.open}
            >
              {mend.label}
            </Button>
          }
        />
      )}
      {written ? (
        <DoneStep title={CHIEF_START.FIRST_TASK} />
      ) : (
        <ListRow
          leading={<EntityGlyph kind={ENTITY_KIND.PLAN} />}
          title={<ReplayUnmask>{CHIEF_START.FIRST_TASK}</ReplayUnmask>}
          description={<AskTitle ask={first} />}
          actions={
            <Button
              size={BUTTON_SIZE.COMPACT}
              variant={ready ? BUTTON_VARIANT.PRIMARY : BUTTON_VARIANT.OUTLINE}
              onClick={() => fill(first.words)}
            >
              {CHIEF_START.ASK}
            </Button>
          }
        />
      )}
    </List>
  );
}

export function ChiefStartCard({
  agentId,
  taskId,
  start,
}: {
  agentId: string;
  taskId: string | null;
  start: ChiefStart;
}): React.JSX.Element | null {
  const fill = useFill(agentId, taskId);

  if (start.shown === CHIEF_START_SHOWN.NONE) return null;
  const checklist = start.shown === CHIEF_START_SHOWN.CHECKLIST;

  const title = checklist
    ? `${CHIEF_START.SETUP_TITLE} · ${start.done} of ${CHIEF_STEP_COUNT} done`
    : CHIEF_START.ASKS_TITLE;

  return (
    <div className="chief-setup">
      <NoticeCard
        look={BANNER_LOOK.CARD}
        tone={STATUS_TONE.WORKING}
        glyph={<RunAgentsIcon />}
        glyphLook={BANNER_GLYPH.MARK}
        title={<ReplayUnmask>{title}</ReplayUnmask>}
        line={<ReplayUnmask>{CHIEF_START.LINE}</ReplayUnmask>}
      >
        <div className="flex min-w-0 flex-col pt-control-gap">
          {checklist ? (
            <Checklist start={start} fill={fill} />
          ) : (
            <Asks repositories={start.repositories} fill={fill} />
          )}
        </div>
      </NoticeCard>
    </div>
  );
}
