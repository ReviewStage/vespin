import { type NamedServer, namedServers } from "@repo/features/agent-servers-model";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import {
  INTEGRATION_NAME,
  INTEGRATION_PROVIDER_LIST,
  INTEGRATION_STATUS,
  integrationConnectionOf,
} from "@repo/features/integration-wire";
import {
  MANAGER_CONNECTIONS_WORDS,
  MANAGER_MEMBER_FAILURE,
  type ManagerServersAnswerView,
} from "@repo/features/manager-members-view";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import {
  PROVIDER_MARK_SIZE,
  ProviderMark,
  SETTINGS_SKELETON_CONTROL,
  SettingsRowMark,
  SettingsRowsSkeleton,
  SettingsSection,
  STATUS_TONE,
} from "@repo/ui";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { askAct, unreachedAs } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { useIntegrationStatuses } from "../integration-statuses.js";
import { useWorkspaceDirectory } from "../member-directory.js";
import { QUERY_ROOT } from "../query-keys.js";
import { CUSTOM_MCP_WORDS } from "../settings/custom-mcp-form.js";
import { ReadFailed } from "../settings/marks.js";
import { SwitchRow } from "../settings/switch-row.js";
import { useCustomServers } from "../tasks/custom-servers.js";
import { useToast } from "../toast.js";
import { managerMembersQuery } from "./manager-members-section.js";

const WORDS = MANAGER_CONNECTIONS_WORDS;

const NOTHING_OFF: readonly string[] = [];

type ShownServer = Pick<NamedServer, "connection" | "name">;

function allowedServersQuery(agentId: string) {
  return queryOptions({
    queryKey: [QUERY_ROOT.AGENT_ALLOWED_SERVERS, agentId],
    queryFn: () => askAct(ACT_KIND.AGENTS_ALLOWED_SERVERS, { agentId }),
    refetchOnWindowFocus: true,
  });
}

function useAllowServers(agentId: string) {
  const client = useQueryClient();
  const toast = useToast();
  const { queryKey } = allowedServersQuery(agentId);
  const { mutateAsync } = useMutation(actMutation(ACT_KIND.AGENTS_ALLOW_SERVERS));

  return useMutation({
    scope: { id: `${ACT_KIND.AGENTS_ALLOW_SERVERS}:${agentId}` },
    mutationFn: (allowedServers: readonly string[]) =>
      mutateAsync({ agentId, allowedServers }).catch(
        unreachedAs(MANAGER_MEMBER_FAILURE.UNANSWERED),
      ),
    onSuccess: (answer) => {
      if ("failure" in answer) {
        toast({
          replayUnmasked: true,
          words: WORDS.UNSAVED,
          tone: STATUS_TONE.DANGER,
          failure: { surface: FAILURE_SURFACE.MANAGER_SETTINGS, cause: answer, about: { agentId } },
        });
      }

      return client.invalidateQueries({ queryKey });
    },
  });
}

function ServerMark({ connection }: { connection: string }): React.JSX.Element {
  const provider = integrationConnectionOf(connection)?.provider;

  return provider === undefined ? (
    <SettingsRowMark>
      <EntityGlyph kind={ENTITY_KIND.SERVER} />
    </SettingsRowMark>
  ) : (
    <ProviderMark provider={provider} size={PROVIDER_MARK_SIZE.ROW} />
  );
}

function ServerSwitches({
  servers,
  allowed,
  onChange,
}: {
  servers: readonly ShownServer[];
  allowed: readonly string[];
  onChange?: (next: readonly string[]) => void;
}): React.JSX.Element {
  return (
    <SettingsSection empty={servers.length === 0 ? WORDS.NONE : undefined}>
      {servers.map(({ connection, name }) => (
        <SwitchRow
          key={connection}
          label={name}
          labelReplayMasked
          leading={<ServerMark connection={connection} />}
          checked={allowed.includes(connection)}
          locked={onChange === undefined ? WORDS.LOCKED : undefined}
          onChange={(on) =>
            onChange?.(
              on ? [...allowed, connection] : allowed.filter((each) => each !== connection),
            )
          }
        />
      ))}
    </SettingsSection>
  );
}

