import { namedServers } from "@repo/features/agent-servers-model";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import {
  INTEGRATION_PROVIDER_LIST,
  INTEGRATION_STATUS,
  integrationConnectionOf,
} from "@repo/features/integration-wire";
import {
  allowedManagerServer,
  type ManagerServer,
  type ManagerServerChange,
  managerServersChanged,
  ownerManagerServers,
} from "@repo/features/manager-connections-model";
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
import { actorName } from "@repo/ui/actor-model";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import {
  queryOptions,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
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
import { useWorkspacePerson } from "./manager-people-section.js";

const WORDS = MANAGER_CONNECTIONS_WORDS;

const NOTHING_OFF: readonly string[] = [];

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
  const query = allowedServersQuery(agentId);
  const mutationKey = [ACT_KIND.AGENTS_ALLOW_SERVERS, agentId];
  const { mutateAsync } = useMutation(actMutation(ACT_KIND.AGENTS_ALLOW_SERVERS));

  const save = async (change: ManagerServerChange): Promise<ManagerServersAnswerView> => {
    const standing = await client.fetchQuery({ ...query, staleTime: 0 });

    return "failure" in standing
      ? standing
      : mutateAsync({
          agentId,
          allowedServers: managerServersChanged(standing.allowedServers, change),
        });
  };

  const { mutate } = useMutation({
    mutationKey,
    scope: { id: mutationKey.join(":") },
    mutationFn: (change: ManagerServerChange) =>
      save(change).catch(unreachedAs(MANAGER_MEMBER_FAILURE.UNANSWERED)),
    onSuccess: (answer) => {
      if ("failure" in answer) {
        toast({
          replayUnmasked: true,
          words: WORDS.UNSAVED,
          tone: STATUS_TONE.DANGER,
          failure: { surface: FAILURE_SURFACE.MANAGER_SETTINGS, cause: answer, about: { agentId } },
        });
      }

      return client.invalidateQueries({ queryKey: query.queryKey });
    },
  });

  const saving = useMutationState({
    filters: { mutationKey, status: "pending" },
    // SAFETY: only the mutation above has this key, and it takes a ManagerServerChange.
    select: ({ state }) => state.variables as ManagerServerChange,
  });

  return { change: mutate, saving };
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

function ServersTitle({
  ownerId,
  workspaceId,
  readerId,
}: {
  ownerId: string;
  workspaceId: string | undefined;
  readerId: string | undefined;
}): React.JSX.Element {
  const { actor, you } = useWorkspacePerson(ownerId, workspaceId, readerId);
  const whose = actorName(actor, { possessive: true });

  return (
    <>
      {you ? whose : <ReplayPrivate>{whose}</ReplayPrivate>} {WORDS.CONNECTIONS}
    </>
  );
}

function ServerSwitches({
  title,
  servers,
  allowed,
  onChange,
}: {
  title: React.ReactNode;
  servers: readonly ManagerServer[];
  allowed: readonly string[];
  onChange?: (change: ManagerServerChange) => void;
}): React.JSX.Element {
  return (
    <SettingsSection title={title} empty={servers.length === 0 ? WORDS.NONE : undefined}>
      {servers.map(({ connection, name }) => (
        <SwitchRow
          key={connection}
          label={name}
          labelReplayMasked
          leading={<ServerMark connection={connection} />}
          checked={allowed.includes(connection)}
          locked={onChange === undefined ? WORDS.LOCKED : undefined}
          onChange={(on) => onChange?.({ connection, on })}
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

function OwnerServers({
  agentId,
  title,
}: {
  agentId: string;
  title: React.ReactNode;
}): React.JSX.Element {
  const allowed = allowedOf(useQuery(allowedServersQuery(agentId)).data);
  const statuses = useIntegrationStatuses();
  const custom = useCustomServers(NOTHING_OFF);
  const { change, saving } = useAllowServers(agentId);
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

  if (!read || allowed === undefined) return <ConnectionsSkeleton />;

  const connected = namedServers({
    statusOf: statuses.statusOf,
    accountsOf: statuses.accountsOf,
    standing: (status) =>
      status === INTEGRATION_STATUS.CONNECTED || status === INTEGRATION_STATUS.EXPIRED,
  });

  const usable: readonly ManagerServer[] = [
    ...connected,
    ...custom.switches.map(({ name }) => ({ connection: name, name })),
  ];

  return (
    <>
      <ServerSwitches
        title={title}
        servers={ownerManagerServers(usable, allowed)}
        allowed={saving.reduce(managerServersChanged, allowed)}
        onChange={change}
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
    ({ data, error }) => error !== null || (data !== undefined && "failure" in data),
  );

  if (unread !== undefined) {
    return (
      <ConnectionsUnread
        agentId={agentId}
        error={unread.error ?? unread.data}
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

  const ownerId = members.data.members.find((each) => each.owner)?.userId;

  const title =
    ownerId === undefined ? undefined : (
      <ServersTitle ownerId={ownerId} workspaceId={workspaceId} readerId={readerId} />
    );

  return ownerId !== undefined && ownerId === readerId ? (
    <OwnerServers agentId={agentId} title={title} />
  ) : (
    <ServerSwitches title={title} servers={allowed.map(allowedManagerServer)} allowed={allowed} />
  );
}

function allowedOf(answer: ManagerServersAnswerView | undefined): readonly string[] | undefined {
  return answer === undefined || "failure" in answer ? undefined : answer.allowedServers;
}
