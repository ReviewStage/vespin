import {
  INTEGRATION_NAME,
  INTEGRATION_STATUS,
  integrationConnectionOf,
} from "@repo/features/integration-wire";
import {
  MANAGER_CONNECTIONS_WORDS,
  MANAGER_MEMBERS_WORDS,
} from "@repo/features/manager-members-view";
import {
  EmptyState,
  FailedReadRow,
  GLYPH,
  INTEGRATION_MARK_ASSET,
  ListSection,
  LoadingRow,
  SCREEN_GROUND,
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

function personOf(owner: ManagerConnections["owner"]) {
  if (owner?.name === undefined || owner.you) return undefined;

  return { person: { name: owner.name, picture: owner.picture } };
}

function ConnectionRows({ read }: { readonly read: ManagerConnections }) {
  if (read.failed) {
    return <FailedReadRow label={WORDS.UNREAD} act={TRY_AGAIN_WORDS} onPress={read.retry} />;
  }

  if (read.servers === undefined) return <LoadingRow words={WORDS.READING} />;

  return read.servers.map(({ connection, name, accountName, status }) => {
    const provider = integrationConnectionOf(connection)?.provider;

    const issue =
      status === INTEGRATION_STATUS.EXPIRED
        ? "Expired"
        : status === INTEGRATION_STATUS.DISCONNECTED
          ? "Disconnected"
          : undefined;

    const detail = [accountName, issue].filter((part) => part !== undefined).join(" · ");

    return (
      <ToggleRow
        key={connection}
        testId={connection}
        label={provider === undefined ? name : INTEGRATION_NAME[provider]}
        detail={detail || undefined}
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
  const servers = read.failed ? undefined : read.servers;

  const footer =
    servers === undefined
      ? undefined
      : read.owner?.you === true
        ? `${read.allowed.length} of ${servers.length} on`
        : WORDS.LOCKED;

  return (
    <>
      <PushedBar title={WORDS.HEAD} />
      <Screen ground={SCREEN_GROUND.GROUPED}>
        {servers?.length === 0 ? (
          <EmptyState title={WORDS.NONE} symbol={GLYPH.PLUG} />
        ) : (
          <SettingsForm privateContent>
            <ListSection
              title={read.failed ? undefined : titleOf(read.owner)}
              owner={read.failed ? undefined : personOf(read.owner)}
              footer={footer}
            >
              <ConnectionRows read={read} />
            </ListSection>
          </SettingsForm>
        )}
      </Screen>
    </>
  );
}