function ConnectionsSkeleton(): React.JSX.Element {
  return (
    <SettingsSection>
      <SettingsRowsSkeleton
        label={WORDS.READING}
        rows={[{ described: false, controls: [SETTINGS_SKELETON_CONTROL.SWITCH] }]}
      />
    </SettingsSection>
  );
}

function ConnectionsUnread({
  agentId,
  line = WORDS.UNREAD,
  error,
  onRetry,
}: {
  agentId: string;
  line?: string;
  error: unknown;
  onRetry: () => void;
}): React.JSX.Element {
  return (
    <SettingsSection>
      <ReadFailed
        line={line}
        surface={FAILURE_SURFACE.MANAGER_SETTINGS}
        about={{ agentId }}
        error={error}
        onRetry={onRetry}
      />
    </SettingsSection>
  );
}

function allowedServer(connection: string): ShownServer {
  const provider = integrationConnectionOf(connection)?.provider;

  return { connection, name: provider === undefined ? connection : INTEGRATION_NAME[provider] };
}

function OwnerServers({
  agentId,
  allowed,
}: {
  agentId: string;
  allowed: readonly string[];
}): React.JSX.Element {
  const statuses = useIntegrationStatuses();
  const custom = useCustomServers(NOTHING_OFF);
  const { mutate, variables, isPending } = useAllowServers(agentId);
  const read = INTEGRATION_PROVIDER_LIST.some((provider) => statuses.statusOf(provider));

  if (!read && statuses.readFailed) {
    return (
      <ConnectionsUnread
        agentId={agentId}
        error={statuses.readError}
        onRetry={() => void statuses.read()}
      />
    );
  }

  if (!read) return <ConnectionsSkeleton />;

  const connected = namedServers({
    statusOf: statuses.statusOf,
    accountsOf: statuses.accountsOf,
    standing: (status) =>
      status === INTEGRATION_STATUS.CONNECTED || status === INTEGRATION_STATUS.EXPIRED,
  });

  const usable: readonly ShownServer[] = [
    ...connected,
    ...custom.switches.map(({ name }) => ({ connection: name, name })),
  ];

  const gone = allowed.filter((name) => !usable.some(({ connection }) => connection === name));

  return (
    <>
      <ServerSwitches
        servers={[...usable, ...gone.map(allowedServer)]}
        allowed={isPending ? variables : allowed}
        onChange={mutate}
      />
      {custom.failed ? (
        <ConnectionsUnread
          agentId={agentId}
          line={CUSTOM_MCP_WORDS.READ_FAILED}
          error={undefined}
          onRetry={custom.retry}
        />
      ) : null}
    </>
  );
}

export function ManagerConnectionsSection({
  agentId,
  workspaceId,
}: {
  agentId: string;
  workspaceId: string | undefined;
}): React.JSX.Element {
  const servers = useQuery(allowedServersQuery(agentId));
  const members = useQuery(managerMembersQuery(agentId));

  const { readerId } = useWorkspaceDirectory(
    workspaceId === undefined ? undefined : { id: workspaceId },
  );

  const unread = [servers, members].find(
    ({ data, error }) => (data === undefined && error !== null) || (data && "failure" in data),
  );

  if (unread !== undefined) {
    return (
      <ConnectionsUnread
        agentId={agentId}
        error={unread.data ?? unread.error}
        onRetry={() => {
          void servers.refetch();
          void members.refetch();
        }}
      />
    );
  }

  const allowed = allowedOf(servers.data);

  if (allowed === undefined || members.data === undefined || "failure" in members.data) {
    return <ConnectionsSkeleton />;
  }

  const owns = members.data.members.some((each) => each.owner && each.userId === readerId);

  return owns ? (
    <OwnerServers agentId={agentId} allowed={allowed} />
  ) : (
    <ServerSwitches servers={allowed.map(allowedServer)} allowed={allowed} />
  );
}

function allowedOf(answer: ManagerServersAnswerView | undefined): readonly string[] | undefined {
  return answer === undefined || "failure" in answer ? undefined : answer.allowedServers;
}
