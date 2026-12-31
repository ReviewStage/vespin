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
import { ACTOR_KIND } from "../actor-model.js";
import { useCurrentWorkspaceId } from "../current-workspace.js";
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
import { useMacOwner } from "./transcript-blocks.js";

function useOpenCustomServers(): () => void {
  const openSettings = useOpenSettings();

  return () => {
    openSettings({ page: SETTINGS_VIEW.CONNECTED_ACCOUNTS });
    landOnSettingsRow(SETTINGS_SEARCH_ROW.CUSTOM_MCP_SERVERS);
  };
}

function DraftRow({
  name,
  url,
  state,
  actions,
  muted,
  done,
}: Pick<DraftedMcpServer, "name" | "url"> & {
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
      onSettings={useOpenCustomServers()}
    />
  );
}

function StandingServer({
  server,
  workspaceId,
  onSetUp,
}: {
  server: CustomMcpServer;
  workspaceId: string | undefined;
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
        state={server.status === CUSTOM_MCP_STATUS.DRAFT ? undefined : serverState(server)}
        actions={control}
        done={server.status === CUSTOM_MCP_STATUS.CONNECTED}
      />
      <ErrorLine error={error} />
    </>
  );
}

function McpDraftCard({ draft }: { draft: DraftedMcpServer }): ReactNode {
  const workspaceId = useCurrentWorkspaceId();
  const { read, servers, open, dialog } = useCustomMcpSetup(workspaceId);
  const owner = useMacOwner();
  const server = servers?.find((each) => each.name === draft.name);
  const teammates = owner !== undefined && !(owner.kind === ACTOR_KIND.PERSON && owner.you);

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

  if (teammates) return null;

  if (read.isFetching || read.isPending) return <DraftRow name={draft.name} url={draft.url} />;

  if (servers === undefined) return <CustomMcpReadFailed read={read} />;

  return (
    <>
      <DraftRow name={draft.name} url={draft.url} state={CUSTOM_MCP_WORDS.ABSENT} muted />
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
  const draft = draftedMcpServer(part);

  if (underMessage || draft === undefined) return null;

  return (
    <div className="mt-list-gap mr-0 mb-item-gap ml-transcript-gutter">
      <McpDraftCard draft={draft} />
    </div>
  );
}

export function McpDraftCards({ parts }: { parts: readonly AgentPart[] }): ReactNode {
  return parts.map((part) => {
    const draft = draftedMcpServer(part);

    return part.kind !== AGENT_PART.TOOL || draft === undefined ? null : (
      <div key={part.callId} className="min-w-0 pt-tight-gap">
        <McpDraftCard draft={draft} />
      </div>
    );
  });
}
