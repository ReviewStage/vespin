import { signedInAccountId } from "@repo/credentials/snapshot";
import type { McpClient } from "@repo/features/mcp-client-wire";
import { listedMcpClients, MCP_CLIENTS_WORDS } from "@repo/features/mcp-clients-words";
import {
  CONNECT_STEP,
  type ConnectStep,
  grantedSince,
  mcpGrantsOf,
} from "@repo/features/mcp-connect-model";
import { CONNECT_AGENT, CONNECT_APP_NAME, type ConnectAgent } from "@repo/features/write-via";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectAccount, selectMcpClients } from "@repo/host/app-state-reads";
import { CopyRow, ListSection, SCREEN_GROUND, Screen, SettingsForm } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Stack, useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";
import { appTitle } from "../../../app-title.js";
import { copyWords } from "../../../copy-words.js";
import { appStateQuery } from "../../../host/app-state-query.js";
import { useHostActs } from "../../../host/host-provider.js";
import { useLiveFollow } from "../../../host/live-follow.js";
import { useBackWhenGone } from "../../../workspace-people.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const STEP_LABEL = { COMMAND: "Command", INSTALL: "Install link" } as const;

const INSTALL_NEXT = "Open it on the computer you use.";

const NOT_COPIED = "The connect step was not copied.";

const CODE_ROW_ID = "mcp-connect-code";

function stepCode(step: ConnectStep, serverUrl: string) {
  if ("command" in step) {
    return { label: STEP_LABEL.COMMAND, code: step.command(serverUrl), next: step.next };
  }

  if ("install" in step) {
    return {
      label: STEP_LABEL.INSTALL,
      code: step.install.url(serverUrl),
      next: `${INSTALL_NEXT} ${step.next}`,
    };
  }

  return { label: MCP_CLIENTS_WORDS.SERVER, code: serverUrl, next: step.next };
}

export default function McpConnectScreen() {
  const acts = useHostActs();
  const { agent: picked } = useLocalSearchParams<{ agent: string }>();
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  const accountId = account === undefined ? undefined : signedInAccountId(account);
  const agent = Object.values(CONNECT_AGENT).find((each) => each === picked);

  useLiveFollow(accountId, () => acts[ACT_KIND.MCP_CLIENTS_FOLLOW]());

  const { data: held } = useQuery({
    ...appStateQuery,
    select: useCallback(
      (state: AppStateSnapshot) =>
        accountId === undefined ? undefined : selectMcpClients(accountId)(state),
      [accountId],
    ),
  });

  if (agent === undefined || held?.rows === undefined) return null;

  return (
    <McpConnectPage
      key={accountId}
      agent={agent}
      serverUrl={held.rows.serverUrl}
      clients={listedMcpClients(held.rows.clients)}
    />
  );
}

function McpConnectPage({
  agent,
  serverUrl,
  clients,
}: {
  readonly agent: ConnectAgent;
  readonly serverUrl: string;
  readonly clients: readonly McpClient[];
}) {
  const [before] = useState(() => mcpGrantsOf(clients));
  const { label, code, next } = stepCode(CONNECT_STEP[agent], serverUrl);

  useBackWhenGone(grantedSince(before, clients));

  return (
    <>
      <Stack.Screen options={appTitle(CONNECT_APP_NAME[agent], agent)} />
      <Screen ground={SCREEN_GROUND.GROUPED}>
        <SettingsForm>
          <ListSection footer={next}>
            <CopyRow
              label={label}
              code={code}
              onCopy={() => copyWords(code, NOT_COPIED)}
              testId={CODE_ROW_ID}
            />
          </ListSection>
        </SettingsForm>
      </Screen>
    </>
  );
}
