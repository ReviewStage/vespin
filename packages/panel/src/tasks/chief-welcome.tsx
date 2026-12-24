import { AGENT_MACHINE, type AgentSummary } from "@repo/features/agent-wire";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import type { CatalogModel } from "@repo/features/models-wire";
import { EVERY_WORKSPACE } from "@repo/host/app-state";
import {
  BANNER_LOOK,
  LIST_ROW_TITLE_LINES,
  LIST_VARIANT,
  List,
  ListRow,
  MARK_PROVIDER,
  NoticeCard,
  type ProgressStep,
  ProgressTracker,
  ProviderMark,
  STATUS_TONE,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useMemo } from "react";
import { useDraftWriter } from "../composer-drafts.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { repositoryListsQuery } from "../live-reads.js";
import { usePhoneRoom } from "../stage-room.js";
import { useTaskListCollections, useTaskListRowAs } from "../task-list-collections.js";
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
  firstTaskAsk,
} from "./chief-welcome-model.js";
import { offeredProviders, useConnectProvider } from "./connect-agent-banner.js";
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

const STEP_ICON = {
  AGENT: <EntityGlyph kind={ENTITY_KIND.AGENT} />,
  GITHUB: <ProviderMark provider={MARK_PROVIDER.GITHUB} />,
  FIRST_TASK: <EntityGlyph kind={ENTITY_KIND.PLAN} />,
} as const satisfies Record<string, ReactNode>;

export interface ChiefStart {
  readonly shown: ChiefStartShown;
  readonly written: boolean;
  readonly unpaid: ConnectFailure | undefined;
  readonly models: readonly CatalogModel[] | undefined;
  readonly mend: RepositoryMend | undefined;
  readonly repositoryLeft: boolean | undefined;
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

  const repositoryLeft = listed === undefined ? undefined : mend !== undefined;

  const state = {
    agentLeft:
      models === undefined && agent.machine !== AGENT_MACHINE.DEVICE
        ? undefined
        : unpaid !== undefined,
    repositoryLeft,
    written,
  };

  return {
    shown: hears ? chiefStartShown(state) : CHIEF_START_SHOWN.NONE,
    written,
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

function Checklist({
  start,
  fill,
}: {
  start: ChiefStart;
  fill: (words: string) => void;
}): React.JSX.Element {
  const { unpaid, models, mend, repositoryLeft, written } = start;
  const connectProvider = useConnectProvider();
  const githubDone = repositoryLeft === false;

  const connectAgent =
    unpaid === undefined || models === undefined
      ? undefined
      : () => {
          const offered = offeredProviders(models, unpaid);
          connectProvider(unpaid, offered.length === 1 ? offered[0] : undefined);
        };

  const steps: readonly ProgressStep[] = [
    {
      id: "agent",
      label: CHIEF_START.AGENT,
      icon: STEP_ICON.AGENT,
      done: connectAgent === undefined,
      onPress: connectAgent,
    },
    ...(githubDone || mend !== undefined
      ? [
          {
            id: "github",
            label: githubDone || mend === undefined ? CHIEF_START.GITHUB : mend.state.label,
            icon: STEP_ICON.GITHUB,
            done: githubDone,
            detail:
              mend === undefined || mend.manages ? undefined : <RepositoryMendDetail mend={mend} />,
            onPress: mend?.open,
          },
        ]
      : []),
    {
      id: "first-task",
      label: CHIEF_START.FIRST_TASK,
      icon: STEP_ICON.FIRST_TASK,
      done: written,
      onPress: () => fill(firstTaskAsk(start.repositories).words),
    },
  ];

  return <ProgressTracker title={CHIEF_START.SETUP_TITLE} steps={steps} />;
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

  return (
    <div className="ms-channel-text max-w-channel-card">
      {checklist ? (
        <Checklist start={start} fill={fill} />
      ) : (
        <NoticeCard
          look={BANNER_LOOK.CARD}
          tone={STATUS_TONE.WORKING}
          title={CHIEF_START.ASKS_TITLE}
        >
          <div className="flex min-w-0 flex-col pt-control-gap">
            <Asks repositories={start.repositories} fill={fill} />
          </div>
        </NoticeCard>
      )}
    </div>
  );
}
