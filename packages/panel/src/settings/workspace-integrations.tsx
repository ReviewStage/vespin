import { activeGitHubAccounts } from "@repo/features/github-held-elsewhere";
import { githubHoldsWords } from "@repo/features/github-holds-words";
import { INTEGRATION_NAME, INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import type {
  WorkspaceSentry,
  WorkspaceSentryInstallation,
} from "@repo/features/sentry-install-wire";
import { FAILURE_SURFACE, type FailureSurface } from "@repo/features/shown-failure";
import type { SlackListedChannel } from "@repo/features/slack-bot-wire";
import { andList, countWords, noneYetWords, TERM } from "@repo/features/words";
import type { WorkspaceSlack } from "@repo/features/workspace-integrations-live";
import { managesWorkspace } from "@repo/features/workspace-role";
import {
  slackChannelsFailedWords,
  unconnectedServiceWords,
  WORKSPACE_READ_FAILED,
} from "@repo/features/workspace-settings-words";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { HELD_STANDING } from "@repo/host/held-read";
import { EXPERIMENT } from "@repo/settings";
import type { SettingsSubPage } from "@repo/settings/settings-views";
import {
  BUTTON_VARIANT,
  Button,
  CONFIRM_LOSS,
  ConfirmDialog,
  ProviderMark,
  SettingsLine,
  SettingsLinkRow,
  SettingsRow,
  SettingsRowMark,
  SettingsSection,
  useConfirmDialog,
} from "@repo/ui";
import { ExternalLinkIcon } from "@repo/ui/icons";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { rejectionWords, useAsyncAction } from "@repo/ui/use-async-action";
import { useMutation, useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { ANSWER_ACCEPTED, refusedWith, useConfirmAct } from "../confirm-act.js";
import { confirmFailure, refusedShown } from "../failure-report.js";
import {
  repositoryListsQuery,
  slackChannelsQuery,
  slackChannelsRetryMutation,
  useHeld,
  workspaceIntegrationsQuery,
  workspaceIntegrationsRetryMutation,
} from "../live-reads.js";
import { useWorkspaceExperiment } from "../workspace-experiments.js";
import { useRefusalToast } from "./instant-writes.js";
import { ReadFailed, replayMaskedError } from "./marks.js";
import { SECTION as SECTION_HEAD, settingsSectionHead } from "./settings-sections.js";
import { AddSlackChannel, SlackBotChannelRows } from "./slack-bot-channels.js";
import { SlackConfigTokenSection } from "./slack-config-token.js";
import { SlackManagerAppsSection } from "./slack-manager-apps.js";
import {
  GitHubAccountRows,
  listedAccounts,
  type ShownConnection,
} from "./workspace-github-accounts.js";
import {
  AddTokenRepository,
  TOKEN_REPOSITORIES_READ,
  TokenOwnerRows,
  type TokenRepositories,
  useTokenRepositories,
} from "./workspace-token-repositories.js";

const WORKSPACE_SERVICES = [
  INTEGRATION_PROVIDER.GITHUB,
  INTEGRATION_PROVIDER.SLACK,
  INTEGRATION_PROVIDER.SENTRY,
] as const satisfies readonly SettingsSubPage[];

type WorkspaceService = (typeof WORKSPACE_SERVICES)[number];

export const WORKSPACE_SERVICE_COUNT = WORKSPACE_SERVICES.length;

const CONNECT = "Connect";

const MARK = {
  [INTEGRATION_PROVIDER.GITHUB]: (
    <SettingsRowMark>
      <ProviderMark provider={INTEGRATION_PROVIDER.GITHUB} />
    </SettingsRowMark>
  ),
  [INTEGRATION_PROVIDER.SLACK]: (
    <SettingsRowMark>
      <ProviderMark provider={INTEGRATION_PROVIDER.SLACK} />
    </SettingsRowMark>
  ),
  [INTEGRATION_PROVIDER.SENTRY]: (
    <SettingsRowMark>
      <ProviderMark provider={INTEGRATION_PROVIDER.SENTRY} />
    </SettingsRowMark>
  ),
} as const satisfies Record<WorkspaceService, ReactNode>;

const DISCONNECT = {
  PRESS: "Disconnect",
  RUNNING: "Disconnecting",
} as const;

function ConnectButton({
  running,
  busyLabel,
  onConnect,
}: {
  running: boolean;
  busyLabel: string;
  onConnect: () => void;
}): React.JSX.Element {
  return (
    <Button
      variant={BUTTON_VARIANT.OUTLINE}
      busy={running}
      busyLabel={busyLabel}
      onClick={onConnect}
    >
      {CONNECT}
    </Button>
  );
}

interface Connect {
  readonly running: boolean;
  readonly refusal: string | undefined;
  readonly connect: () => void;
}

function useConnect(send: () => Promise<void>): Connect {
  const opening = useAsyncAction(rejectionWords);

  return {
    running: opening.running,
    refusal: opening.refusal,
    connect: () => void opening.run(send),
  };
}

function useGitHubConnect(workspaceId: string) {
  const { mutateAsync } = useMutation(actMutation(ACT_KIND.WORKSPACE_GITHUB_CONNECT));

  return useConnect(() => mutateAsync({ workspaceId }).then(() => undefined));
}

function useGitHubLine(
  workspace: Workspace,
  connections: readonly ShownConnection[],
  repositories: TokenRepositories,
): string {
  const listing = useQuery(
    repositoryListsQuery(connections.length > 0 ? workspace.id : undefined),
  ).data;

  const accounts = listing === undefined ? undefined : listedAccounts(listing, connections);
  const tokenListed = repositories.read === TOKEN_REPOSITORIES_READ.READY;
  const logins = new Map<string, string>();

  for (const login of accounts?.map((each) => each.login) ?? connections.map((each) => each.login))
    logins.set(login.toLowerCase(), login);

  const owners = (tokenListed ? repositories.listed : [])
    .map((repository) => repository.fullName.slice(0, repository.fullName.indexOf("/")))
    .sort((one, other) => one.localeCompare(other, undefined, { sensitivity: "base" }));

  for (const login of owners) {
    if (!logins.has(login.toLowerCase())) logins.set(login.toLowerCase(), login);
  }

  const counted = !((connections.length > 0 && accounts === undefined) || !tokenListed);

  const count =
    (accounts ?? []).reduce((sum, each) => sum + each.repositories.length, 0) +
    repositories.listed.length;

  return (
    githubHoldsWords([...logins.values()], counted ? count : undefined) ??
    unconnectedServiceWords(INTEGRATION_PROVIDER.GITHUB, managesWorkspace(workspace))
  );
}

function GitHubLinkRow({
  workspace,
  onOpen,
}: {
  workspace: Workspace;
  onOpen: () => void;
}): React.JSX.Element {
  const connections = activeGitHubAccounts(workspace);
  const repositories = useTokenRepositories(workspace.id);
  const line = useGitHubLine(workspace, connections, repositories);
  const opening = useGitHubConnect(workspace.id);
  const offered = managesWorkspace(workspace) && connections.length === 0;

  return (
    <SettingsLinkRow
      leading={MARK[INTEGRATION_PROVIDER.GITHUB]}
      label={INTEGRATION_NAME[INTEGRATION_PROVIDER.GITHUB]}
      description={<ReplayMask>{line}</ReplayMask>}
      error={replayMaskedError(refusedShown(opening.refusal, FAILURE_SURFACE.WORKSPACE_GITHUB))}
      onOpen={onOpen}
      control={
        offered
          ? () => (
              <ConnectButton
                running={opening.running}
                busyLabel="Connecting"
                onConnect={opening.connect}
              />
            )
          : undefined
      }
    />
  );
}

function GitHubPage({ workspace }: { workspace: Workspace }): React.JSX.Element {
  const connections = activeGitHubAccounts(workspace);
  const repositories = useTokenRepositories(workspace.id);
  const line = useGitHubLine(workspace, connections, repositories);
  const opening = useGitHubConnect(workspace.id);
  const [addRefusal, setAddRefusal] = useState<string>();
  const connected = connections.length > 0;

  const owns =
    connected ||
    repositories.read !== TOKEN_REPOSITORIES_READ.READY ||
    repositories.listed.length > 0;

  return (
    <>
      <SettingsSection>
        <SettingsRow
          leading={MARK[INTEGRATION_PROVIDER.GITHUB]}
          label={INTEGRATION_NAME[INTEGRATION_PROVIDER.GITHUB]}
          description={<ReplayMask>{line}</ReplayMask>}
          error={replayMaskedError(
            refusedShown(opening.refusal ?? addRefusal, FAILURE_SURFACE.WORKSPACE_GITHUB),
          )}
        >
          {() =>
            !managesWorkspace(workspace) ? null : connected ? (
              <Button
                variant={BUTTON_VARIANT.OUTLINE}
                icon={<ExternalLinkIcon />}
                busy={opening.running}
                busyLabel="Opening GitHub"
                onClick={opening.connect}
              >
                Manage on GitHub
              </Button>
            ) : (
              <ConnectButton
                running={opening.running}
                busyLabel="Connecting"
                onConnect={opening.connect}
              />
            )
          }
        </SettingsRow>
      </SettingsSection>
      <SettingsSection
        {...settingsSectionHead(SECTION_HEAD.GITHUB_ACCOUNTS)}
        action={
          <AddTokenRepository
            workspaceId={workspace.id}
            repositories={repositories}
            onRefused={setAddRefusal}
          />
        }
      >
        {owns ? (
          <>
            <GitHubAccountRows workspaceId={workspace.id} connections={connections} />
            <TokenOwnerRows repositories={repositories} />
          </>
        ) : (
          <SettingsLine>{noneYetWords(TERM.REPOSITORY)}</SettingsLine>
        )}
      </SettingsSection>
    </>
  );
}

function useIntegrationsRead(workspace: Workspace) {
  const read = useQuery(workspaceIntegrationsQuery(workspace.id));
  const retry = useMutation(workspaceIntegrationsRetryMutation());

  return {
    data: read.data,
    failed: read.isError,
    error: read.error,
    retry: () => retry.mutate({ workspaceId: workspace.id }),
  };
}

function useSlackConnect(workspaceId: string) {
  const { mutateAsync } = useMutation(actMutation(ACT_KIND.WORKSPACE_SLACK_BOT_INSTALL));

  return useConnect(() => mutateAsync({ workspaceId }).then(() => undefined));
}

function useSlackChannels(
  workspace: Workspace,
  slack: WorkspaceSlack,
): readonly SlackListedChannel[] | undefined {
  const listed = managesWorkspace(workspace) && slack.team !== undefined;

  return useQuery(slackChannelsQuery(listed ? workspace.id : undefined)).data;
}

function SlackChannelsFailed({ workspace }: { workspace: Workspace }): React.JSX.Element | null {
  const held = useHeld(slackChannelsQuery(workspace.id));
  const { mutate: retry } = useMutation(slackChannelsRetryMutation());

  if (held.standing !== HELD_STANDING.NEVER_FAILED) return null;

  return (
    <ReadFailed
      line={slackChannelsFailedWords(held.cause?.refusal)}
      surface={FAILURE_SURFACE.WORKSPACE_SLACK_BOT_READ}
      about={{ workspaceId: workspace.id }}
      error={{ cause: held.cause }}
      onRetry={() => retry({ workspaceId: workspace.id })}
    />
  );
}

function slackLine(
  team: NonNullable<WorkspaceSlack["team"]>,
  channels: readonly SlackListedChannel[] | undefined,
): ReactNode {
  const joined = channels?.filter((channel) => channel.member).length;

  return (
    <>
      The <ReplayMask>{team.name}</ReplayMask> workspace
      {joined === undefined ? null : `, ${countWords(joined, TERM.CHANNEL)}`}
    </>
  );
}

function SlackConnectRow({ workspace }: { workspace: Workspace }): React.JSX.Element {
  const installing = useSlackConnect(workspace.id);
  const manages = managesWorkspace(workspace);

  return (
    <SettingsRow
      leading={MARK[INTEGRATION_PROVIDER.SLACK]}
      label={INTEGRATION_NAME[INTEGRATION_PROVIDER.SLACK]}
      description={unconnectedServiceWords(INTEGRATION_PROVIDER.SLACK, manages)}
      error={replayMaskedError(
        refusedShown(installing.refusal, FAILURE_SURFACE.WORKSPACE_SLACK_BOT),
      )}
    >
      {() =>
        manages ? (
          <ConnectButton
            running={installing.running}
            busyLabel="Opening Slack"
            onConnect={installing.connect}
          />
        ) : null
      }
    </SettingsRow>
  );
}

function SlackLinkRow({
  workspace,
  slack,
  onOpen,
}: {
  workspace: Workspace;
  slack: WorkspaceSlack;
  onOpen: () => void;
}): React.JSX.Element {
  const channels = useSlackChannels(workspace, slack);

  if (slack.team === undefined) return <SlackConnectRow workspace={workspace} />;

  return (
    <SettingsLinkRow
      leading={MARK[INTEGRATION_PROVIDER.SLACK]}
      label={INTEGRATION_NAME[INTEGRATION_PROVIDER.SLACK]}
      description={slackLine(slack.team, channels)}
      onOpen={onOpen}
    />
  );
}

function SlackDisconnect({ workspace }: { workspace: Workspace }): React.JSX.Element {
  const { mutateAsync: sendWorkspaceSlackBotDisconnect, ...slackLeaving } = useMutation(
    actMutation(ACT_KIND.WORKSPACE_SLACK_BOT_DISCONNECT),
  );

  const workspaceId = workspace.id;

  const disconnectRefusalToast = useRefusalToast(FAILURE_SURFACE.WORKSPACE_SLACK_BOT_DISCONNECT);

  const disconnectAct = useConfirmAct(
    slackLeaving,
    {
      send: () => sendWorkspaceSlackBotDisconnect({ workspaceId }),
      answered: () => ANSWER_ACCEPTED,
      failed: refusedWith,
    },
    { answered: () => ANSWER_ACCEPTED, said: disconnectRefusalToast },
  );

  const disconnect = useConfirmDialog(
    { subject: true, surfaceOpen: true },
    disconnectAct,
    confirmFailure(FAILURE_SURFACE.WORKSPACE_SLACK_BOT_DISCONNECT),
  );

  return (
    <SettingsSection>
      <SettingsRow
        label="Disconnect Slack"
        description={`${PRODUCT_NAME} stops messaging this workspace's members in Slack. The bot stays installed until a Slack admin removes it.`}
      >
        {() => (
          <Button
            variant={BUTTON_VARIANT.DANGER_OUTLINE}
            busy={disconnect.busy}
            busyLabel={DISCONNECT.RUNNING}
            onClick={disconnect.ask}
          >
            {DISCONNECT.PRESS}
          </Button>
        )}
      </SettingsRow>
      <ConfirmDialog
        open
        confirm={disconnect}
        question={{
          title: `Disconnect the Slack bot from ${workspace.name}?`,
          replayUnmasked: true,
          titleReplayMasked: true,
          body: `${PRODUCT_NAME} stops messaging this workspace's members in Slack. The bot stays installed in Slack until a Slack admin removes it.`,
          verb: "Disconnect Slack bot",
          running: DISCONNECT.RUNNING,
          loss: CONFIRM_LOSS.AFFECTS_OTHERS,
        }}
      />
    </SettingsSection>
  );
}

function SlackPage({
  workspace,
  slack,
}: {
  workspace: Workspace;
  slack: WorkspaceSlack;
}): React.JSX.Element {
  const channels = useSlackChannels(workspace, slack);
  const [addRefusal, setAddRefusal] = useState<string>();
  const managerApps = useWorkspaceExperiment(workspace.id, EXPERIMENT.MANAGER_SLACK_APPS);
  const { team } = slack;

  if (team === undefined) {
    return (
      <SettingsSection>
        <SlackConnectRow workspace={workspace} />
      </SettingsSection>
    );
  }

  const manages = managesWorkspace(workspace);

  return (
    <>
      <SettingsSection>
        <SettingsRow
          leading={MARK[INTEGRATION_PROVIDER.SLACK]}
          label={INTEGRATION_NAME[INTEGRATION_PROVIDER.SLACK]}
          description={slackLine(team, channels)}
          error={replayMaskedError(
            refusedShown(addRefusal, FAILURE_SURFACE.WORKSPACE_SLACK_BOT_CHANNEL),
          )}
        />
      </SettingsSection>
      {managerApps ? (
        <>
          <SlackConfigTokenSection workspaceId={workspace.id} />
          <SlackManagerAppsSection workspaceId={workspace.id} />
        </>
      ) : null}
      {manages ? (
        <>
          <SettingsSection
            {...settingsSectionHead(SECTION_HEAD.SLACK_CHANNELS)}
            action={
              channels === undefined ? undefined : (
                <AddSlackChannel
                  workspaceId={workspace.id}
                  channels={channels}
                  onRefused={setAddRefusal}
                />
              )
            }
          >
            <SlackChannelsFailed workspace={workspace} />
            <SlackBotChannelRows workspace={workspace} slack={slack} channels={channels} />
          </SettingsSection>
          <SlackDisconnect workspace={workspace} />
        </>
      ) : null}
    </>
  );
}

function useSentryConnect(workspaceId: string) {
  const { mutateAsync } = useMutation(actMutation(ACT_KIND.WORKSPACE_SENTRY_INSTALL));

  return useConnect(() => mutateAsync({ workspaceId }).then(() => undefined));
}

function sentryLine(sentry: WorkspaceSentry): ReactNode {
  const accounts = sentry.installations.flatMap((one) =>
    one.account === undefined ? [] : [one.account],
  );

  if (accounts.length === 0) return "Its alerts and new issues start automations";

  return (
    <>
      <ReplayMask>{andList(accounts)}</ReplayMask>'s alerts and new issues start automations
    </>
  );
}

function SentryConnectRow({ workspace }: { workspace: Workspace }): React.JSX.Element {
  const installing = useSentryConnect(workspace.id);
  const manages = managesWorkspace(workspace);

  return (
    <SettingsRow
      leading={MARK[INTEGRATION_PROVIDER.SENTRY]}
      label={INTEGRATION_NAME[INTEGRATION_PROVIDER.SENTRY]}
      description={unconnectedServiceWords(INTEGRATION_PROVIDER.SENTRY, manages)}
      error={replayMaskedError(refusedShown(installing.refusal, FAILURE_SURFACE.WORKSPACE_SENTRY))}
    >
      {() =>
        manages ? (
          <ConnectButton
            running={installing.running}
            busyLabel="Opening Sentry"
            onConnect={installing.connect}
          />
        ) : null
      }
    </SettingsRow>
  );
}

function SentryLinkRow({
  workspace,
  sentry,
  onOpen,
}: {
  workspace: Workspace;
  sentry: WorkspaceSentry;
  onOpen: () => void;
}): React.JSX.Element {
  if (sentry.installations.length === 0) return <SentryConnectRow workspace={workspace} />;

  return (
    <SettingsLinkRow
      leading={MARK[INTEGRATION_PROVIDER.SENTRY]}
      label={INTEGRATION_NAME[INTEGRATION_PROVIDER.SENTRY]}
      description={sentryLine(sentry)}
      onOpen={onOpen}
    />
  );
}

function SentryDisconnects({
  workspace,
  sentry,
}: {
  workspace: Workspace;
  sentry: WorkspaceSentry;
}): React.JSX.Element {
  const { mutateAsync: sendWorkspaceSentryDisconnect, ...sentryLeaving } = useMutation(
    actMutation(ACT_KIND.WORKSPACE_SENTRY_DISCONNECT),
  );

  const workspaceId = workspace.id;
  const [leaving, setLeaving] = useState<WorkspaceSentryInstallation>();

  const stillListed =
    leaving !== undefined &&
    sentry.installations.some((one) => one.installationId === leaving.installationId);

  const disconnectRefusalToast = useRefusalToast(FAILURE_SURFACE.WORKSPACE_SENTRY_DISCONNECT);

  const disconnectAct = useConfirmAct(
    sentryLeaving,
    {
      send: () =>
        leaving === undefined
          ? Promise.resolve()
          : sendWorkspaceSentryDisconnect({ workspaceId, installationId: leaving.installationId }),
      answered: () => ANSWER_ACCEPTED,
      failed: refusedWith,
    },
    { answered: () => ANSWER_ACCEPTED, said: disconnectRefusalToast },
  );

  const disconnect = useConfirmDialog(
    { subject: stillListed, surfaceOpen: true },
    disconnectAct,
    confirmFailure(FAILURE_SURFACE.WORKSPACE_SENTRY_DISCONNECT),
  );

  const lone = sentry.installations.length === 1;

  return (
    <SettingsSection>
      {sentry.installations.map((installation) => (
        <SettingsRow
          key={installation.installationId}
          label={
            lone || installation.account === undefined ? (
              "Disconnect Sentry"
            ) : (
              <>
                Disconnect <ReplayMask>{installation.account}</ReplayMask>
              </>
            )
          }
          description="Its alerts and new issues stop triggering this workspace's automations."
        >
          {() => (
            <Button
              variant={BUTTON_VARIANT.DANGER_OUTLINE}
              busy={disconnect.busy && leaving?.installationId === installation.installationId}
              busyLabel={DISCONNECT.RUNNING}
              onClick={() => {
                setLeaving(installation);
                disconnect.ask();
              }}
            >
              {DISCONNECT.PRESS}
            </Button>
          )}
        </SettingsRow>
      ))}
      <ConfirmDialog
        open
        confirm={disconnect}
        question={{
          title: `Disconnect Sentry from ${workspace.name}?`,
          replayUnmasked: true,
          titleReplayMasked: true,
          body: `Its alerts and new issues stop triggering this workspace's automations. Uninstall ${PRODUCT_NAME} in Sentry's settings to remove it there too.`,
          verb: "Disconnect Sentry",
          running: DISCONNECT.RUNNING,
          loss: CONFIRM_LOSS.AFFECTS_OTHERS,
        }}
      />
    </SettingsSection>
  );
}

function SentryPage({
  workspace,
  sentry,
}: {
  workspace: Workspace;
  sentry: WorkspaceSentry;
}): React.JSX.Element {
  if (sentry.installations.length === 0) {
    return (
      <SettingsSection>
        <SentryConnectRow workspace={workspace} />
      </SettingsSection>
    );
  }

  return (
    <>
      <SettingsSection>
        {sentry.installations.map((installation) => (
          <SettingsRow
            key={installation.installationId}
            leading={MARK[INTEGRATION_PROVIDER.SENTRY]}
            label={
              installation.account === undefined ? (
                INTEGRATION_NAME[INTEGRATION_PROVIDER.SENTRY]
              ) : (
                <ReplayMask>{installation.account}</ReplayMask>
              )
            }
            description="Its alerts and new issues start this workspace's automations"
          />
        ))}
      </SettingsSection>
      {managesWorkspace(workspace) ? (
        <SentryDisconnects workspace={workspace} sentry={sentry} />
      ) : null}
    </>
  );
}

function UnavailableRow({ service }: { service: WorkspaceService }): React.JSX.Element {
  return (
    <SettingsSection>
      <SettingsRow
        leading={MARK[service]}
        label={INTEGRATION_NAME[service]}
        description={`${INTEGRATION_NAME[service]} isn't available here.`}
      />
    </SettingsSection>
  );
}

function IntegrationsRead({
  workspace,
  failedLine,
  failedSurface,
  children,
}: {
  workspace: Workspace;
  failedLine: string;
  failedSurface: FailureSurface;
  children: (integrations: {
    slack: WorkspaceSlack;
    sentry: WorkspaceSentry;
  }) => React.JSX.Element | null;
}): React.JSX.Element | null {
  const read = useIntegrationsRead(workspace);

  if (read.data === undefined) {
    return read.failed ? (
      <ReadFailed
        line={failedLine}
        surface={failedSurface}
        error={read.error}
        onRetry={read.retry}
      />
    ) : null;
  }

  return children(read.data);
}

export function WorkspaceConnectionRows({
  workspace,
  onOpen,
}: {
  workspace: Workspace;
  onOpen: (service: SettingsSubPage) => void;
}): React.JSX.Element {
  return (
    <>
      <GitHubLinkRow workspace={workspace} onOpen={() => onOpen(INTEGRATION_PROVIDER.GITHUB)} />
      <IntegrationsRead
        workspace={workspace}
        failedLine={WORKSPACE_READ_FAILED.SLACK_BOT}
        failedSurface={FAILURE_SURFACE.WORKSPACE_SLACK_BOT_READ}
      >
        {({ slack }) =>
          slack.configured ? (
            <SlackLinkRow
              workspace={workspace}
              slack={slack}
              onOpen={() => onOpen(INTEGRATION_PROVIDER.SLACK)}
            />
          ) : null
        }
      </IntegrationsRead>
      <IntegrationsRead
        workspace={workspace}
        failedLine={WORKSPACE_READ_FAILED.SENTRY}
        failedSurface={FAILURE_SURFACE.WORKSPACE_SENTRY_READ}
      >
        {({ sentry }) =>
          sentry.configured ? (
            <SentryLinkRow
              workspace={workspace}
              sentry={sentry}
              onOpen={() => onOpen(INTEGRATION_PROVIDER.SENTRY)}
            />
          ) : null
        }
      </IntegrationsRead>
    </>
  );
}

export function WorkspaceIntegrationPage({
  workspace,
  service,
}: {
  workspace: Workspace;
  service: SettingsSubPage;
}): React.JSX.Element | null {
  switch (service) {
    case INTEGRATION_PROVIDER.GITHUB:
      return <GitHubPage workspace={workspace} />;
    case INTEGRATION_PROVIDER.SLACK:
      return (
        <IntegrationsRead
          workspace={workspace}
          failedLine={WORKSPACE_READ_FAILED.SLACK_BOT}
          failedSurface={FAILURE_SURFACE.WORKSPACE_SLACK_BOT_READ}
        >
          {({ slack }) =>
            !slack.configured ? (
              <UnavailableRow service={INTEGRATION_PROVIDER.SLACK} />
            ) : (
              <SlackPage key={slack.team?.id} workspace={workspace} slack={slack} />
            )
          }
        </IntegrationsRead>
      );
    case INTEGRATION_PROVIDER.SENTRY:
      return (
        <IntegrationsRead
          workspace={workspace}
          failedLine={WORKSPACE_READ_FAILED.SENTRY}
          failedSurface={FAILURE_SURFACE.WORKSPACE_SENTRY_READ}
        >
          {({ sentry }) =>
            sentry.configured ? (
              <SentryPage workspace={workspace} sentry={sentry} />
            ) : (
              <UnavailableRow service={INTEGRATION_PROVIDER.SENTRY} />
            )
          }
        </IntegrationsRead>
      );
    default:
      return null;
  }
}
