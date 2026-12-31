import { signedInAccountId } from "@repo/credentials/snapshot";
import { AGENT_PART, type AgentPart, draftedMcpServer } from "@repo/features/agent-parts";
import {
  CUSTOM_MCP_WORDS,
  type CustomMcpServer,
  serverState,
} from "@repo/features/custom-mcp-form";
import { CUSTOM_MCP_STATUS } from "@repo/features/custom-mcp-wire";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { SETUP_CARD_WORDS } from "@repo/features/setup-card-model";
import type { DraftedMcpServer } from "@repo/features/tool-call-model";
import { SETTINGS_SEARCH_ROW } from "@repo/settings/settings-anchors";
import { SETTINGS_VIEW } from "@repo/settings/settings-views";
import { ErrorLine } from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { createContext, type ReactNode, useContext } from "react";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { useOpenSettings } from "../open-settings.js";
import {
  CustomMcpReadFailed,
  customMcpControl,
  useCustomMcpSetup,
  useCustomMcpSignIn,
} from "../settings/custom-mcp-servers.js";
import { landOnSettingsRow } from "../settings-search.js";
import { SetupCard } from "../setup-card.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";
import { TranscriptAgent } from "./transcript-agent.js";

function useOpenCustomServers(workspaceId: string): () => void {
  const openSettings = useOpenSettings();

  return () => {
    openSettings({ page: SETTINGS_VIEW.CONNECTED_ACCOUNTS, workspaceId });
    landOnSettingsRow(SETTINGS_SEARCH_ROW.CUSTOM_MCP_SERVERS);
  };
}

function DraftRow({
  name,
  url,
  workspaceId,
  state,
  actions,
  muted,
  done,
}: Pick<DraftedMcpServer, "name" | "url"> & {
  workspaceId: string;
  state?: string | undefined;
  actions?: ReactNode;
  muted?: boolean;
  done?: boolean;
}): ReactNode {
  return (
    <SetupCard
      label={SETUP_CARD_WORDS.LABEL}
      leading={<EntityGlyph kind={ENTITY_KIND.SERVER} />}
      title={<ReplayPrivate>{name}</ReplayPrivate>}
      titleReplayMasked
      description={
        <>
          {state === undefined ? null : `${state} · `}
          <ReplayPrivate>{url}</ReplayPrivate>
        </>
      }
      actions={actions}
      muted={muted}
      done={done}
      onSettings={useOpenCustomServers(workspaceId)}
    />
  );
}

function StandingServer({
  server,
  workspaceId,
  onSetUp,
}: {
  server: CustomMcpServer;
  workspaceId: string;
  onSetUp: () => void;
}): ReactNode {
  const { control, error } = customMcpControl(
    server,
    useCustomMcpSignIn(server, workspaceId),
    onSetUp,
  );

  return (
    <>
      <DraftRow
        name={server.name}
        url={server.url}
        workspaceId={workspaceId}
        state={server.status === CUSTOM_MCP_STATUS.DRAFT ? undefined : serverState(server)}
        actions={control}
        done={server.status === CUSTOM_MCP_STATUS.CONNECTED}
      />
      <ErrorLine error={error} />
    </>
  );
}

function McpDraftCard({
  draft,
  agentId,
}: {
  draft: DraftedMcpServer;
  agentId: string | undefined;
}): ReactNode {
  const agent = useTaskListRow(useTaskListCollections().agents, agentId);
  const readerId = signedInAccountId(useAppStateSlice(selectAccount));

  if (agent === undefined || agent.startedBy?.userId !== readerId) return null;

  return <OwnDraftCard draft={draft} workspaceId={agent.workspaceId} />;
}

function OwnDraftCard({
  draft,
  workspaceId,
}: {
  draft: DraftedMcpServer;
  workspaceId: string;
}): ReactNode {
  const { read, servers, open, dialog } = useCustomMcpSetup(workspaceId);
  const server = servers?.find((each) => each.name === draft.name);

  if (server !== undefined) {
    return (
      <>
        <StandingServer
          server={server}
          workspaceId={workspaceId}
          onSetUp={() => open({ drafted: server })}
        />
        {dialog}
      </>
    );
  }

  const drafted = { name: draft.name, url: draft.url, workspaceId };

  if (read.isFetching || read.isPending) return <DraftRow {...drafted} />;

  if (servers === undefined) return <CustomMcpReadFailed read={read} />;

  return (
    <>
      <DraftRow {...drafted} state={CUSTOM_MCP_WORDS.ABSENT} muted />
      {dialog}
    </>
  );
}

const CardUnderMessage = createContext(false);

export function McpDraftUnderMessage({ children }: { children: ReactNode }): ReactNode {
  return <CardUnderMessage value={true}>{children}</CardUnderMessage>;
}

export function McpDraftCallCard({ part }: { part: AgentPart }): ReactNode {
  const underMessage = useContext(CardUnderMessage);
  const agentId = useContext(TranscriptAgent);
  const draft = draftedMcpServer(part);

  if (underMessage || draft === undefined) return null;

  return (
    <div className="mt-list-gap mr-0 mb-item-gap ml-transcript-gutter">
      <McpDraftCard draft={draft} agentId={agentId} />
    </div>
  );
}

export function McpDraftCards({
  parts,
  agentId,
}: {
  parts: readonly AgentPart[];
  agentId: string;
}): ReactNode {
  return parts.map((part) => {
    const draft = draftedMcpServer(part);

    return part.kind !== AGENT_PART.TOOL || draft === undefined ? null : (
      <div key={part.callId} className="min-w-0 pt-tight-gap">
        <McpDraftCard draft={draft} agentId={agentId} />
      </div>
    );
  });
}
