import { ACCOUNT_STATUS, signedInAccountId } from "@repo/credentials/snapshot";
import { CLI_COMMAND } from "@repo/features/cli-release";
import { CLI_SIGN_OUT_QUESTION, CLI_WORDS } from "@repo/features/cli-words";
import type { McpClient } from "@repo/features/mcp-client-wire";
import {
  listedMcpClients,
  MCP_CLIENTS_WORDS,
  mcpClientName,
} from "@repo/features/mcp-clients-words";
import { FIRST_PARTY_OAUTH_CLIENT_ID } from "@repo/features/oauth-client-ids";
import { loadingWords } from "@repo/features/words";
import { CONNECT_AGENT, CONNECT_APP_NAME, connectAgentOf } from "@repo/features/write-via";
import { ACT_KIND } from "@repo/host/acts";
import { selectAccount, selectMcpClients } from "@repo/host/app-state-reads";
import {
  ActionRow,
  CHOICE_MARK,
  ConfirmAsk,
  ConnectionRow,
  CopyRow,
  GLYPH,
  ListSection,
  LoadingRow,
  MenuRow,
  ReadFailedSection,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { copyWords } from "../../../copy-words.js";
import { appStateQuery } from "../../../host/app-state-query.js";
import { useHostActs } from "../../../host/host-provider.js";
import { useLiveFollow } from "../../../host/live-follow.js";
import { SETTINGS_ROUTE } from "../../../settings-button.js";
import { useWrite } from "../../../use-write.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const READING = loadingWords("the connected apps");

const INSTALL_ROW_ID = "cli-install";

const READING_CLI = loadingWords("the command's sign-in");

const COMMAND_NOT_COPIED = "The command was not copied.";

const copyCommand = (command: string) => copyWords(command, COMMAND_NOT_COPIED);

function cliGrant(clients: readonly McpClient[]): McpClient | undefined {
  return clients.find((client) => client.clientId === FIRST_PARTY_OAUTH_CLIENT_ID.CLI);
}

function InstallRow({ step }: { readonly step?: number }) {
  return (
    <CopyRow
      step={step}
      label={CLI_WORDS.INSTALL_LABEL}
      code={CLI_COMMAND.NPM_INSTALL}
      line={CLI_WORDS.INSTALL_NPM}
      onCopy={() => copyCommand(CLI_COMMAND.NPM_INSTALL)}
      testId={INSTALL_ROW_ID}
    />
  );
}

function SetUpSteps() {
  return (
    <>
      <InstallRow step={1} />
      <CopyRow
        step={2}
        label={CLI_WORDS.SIGN_IN_LABEL}
        code={CLI_COMMAND.LOGIN}
        line={CLI_WORDS.SIGN_IN_WORDS}
        onCopy={() => copyCommand(CLI_COMMAND.LOGIN)}
      />
    </>
  );
}

export default function McpScreen() {
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  const accountId = account === undefined ? undefined : signedInAccountId(account);

  if (accountId === undefined) return null;

  return <McpPage key={accountId} accountId={accountId} />;
}

function McpPage({ accountId }: { readonly accountId: string }) {
  const acts = useHostActs();
  const write = useWrite();
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  const [asked, setAsked] = useState<McpClient | undefined>(undefined);
  const router = useRouter();
  const { revoked: revokedId } = useLocalSearchParams<{ revoked?: string }>();
  const [revoked, setRevoked] = useState<ReadonlyMap<string, McpClient>>(new Map());
  const [signedOutAt, setSignedOutAt] = useState<number | null | undefined>(undefined);
  useLiveFollow(accountId, () => acts[ACT_KIND.MCP_CLIENTS_FOLLOW]());

  const { data: held } = useQuery({
    ...appStateQuery,
    select: useCallback(selectMcpClients(accountId), [accountId]),
  });

  const clients = held?.rows?.clients;
  const live = clients === undefined ? [] : listedMcpClients(clients);

  const cameBack =
    revokedId === undefined ? undefined : live.find((each) => each.clientId === revokedId);

  useEffect(() => {
    if (revokedId === undefined) return;

    if (cameBack !== undefined) setRevoked((now) => new Map(now).set(cameBack.clientId, cameBack));
    router.setParams({ revoked: undefined });
  }, [revokedId, cameBack, router]);
  const listedGrant = clients === undefined ? undefined : cliGrant(clients);

  const grant =
    listedGrant === undefined ||
    (signedOutAt !== undefined && listedGrant.allowedAt === signedOutAt)
      ? undefined
      : listedGrant;

  const email = account?.status === ACCOUNT_STATUS.SIGNED_IN ? account.email : undefined;

  const standing = new Map(
    [...revoked].filter(([clientId, gone]) => {
      const row = live.find((client) => client.clientId === clientId);

      return row === undefined || row.allowedAt === gone.allowedAt;
    }),
  );

  const shown =
    clients === undefined
      ? []
      : [...live.filter((client) => !standing.has(client.clientId)), ...standing.values()].toSorted(
          (one, other) => (other.allowedAt ?? 0) - (one.allowedAt ?? 0),
        );

  const signOut = (client: McpClient) =>
    void write(
      () =>
        acts[ACT_KIND.MCP_CLIENTS_REVOKE]({ clientId: client.clientId }).then((answer) => {
          if (!("failure" in answer)) setSignedOutAt(client.allowedAt);

          return answer;
        }),
      {
        refused: (answer) => ("failure" in answer ? CLI_WORDS.SIGN_OUT_REFUSED : undefined),
        retry: true,
      },
    );

  const retryRead = () =>
    void acts[ACT_KIND.MCP_CLIENTS_RETRY]().catch((cause: unknown) =>
      console.error("Failed to refetch connected apps.", cause),
    );

  const mcpSection =
    clients === undefined ? (
      held?.failed === true ? (
        <ReadFailedSection
          title={MCP_CLIENTS_WORDS.TITLE}
          words={MCP_CLIENTS_WORDS.READ_FAILED}
          onRetry={retryRead}
        />
      ) : (
        <ListSection title={MCP_CLIENTS_WORDS.TITLE}>
          <LoadingRow words={READING} />
        </ListSection>
      )
    ) : (
      <ListSection
        title={MCP_CLIENTS_WORDS.TITLE}
        footer={shown.length === 0 ? MCP_CLIENTS_WORDS.NONE : undefined}
      >
        {shown.map((client) =>
          standing.has(client.clientId) ? (
            <ConnectionRow
              key={client.clientId}
              name={mcpClientName(client)}
              app={connectAgentOf(client.name) ?? CONNECT_AGENT.OTHER}
              lines={[{ text: MCP_CLIENTS_WORDS.DISCONNECTED }]}
            />
          ) : (
            <ConnectionRow
              key={client.clientId}
              name={mcpClientName(client)}
              app={connectAgentOf(client.name) ?? CONNECT_AGENT.OTHER}
              lines={[]}
              onOpen={() =>
                router.push({
                  pathname: SETTINGS_ROUTE.MCP_APP,
                  params: { client: client.clientId },
                })
              }
            />
          ),
        )}
      </ListSection>
    );

  const connectSection =
    clients === undefined ? null : (
      <ListSection>
        <MenuRow
          label={MCP_CLIENTS_WORDS.CONNECT_APP}
          symbol={GLYPH.ADD}
          acts={Object.values(CONNECT_AGENT).map((agent) => ({
            label: CONNECT_APP_NAME[agent],
            mark: { kind: CHOICE_MARK.APP, agent },
            onPress: () => router.push({ pathname: SETTINGS_ROUTE.MCP_CONNECT, params: { agent } }),
          }))}
        />
      </ListSection>
    );

  const cliSection =
    clients === undefined ? (
      held?.failed === true ? (
        <ListSection title={CLI_WORDS.TITLE} footer={CLI_WORDS.READ_FAILED}>
          <InstallRow />
        </ListSection>
      ) : (
        <ListSection title={CLI_WORDS.TITLE}>
          <LoadingRow words={READING_CLI} />
        </ListSection>
      )
    ) : grant === undefined || email === undefined ? (
      <ListSection title={CLI_WORDS.TITLE} footer={CLI_WORDS.NOT_SIGNED_IN}>
        <SetUpSteps />
      </ListSection>
    ) : (
      <ListSection title={CLI_WORDS.TITLE}>
        <ConnectionRow name={email} lines={[]} />
        <ActionRow label={CLI_WORDS.SIGN_OUT} destructive onPress={() => setAsked(grant)} />
        <InstallRow />
      </ListSection>
    );

  return (
    <>
      <Screen ground={SCREEN_GROUND.GROUPED}>
        <SettingsForm>
          {mcpSection}
          {connectSection}
          {cliSection}
        </SettingsForm>
      </Screen>
      <ConfirmAsk
        title={CLI_SIGN_OUT_QUESTION.title}
        message={CLI_SIGN_OUT_QUESTION.body}
        act={CLI_SIGN_OUT_QUESTION.verb}
        destructive
        presented={asked !== undefined}
        onDismiss={() => setAsked(undefined)}
        onAct={() => {
          if (asked === undefined) return;
          const was = asked;
          setAsked(undefined);
          signOut(was);
        }}
      />
    </>
  );
}
