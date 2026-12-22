import { integrationConnectionOf } from "@repo/features/integration-wire";
import {
  MANAGER_CONNECTIONS_WORDS,
  MANAGER_MEMBERS_WORDS,
} from "@repo/features/manager-members-view";
import {
  FailedReadRow,
  INTEGRATION_MARK_ASSET,
  ListSection,
  LoadingRow,
  Screen,
  SettingsForm,
  ToggleRow,
  TRY_AGAIN_WORDS,
} from "@repo/ui-native";
import { useLocalSearchParams } from "expo-router";
import {
  type ManagerConnections,
  useManagerConnections,
} from "../agents/use-manager-connections.js";
import { PushedBar } from "./manager-sheets.js";

const WORDS = MANAGER_CONNECTIONS_WORDS;

function titleOf(owner: ManagerConnections["owner"]): string | undefined {
  if (owner === undefined) return undefined;
  const whose = owner.you ? "Your" : `${owner.name ?? MANAGER_MEMBERS_WORDS.OWNER}’s`;

  return `${whose} ${WORDS.CONNECTIONS}`;
}

function ConnectionRows({ read }: { readonly read: ManagerConnections }) {
  if (read.failed) {
    return <FailedReadRow label={WORDS.UNREAD} act={TRY_AGAIN_WORDS} onPress={read.retry} />;
  }

  if (read.servers === undefined) return <LoadingRow words={WORDS.READING} />;

  return read.servers.map(({ connection, name }) => {
    const provider = integrationConnectionOf(connection)?.provider;

    return (
      <ToggleRow
        key={connection}
        label={name}
        mark={provider === undefined ? undefined : INTEGRATION_MARK_ASSET[provider]}
        on={read.allowed.includes(connection)}
        disabled={read.owner?.you !== true || read.saving}
        onChange={(on) => read.change({ connection, on })}
      />
    );
  });
}

export function ManagerConnectionsScreen() {
  const { agent: agentId = "" } = useLocalSearchParams<{ agent: string }>();
  const read = useManagerConnections(agentId);

  return (
    <>
      <PushedBar title={WORDS.HEAD} />
      <Screen>
        <SettingsForm>
          <ListSection
            title={read.failed ? undefined : titleOf(read.owner)}
            footer={!read.failed && read.servers?.length === 0 ? WORDS.NONE : undefined}
          >
            <ConnectionRows read={read} />
          </ListSection>
        </SettingsForm>
      </Screen>
    </>
  );
}
