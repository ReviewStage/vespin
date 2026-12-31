import {
  CREDENTIAL_WORDS,
  connectionCopy,
  connectionOrigin,
  connectionsCopy,
  copyRefusalWords,
  HARNESS_INFO,
  HARNESSES_DRAWN,
} from "@repo/features/agent-credentials-model";
import type { ProviderKeysCopyParams } from "@repo/features/agent-view";
import {
  type AvailableConnection,
  hasConnectedProvider,
  type OtherWorkspaceProviders,
  type ProviderKeysAnswer,
} from "@repo/features/provider-key-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import {
  Badge,
  BUTTON_VARIANT,
  Button,
  GAP,
  Inline,
  JUSTIFY,
  Stack,
  TEXT_VARIANT,
  Text,
  Tooltip,
} from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { useMutation } from "@tanstack/react-query";
import { useId } from "react";
import { actMutation } from "../act-mutations.js";
import { TILE_SIZE, WorkspaceTile } from "../desktop/workspace-tile.js";
import { HarnessMark } from "../harness-mark.js";
import { selectWorkspaces, useAppStateSlice } from "../use-app-state.js";
import { rejectedWith, useRefusalToast } from "./instant-writes.js";

const CONNECT_ANOTHER_PROVIDER = "Connect another provider";

export function connectionSources(
  answer: ProviderKeysAnswer | undefined,
): readonly OtherWorkspaceProviders[] {
  return answer === undefined || hasConnectedProvider(answer) ? [] : (answer.otherWorkspaces ?? []);
}

export function useCopyConnections(workspaceId: string | undefined) {
  const mutation = useMutation(actMutation(ACT_KIND.PROVIDER_KEYS_SAVE));

  const pending =
    mutation.isPending && "sourceWorkspaceId" in mutation.variables
      ? mutation.variables
      : undefined;

  const refusalToast = useRefusalToast(FAILURE_SURFACE.AGENT_KEY_SAVE);

  const send = (copied: ProviderKeysCopyParams) => {
    if (mutation.isPending) return;
    mutation.mutate(copied, {
      onError: () => refusalToast(rejectedWith(CREDENTIAL_WORDS.COPY_FAILED)),
      onSuccess: (answer) => {
        const refused = copyRefusalWords(copied, answer);

        if (refused !== undefined) refusalToast(rejectedWith(refused));
      },
    });
  };

  return {
    copyingFrom: pending?.sourceWorkspaceId,
    copyingId: pending?.sourceCredentialId,
    copy: (source: OtherWorkspaceProviders) => {
      if (workspaceId !== undefined) send(connectionsCopy(source, workspaceId));
    },
    copyOne: (connection: AvailableConnection) => {
      if (workspaceId !== undefined) send(connectionCopy(connection, workspaceId));
    },
  };
}

export function ConnectionSource({
  source,
  copyingFrom,
  copy,
  onConnect,
}: ReturnType<typeof useCopyConnections> & {
  source: OtherWorkspaceProviders;
  onConnect?: () => void;
}): React.JSX.Element {
  const id = useId();

  const workspace = useAppStateSlice(selectWorkspaces)?.find(
    (one) => one.id === source.workspaceId,
  );

  const tile = (
    <ReplayPrivate>
      <WorkspaceTile
        workspace={workspace ?? { id: source.workspaceId, name: source.workspaceName }}
        size={TILE_SIZE.HEAD}
      />
    </ReplayPrivate>
  );

  const title = (
    <Text variant={TEXT_VARIANT.LABEL} id={id}>
      Your connections from <ReplayPrivate>{source.workspaceName}</ReplayPrivate>
    </Text>
  );

  const providers = (
    <Inline gap={GAP.ITEM}>
      {HARNESSES_DRAWN.filter((provider) => source.providers.includes(provider)).map((provider) => (
        <Badge key={provider} icon={<HarnessMark provider={provider} />}>
          {HARNESS_INFO[provider].name}
        </Badge>
      ))}
    </Inline>
  );

  const add = (
    <Button
      variant={BUTTON_VARIANT.PRIMARY}
      aria-describedby={id}
      busy={copyingFrom === source.workspaceId}
      busyLabel={CREDENTIAL_WORDS.ADDING}
      disabled={copyingFrom !== undefined && copyingFrom !== source.workspaceId}
      onClick={() => copy(source)}
    >
      Add all
    </Button>
  );

  return (
    <Inline
      justify={JUSTIFY.BETWEEN}
      gap={GAP.BLOCK}
      className="px-settings-row-inline py-settings-row-block"
    >
      <Inline gap={GAP.BLOCK} wrap={false}>
        {tile}
        <Stack gap={GAP.ITEM}>
          {title}
          {providers}
        </Stack>
      </Inline>
      <Inline>
        {onConnect === undefined ? null : (
          <Button variant={BUTTON_VARIANT.QUIET} onClick={onConnect}>
            {CONNECT_ANOTHER_PROVIDER}
          </Button>
        )}
        {add}
      </Inline>
    </Inline>
  );
}

export function ConnectionMark({
  connection,
}: {
  connection: AvailableConnection;
}): React.JSX.Element {
  const workspaces = useAppStateSlice(selectWorkspaces);

  return (
    <>
      {connection.sources.slice(0, 3).map(({ workspaceId, workspaceName }) => (
        <span key={workspaceId} className="inline-flex not-first:-ms-ui-4">
          <WorkspaceTile
            workspace={
              workspaces?.find((one) => one.id === workspaceId) ?? {
                id: workspaceId,
                name: workspaceName,
              }
            }
            size={TILE_SIZE.NESTED}
          />
        </span>
      ))}
    </>
  );
}

export type CopyConnections = ReturnType<typeof useCopyConnections>;

export function AddConnection({
  connection,
  name,
  copying,
}: {
  connection: AvailableConnection;
  name: string;
  copying: CopyConnections;
}): React.JSX.Element {
  const { id } = connection;
  const names = connectionOrigin(connection);
  const origin = `In ${names}`;
  const busy = copying.copyingId === id;

  return (
    <Inline gap={GAP.CONTROL} wrap={false}>
      <Tooltip label={origin}>
        <span className="inline-flex">
          <ConnectionMark connection={connection} />
        </span>
      </Tooltip>
      <Button
        variant={BUTTON_VARIANT.INK}
        label={`Add ${name} from ${names}`}
        busy={busy}
        busyLabel={CREDENTIAL_WORDS.ADDING}
        disabled={copying.copyingFrom !== undefined && !busy}
        onClick={() => copying.copyOne(connection)}
      >
        Add
      </Button>
    </Inline>
  );
}
