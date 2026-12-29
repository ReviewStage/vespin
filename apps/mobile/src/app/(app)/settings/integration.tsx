import { signedInAccountId } from "@repo/credentials/snapshot";
import {
  INTEGRATION_NAME,
  INTEGRATION_PROVIDER,
  INTEGRATION_STATUS,
  type IntegrationProvider,
  integrationProviderFromWire,
} from "@repo/features/integration-wire";
import { type SlackTokenFailure, slackTokenFailureOf } from "@repo/features/slack-manager-app-view";
import { slackRepliesApart } from "@repo/features/slack-member-token-view";
import {
  type WorkspaceService,
  workspaceServiceDisconnectQuestion,
  workspaceServiceFromWire,
} from "@repo/features/workspace-services";
import type { Workspace } from "@repo/features/workspace-wire";
import { selectAccount } from "@repo/host/app-state-reads";
import { ConfirmAsk, SCREEN_GROUND, Screen, SettingsForm } from "@repo/ui-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { useChosenWorkspace } from "../../../chosen-workspace.js";
import { GitHubTokenDisconnectAsk, GitHubTokenRow } from "../../../github/github-token-row.js";
import {
  GitHubMoveAsk,
  GitHubWorkspaceSections,
  useGitHubMove,
} from "../../../github/github-workspace-sections.js";
import { useAppState, useWorkspaces } from "../../../host/use-app-state.js";
import { SlackManagersSections } from "../../../integrations/slack-managers.js";
import { disconnectAsked, useIntegrations } from "../../../integrations/use-integrations-page.js";
import { AccountsHead, AccountsSection } from "../../../integrations/your-accounts.js";
import { SlackRepliesRow, useSlackReplies } from "../../../integrations/your-slack-section.js";
import { SlackConfigTokenRemoveAsk } from "../../../slack-config-token-section.js";
import { useBackWhenGone } from "../../../workspace-people.js";
import {
  useServiceDisconnect,
  useWorkspaceIntegrations,
  type WorkspaceIntegrationsHeld,
  WorkspaceServiceSection,
} from "../../../workspace-services.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

type IntegrationsView = ReturnType<typeof useIntegrations>;

export default function IntegrationScreen() {
  const asks = useLocalSearchParams<{ provider: string; tokens?: string }>();
  const provider = integrationProviderFromWire(asks.provider);
  const { chosen } = useChosenWorkspace(useWorkspaces());
  const view = useIntegrations();
  useBackWhenGone(provider === undefined);

  if (provider === undefined) return null;

  return (
    <>
      <Stack.Screen options={{ title: INTEGRATION_NAME[provider] }} />
      <AppPage
        provider={provider}
        workspace={chosen}
        view={view}
        tokenFailure={slackTokenFailureOf({ failure: asks.tokens })}
      />
      <AccountDisconnectAsk view={view} />
    </>
  );
}

function AppPage({
  provider,
  workspace,
  view,
  tokenFailure,
}: {
  readonly provider: IntegrationProvider;
  readonly workspace: Workspace | undefined;
  readonly view: IntegrationsView;
  readonly tokenFailure: SlackTokenFailure | undefined;
}) {
  const service = workspaceServiceFromWire(provider);

  if (workspace !== undefined && service !== undefined) {
    return (
      <ServicePage
        key={workspace.id}
        workspace={workspace}
        service={service}
        view={view}
        tokenFailure={tokenFailure}
      />
    );
  }

  if (workspace !== undefined && provider === INTEGRATION_PROVIDER.GITHUB) {
    return <GitHubPage key={workspace.id} workspace={workspace} view={view} />;
  }

  return (
    <Screen ground={SCREEN_GROUND.GROUPED}>
      <SettingsForm privateContent>
        <AccountsHead provider={provider} view={view} underYou={false} />
        <AccountsSection provider={provider} view={view} underYou={false} />
      </SettingsForm>
    </Screen>
  );
}

function GitHubPage({
  workspace,
  view,
}: {
  readonly workspace: Workspace;
  readonly view: IntegrationsView;
}) {
  const move = useGitHubMove(workspace.id);
  const provider = INTEGRATION_PROVIDER.GITHUB;
  const account = useAppState(selectAccount);
  const accountId = account === undefined ? undefined : signedInAccountId(account);
  const [disconnecting, setDisconnecting] = useState(false);

  const token =
    accountId === undefined ? undefined : (
      <GitHubTokenRow
        key={accountId}
        accountId={accountId}
        onDisconnect={() => setDisconnecting(true)}
      />
    );

  return (
    <>
      <Screen ground={SCREEN_GROUND.GROUPED}>
        <SettingsForm privateContent>
          <AccountsHead provider={provider} view={view} underYou />
          <AccountsSection provider={provider} view={view} underYou apart={token} />
          <GitHubWorkspaceSections workspace={workspace} move={move} />
        </SettingsForm>
      </Screen>
      <GitHubMoveAsk workspace={workspace} move={move} />
      <GitHubTokenDisconnectAsk
        presented={disconnecting}
        onDismiss={() => setDisconnecting(false)}
      />
    </>
  );
}

