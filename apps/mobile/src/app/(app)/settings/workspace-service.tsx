import { INTEGRATIONS_PAGE_WORDS } from "@repo/features/integration-settings-words";
import { INTEGRATION_NAME, INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { loadingWords } from "@repo/features/words";
import type { WorkspaceIntegrations } from "@repo/features/workspace-integrations-live";
import { managesWorkspace } from "@repo/features/workspace-role";
import {
  WORKSPACE_SERVICE_WORDS,
  type WorkspaceService,
  workspaceServiceAccounts,
  workspaceServiceDisconnectQuestion,
  workspaceServiceFromWire,
  workspaceServiceOffered,
} from "@repo/features/workspace-services";
import { WORKSPACE_READ_FAILED } from "@repo/features/workspace-settings-words";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import {
  ActionRow,
  ConfirmAsk,
  ConnectionRow,
  EmptyState,
  GLYPH,
  INTEGRATION_MARK_ASSET,
  ListSection,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { useChosenWorkspace } from "../../../chosen-workspace.js";
import { appStateQuery } from "../../../host/app-state-query.js";
import { useHostActs } from "../../../host/host-provider.js";
import {
  SlackConfigTokenRemoveAsk,
  SlackConfigTokenSection,
} from "../../../slack-config-token-section.js";
import { useWrite } from "../../../use-write.js";
import { useBackWhenGone } from "../../../workspace-people.js";
import { ServiceConnectRow, useWorkspaceIntegrations } from "../../../workspace-services.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const READ_FAILED = {
  [INTEGRATION_PROVIDER.SLACK]: WORKSPACE_READ_FAILED.SLACK_BOT,
  [INTEGRATION_PROVIDER.SENTRY]: WORKSPACE_READ_FAILED.SENTRY,
  [INTEGRATION_PROVIDER.LINEAR]: WORKSPACE_READ_FAILED.LINEAR,
} as const satisfies Record<WorkspaceService, string>;

export default function WorkspaceServiceScreen() {
  const asks = useLocalSearchParams<{ service: string }>();
  const service = workspaceServiceFromWire(asks.service);
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const { chosen } = useChosenWorkspace(workspaces);
  useBackWhenGone(service === undefined);

  if (chosen === undefined || service === undefined) return null;

  return <ServicePage key={chosen.id} workspace={chosen} service={service} />;
}

const ASKING = { ACCOUNT: "account", TOKENS: "tokens" } as const;

type Asking =
  | { readonly kind: typeof ASKING.ACCOUNT; readonly accountId: string }
  | { readonly kind: typeof ASKING.TOKENS };

function ServicePage({
  workspace,
  service,
}: {
  readonly workspace: Workspace;
  readonly service: WorkspaceService;
}) {
  const acts = useHostActs();
  const write = useWrite();
  const { integrations, failed, retry } = useWorkspaceIntegrations(workspace.id);
  const [asking, setAsking] = useState<Asking | undefined>(undefined);
  const dismiss = () => setAsking(undefined);
  const workspaceId = workspace.id;
  const name = INTEGRATION_NAME[service];
  const team = service === INTEGRATION_PROVIDER.SLACK ? integrations?.slack.team : undefined;
  const question = workspaceServiceDisconnectQuestion(service, workspace.name);

  const disconnect = (accountId: string): Promise<boolean> => {
    switch (service) {
      case INTEGRATION_PROVIDER.SLACK:
        return write(() => acts[ACT_KIND.WORKSPACE_SLACK_BOT_DISCONNECT]({ workspaceId }));
      case INTEGRATION_PROVIDER.SENTRY:
        return write(() =>
          acts[ACT_KIND.WORKSPACE_SENTRY_DISCONNECT]({
            workspaceId,
            installationId: accountId,
          }),
        );
      case INTEGRATION_PROVIDER.LINEAR:
        return write(() =>
          acts[ACT_KIND.WORKSPACE_LINEAR_DISCONNECT]({
            workspaceId,
            organizationId: accountId,
          }),
        );
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: name }} />
      <Screen ground={SCREEN_GROUND.GROUPED}>
        {integrations !== undefined ? (
          <SettingsForm privateContent>
            <AccountSections
              workspace={workspace}
              service={service}
              integrations={integrations}
              onDisconnect={(accountId) => setAsking({ kind: ASKING.ACCOUNT, accountId })}
            />
            {integrations.slack.configured && team !== undefined ? (
              <SlackConfigTokenSection
                key={team.id}
                workspaceId={workspaceId}
                teamName={team.name}
                onRemove={() => setAsking({ kind: ASKING.TOKENS })}
              />
            ) : null}
          </SettingsForm>
        ) : failed ? (
          <EmptyState title={READ_FAILED[service]} symbol={GLYPH.FAILED} readFailed retry={retry} />
        ) : (
          <EmptyState title={loadingWords(name)} symbol={GLYPH.PLUG} loading />
        )}
      </Screen>
      <ConfirmAsk
        title={question.title}
        message={question.body}
        act={question.verb}
        destructive
        presented={asking?.kind === ASKING.ACCOUNT}
        onDismiss={dismiss}
        onAct={() => {
          if (asking?.kind !== ASKING.ACCOUNT) return;
          const { accountId } = asking;
          dismiss();
          void disconnect(accountId);
        }}
      />
      <SlackConfigTokenRemoveAsk
        workspaceId={workspaceId}
        presented={asking?.kind === ASKING.TOKENS}
        onDismiss={dismiss}
      />
    </>
  );
}

function AccountSections({
  workspace,
  service,
  integrations,
  onDisconnect,
}: {
  readonly workspace: Workspace;
  readonly service: WorkspaceService;
  readonly integrations: WorkspaceIntegrations;
  readonly onDisconnect: (accountId: string) => void;
}) {
  const name = INTEGRATION_NAME[service];
  const mark = INTEGRATION_MARK_ASSET[service];

  if (!workspaceServiceOffered(service, integrations)) {
    return (
      <ListSection>
        <ConnectionRow
          name={name}
          mark={mark}
          lines={[{ text: INTEGRATIONS_PAGE_WORDS.NOT_OFFERED(name) }]}
        />
      </ListSection>
    );
  }

  const accounts = workspaceServiceAccounts(service, integrations);

  if (accounts.length === 0) {
    return (
      <ListSection>
        <ServiceConnectRow workspace={workspace} service={service} />
      </ListSection>
    );
  }

  return accounts.map((account) => (
    <ListSection key={account.id}>
      <ConnectionRow
        name={account.name ?? name}
        mark={mark}
        lines={account.line === undefined ? [] : [{ text: account.line }]}
      />
      {managesWorkspace(workspace) ? (
        <ActionRow
          label={WORKSPACE_SERVICE_WORDS.DISCONNECT}
          destructive
          onPress={() => onDisconnect(account.id)}
        />
      ) : null}
    </ListSection>
  ));
}