function ServicePage({
  workspace,
  service,
  view,
  tokenFailure,
}: {
  readonly workspace: Workspace;
  readonly service: WorkspaceService;
  readonly view: IntegrationsView;
  readonly tokenFailure: SlackTokenFailure | undefined;
}) {
  const held = useWorkspaceIntegrations(workspace.id);
  const disconnect = useServiceDisconnect(workspace.id);
  const [leaving, setLeaving] = useState<string | undefined>(undefined);
  const [removingTokens, setRemovingTokens] = useState(false);
  const question = workspaceServiceDisconnectQuestion(service, workspace.name);

  const shared = (
    <WorkspaceServiceSection
      workspace={workspace}
      service={service}
      held={held}
      onDisconnect={setLeaving}
    />
  );

  return (
    <>
      <Screen ground={SCREEN_GROUND.GROUPED}>
        <SettingsForm privateContent>
          {service === INTEGRATION_PROVIDER.SLACK ? (
            <SlackSections
              workspaceId={workspace.id}
              held={held}
              view={view}
              shared={shared}
              tokenFailure={tokenFailure}
              onRemoveTokens={() => setRemovingTokens(true)}
            />
          ) : (
            <>
              <AccountsHead provider={service} view={view} underYou />
              <AccountsSection provider={service} view={view} underYou />
              {shared}
            </>
          )}
        </SettingsForm>
      </Screen>
      <ConfirmAsk
        title={question.title}
        message={question.body}
        act={question.verb}
        destructive
        presented={leaving !== undefined}
        onDismiss={() => setLeaving(undefined)}
        onAct={() => {
          if (leaving === undefined) return;
          setLeaving(undefined);
          disconnect(service, leaving);
        }}
      />
      <SlackConfigTokenRemoveAsk
        workspaceId={workspace.id}
        presented={removingTokens}
        onDismiss={() => setRemovingTokens(false)}
      />
    </>
  );
}

const SLACK = INTEGRATION_PROVIDER.SLACK;

function SlackSections({
  workspaceId,
  held,
  view,
  shared,
  tokenFailure,
  onRemoveTokens,
}: {
  readonly workspaceId: string;
  readonly held: WorkspaceIntegrationsHeld;
  readonly view: IntegrationsView;
  readonly shared: React.JSX.Element;
  readonly tokenFailure: SlackTokenFailure | undefined;
  readonly onRemoveTokens: () => void;
}) {
  const replies = useSlackReplies(workspaceId);
  const slack = held.integrations?.slack;
  const team = slack?.configured === true ? slack.team : undefined;
  const agentsConnected = view.statuses.statusOf(SLACK) === INTEGRATION_STATUS.CONNECTED;

  const apart =
    team !== undefined && slackRepliesApart(replies, agentsConnected) ? (
      <SlackRepliesRow teamName={team.name} replies={replies} />
    ) : undefined;

  return (
    <>
      <AccountsHead provider={SLACK} view={view} underYou />
      {shared}
      <AccountsSection
        provider={SLACK}
        view={view}
        underYou
        replies={team === undefined ? undefined : replies}
        apart={apart}
      />
      {slack?.configured === true ? (
        <SlackManagersSections
          workspaceId={workspaceId}
          teamName={team?.name}
          failed={tokenFailure}
          onRemoveTokens={onRemoveTokens}
        />
      ) : null}
    </>
  );
}

function AccountDisconnectAsk({ view }: { readonly view: IntegrationsView }) {
  const { page, asked, setAsked } = view;
  const question = disconnectAsked(asked);

  return (
    <ConfirmAsk
      title={question?.title ?? ""}
      message={question?.body}
      act={question?.verb ?? ""}
      destructive
      presented={asked !== undefined}
      onDismiss={() => setAsked(undefined)}
      onAct={() => {
        if (asked === undefined) return;
        const asking = asked;
        setAsked(undefined);
        page.disconnect(asking);
      }}
    />
  );
}
