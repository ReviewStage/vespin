import {
  activeGitHubAccounts,
  GITHUB_APPROVAL_WORDS,
  githubApprovalPending,
} from "@repo/features/github-held-elsewhere";
import { INTEGRATION_NAME, INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import type { WorkspaceLinear } from "@repo/features/linear-install-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import type { WorkspaceSentry } from "@repo/features/sentry-install-wire";
import { FAILURE_SURFACE, type FailureSurface } from "@repo/features/shown-failure";
import { noneYetWords, TERM } from "@repo/features/words";
import { linearReachable, type WorkspaceSlack } from "@repo/features/workspace-integrations-live";
import { managesWorkspace } from "@repo/features/workspace-role";
import { WORKSPACE_READ_FAILED } from "@repo/features/workspace-settings-words";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import type { SettingsSubPage } from "@repo/settings/settings-views";
import {
  BUTTON_VARIANT,
  Button,
  type ButtonSize,
  CONFIRM_LOSS,
  ConfirmDialog,
  GAP,
  Inline,
  ProviderMark,
  SettingsLinkRow,
  SettingsRow,
  SettingsRowMark,
  SettingsSection,
} from "@repo/ui";
import { ExternalLinkIcon } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { rejectionWords, useAsyncAction } from "@repo/ui/use-async-action";
import { useMutation } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import type { ActVariables } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { ANSWER_ACCEPTED, refusedWith, useConfirmAtOnce } from "../confirm-act.js";
import { refusedShown } from "../failure-report.js";
import { useLiveRead, workspaceIntegrationsQuery } from "../live-reads.js";
import { HeldElsewhereNotices } from "../onboarding/setup-github.js";
import { GitHubRepositoriesEditor, useEditsRepositories } from "./github-repositories-editor.js";
import { ReadFailed, replayMaskedError } from "./marks.js";
import { SECTION as SECTION_HEAD, settingsSectionHead } from "./settings-sections.js";
import { SlackConfigTokensSection } from "./slack-config-token.js";
import { GitHubAccountRows } from "./workspace-github-accounts.js";
import {
  AddTokenRepository,
  TOKEN_REPOSITORIES_READ,
  TokenOwnerRows,
  useTokenRepositories,
} from "./workspace-token-repositories.js";

const WORKSPACE_SERVICES = [
  INTEGRATION_PROVIDER.GITHUB,
  INTEGRATION_PROVIDER.SLACK,
  INTEGRATION_PROVIDER.SENTRY,
  INTEGRATION_PROVIDER.LINEAR,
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
  [INTEGRATION_PROVIDER.LINEAR]: (
    <SettingsRowMark>
      <ProviderMark provider={INTEGRATION_PROVIDER.LINEAR} />
    </SettingsRowMark>
  ),
} as const satisfies Record<WorkspaceService, ReactNode>;

const DISCONNECT = {
  PRESS: "Disconnect",
  RUNNING: "Disconnecting",
} as const;

export function ConnectButton({
  running,
  busyLabel,
  size,
  onConnect,
}: {
  running: boolean;
  busyLabel: string;
  size?: ButtonSize | undefined;
  onConnect: () => void;
}): React.JSX.Element {
  return (
    <Button
      variant={BUTTON_VARIANT.OUTLINE}
      size={size}
      busy={running}
      busyLabel={busyLabel}
      onClick={onConnect}
    >
      {CONNECT}
    </Button>
  );
}

export interface Connect {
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

function githubApprovalLine(workspace: Workspace): string | undefined {
  if (!githubApprovalPending(workspace)) return undefined;
  const { REQUESTED, CONNECT: ONCE } = GITHUB_APPROVAL_WORDS;

  return managesWorkspace(workspace) ? `${REQUESTED}. ${ONCE}` : REQUESTED;
}

function GitHubLinkRow({
  workspace,
  onOpen,
}: {
  workspace: Workspace;
  onOpen: () => void;
}): React.JSX.Element {
  const connections = activeGitHubAccounts(workspace);
  const opening = useGitHubConnect(workspace.id);
  const offered = managesWorkspace(workspace) && connections.length === 0;

  return (
    <SettingsLinkRow
      leading={MARK[INTEGRATION_PROVIDER.GITHUB]}
      label={INTEGRATION_NAME[INTEGRATION_PROVIDER.GITHUB]}
      description={githubApprovalLine(workspace)}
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
  const opening = useGitHubConnect(workspace.id);
  const [addRefusal, setAddRefusal] = useState<string>();
  const [editing, setEditing] = useState(false);
  const connected = connections.length > 0;
  const edits = useEditsRepositories(workspace.id, connected, repositories);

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
          description={githubApprovalLine(workspace)}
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
      {connected ? null : <HeldElsewhereNotices workspaceId={workspace.id} />}
      {editing ? (
        <GitHubRepositoriesEditor
          workspaceId={workspace.id}
          connected={connected}
          onClose={() => setEditing(false)}
        />
      ) : (
        <SettingsSection
          {...settingsSectionHead(SECTION_HEAD.GITHUB_ACCOUNTS)}
          action={
            <Inline gap={GAP.CONTROL}>
              <AddTokenRepository
                workspaceId={workspace.id}
                repositories={repositories}
                onRefused={setAddRefusal}
              />
              {edits ? (
                <Button variant={BUTTON_VARIANT.OUTLINE} onClick={() => setEditing(true)}>
                  Edit
                </Button>
              ) : null}
            </Inline>
          }
          empty={owns ? undefined : noneYetWords(TERM.REPOSITORY)}
        >
          {owns ? (
            <>
              <GitHubAccountRows workspaceId={workspace.id} connections={connections} />
              <TokenOwnerRows repositories={repositories} />
            </>
          ) : null}
        </SettingsSection>
      )}
    </>
  );
}

export function useSlackConnect(workspaceId: string) {
  const { mutateAsync } = useMutation(actMutation(ACT_KIND.WORKSPACE_SLACK_BOT_INSTALL));

  return useConnect(() => mutateAsync({ workspaceId }).then(() => undefined));
}

function SlackConnectRow({ workspace }: { workspace: Workspace }): React.JSX.Element {
  const installing = useSlackConnect(workspace.id);
  const manages = managesWorkspace(workspace);

  return (
    <SettingsRow
      leading={MARK[INTEGRATION_PROVIDER.SLACK]}
      label={INTEGRATION_NAME[INTEGRATION_PROVIDER.SLACK]}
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
  if (slack.team === undefined) return <SlackConnectRow workspace={workspace} />;

  return (
    <SettingsLinkRow
      leading={MARK[INTEGRATION_PROVIDER.SLACK]}
      label={INTEGRATION_NAME[INTEGRATION_PROVIDER.SLACK]}
      onOpen={onOpen}
    />
  );
}

type DisconnectKind =
  | typeof ACT_KIND.WORKSPACE_SLACK_BOT_DISCONNECT
  | typeof ACT_KIND.WORKSPACE_SENTRY_DISCONNECT
  | typeof ACT_KIND.WORKSPACE_LINEAR_DISCONNECT;

interface DisconnectWords {
  readonly title: string;
  readonly body: string;
  readonly verb: string;
}

function ServiceDisconnect<Kind extends DisconnectKind>({
  kind,
  variables,
  surface,
  words,
}: {
  kind: Kind;
  variables: ActVariables<Kind>;
  surface: FailureSurface;
  words: DisconnectWords;
}): React.JSX.Element {
  const { mutateAsync: sendDisconnect } = useMutation(actMutation(kind));

  const disconnect = useConfirmAtOnce(
    { send: () => sendDisconnect(variables), failed: refusedWith },
    { surface, answered: () => ANSWER_ACCEPTED },
  );

  return (
    <>
      <Button
        variant={BUTTON_VARIANT.DANGER_OUTLINE}
        busy={disconnect.busy}
        busyLabel={DISCONNECT.RUNNING}
        onClick={disconnect.ask}
      >
        {DISCONNECT.PRESS}
      </Button>
      <ConfirmDialog
        open
        confirm={disconnect}
        question={{
          title: words.title,
          titleReplayMasked: true,
          body: words.body,
          verb: words.verb,
          running: DISCONNECT.RUNNING,
          loss: CONFIRM_LOSS.AFFECTS_OTHERS,
        }}
      />
    </>
  );
}

function SlackPage({
  workspace,
  slack,
}: {
  workspace: Workspace;
  slack: WorkspaceSlack;
}): React.JSX.Element {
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
        >
          {() =>
            manages ? (
              <ServiceDisconnect
                kind={ACT_KIND.WORKSPACE_SLACK_BOT_DISCONNECT}
                variables={{ workspaceId: workspace.id }}
                surface={FAILURE_SURFACE.WORKSPACE_SLACK_BOT_DISCONNECT}
                words={{
                  title: `Disconnect the Slack bot from ${workspace.name}?`,
                  body: `${PRODUCT_NAME} stops messaging this workspace's members in Slack. The bot stays installed in Slack until a Slack admin removes it.`,
                  verb: "Disconnect Slack bot",
                }}
              />
            ) : null
          }
        </SettingsRow>
      </SettingsSection>
      <SlackConfigTokensSection workspace={workspace} teamName={team.name} />
    </>
  );
}

function useSentryConnect(workspaceId: string) {
  const { mutateAsync } = useMutation(actMutation(ACT_KIND.WORKSPACE_SENTRY_INSTALL));

  return useConnect(() => mutateAsync({ workspaceId }).then(() => undefined));
}

function SentryConnectRow({ workspace }: { workspace: Workspace }): React.JSX.Element {
  const installing = useSentryConnect(workspace.id);
  const manages = managesWorkspace(workspace);

  return (
    <SettingsRow
      leading={MARK[INTEGRATION_PROVIDER.SENTRY]}
      label={INTEGRATION_NAME[INTEGRATION_PROVIDER.SENTRY]}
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
      onOpen={onOpen}
    />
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

  const manages = managesWorkspace(workspace);

  return (
    <SettingsSection>
      {sentry.installations.map((installation) => (
        <SettingsRow
          key={installation.installationId}
          leading={MARK[INTEGRATION_PROVIDER.SENTRY]}
          label={
            installation.account === undefined ? (
              INTEGRATION_NAME[INTEGRATION_PROVIDER.SENTRY]
            ) : (
              <ReplayPrivate>{installation.account}</ReplayPrivate>
            )
          }
        >
          {() =>
            manages ? (
              <ServiceDisconnect
                kind={ACT_KIND.WORKSPACE_SENTRY_DISCONNECT}
                variables={{
                  workspaceId: workspace.id,
                  installationId: installation.installationId,
                }}
                surface={FAILURE_SURFACE.WORKSPACE_SENTRY_DISCONNECT}
                words={{
                  title: `Disconnect Sentry from ${workspace.name}?`,
                  body: `Its alerts and new issues stop triggering this workspace's automations. Uninstall ${PRODUCT_NAME} in Sentry's settings to remove it there too.`,
                  verb: "Disconnect Sentry",
                }}
              />
            ) : null
          }
        </SettingsRow>
      ))}
    </SettingsSection>
  );
}

function useLinearConnect(workspaceId: string) {
  const { mutateAsync } = useMutation(actMutation(ACT_KIND.WORKSPACE_LINEAR_INSTALL));

  return useConnect(() => mutateAsync({ workspaceId }).then(() => undefined));
}

function LinearConnectRow({ workspace }: { workspace: Workspace }): React.JSX.Element {
  const installing = useLinearConnect(workspace.id);
  const manages = managesWorkspace(workspace);

  return (
    <SettingsRow
      leading={MARK[INTEGRATION_PROVIDER.LINEAR]}
      label={INTEGRATION_NAME[INTEGRATION_PROVIDER.LINEAR]}
      error={replayMaskedError(refusedShown(installing.refusal, FAILURE_SURFACE.WORKSPACE_LINEAR))}
    >
      {() =>
        manages ? (
          <ConnectButton
            running={installing.running}
            busyLabel="Opening Linear"
            onConnect={installing.connect}
          />
        ) : null
      }
    </SettingsRow>
  );
}

function LinearLinkRow({
  workspace,
  linear,
  onOpen,
}: {
  workspace: Workspace;
  linear: WorkspaceLinear;
  onOpen: () => void;
}): React.JSX.Element {
  if (linear.organizations.length === 0) return <LinearConnectRow workspace={workspace} />;

  return (
    <SettingsLinkRow
      leading={MARK[INTEGRATION_PROVIDER.LINEAR]}
      label={INTEGRATION_NAME[INTEGRATION_PROVIDER.LINEAR]}
      onOpen={onOpen}
    />
  );
}

function LinearPage({
  workspace,
  linear,
}: {
  workspace: Workspace;
  linear: WorkspaceLinear;
}): React.JSX.Element {
  if (linear.organizations.length === 0) {
    return (
      <SettingsSection>
        <LinearConnectRow workspace={workspace} />
      </SettingsSection>
    );
  }

  const manages = managesWorkspace(workspace);

  return (
    <SettingsSection>
      {linear.organizations.map((organization) => (
        <SettingsRow
          key={organization.organizationId}
          leading={MARK[INTEGRATION_PROVIDER.LINEAR]}
          label={
            organization.name === undefined ? (
              INTEGRATION_NAME[INTEGRATION_PROVIDER.LINEAR]
            ) : (
              <ReplayPrivate>{organization.name}</ReplayPrivate>
            )
          }
          description="Its issues and comments start this workspace's automations"
        >
          {() =>
            manages ? (
              <ServiceDisconnect
                kind={ACT_KIND.WORKSPACE_LINEAR_DISCONNECT}
                variables={{
                  workspaceId: workspace.id,
                  organizationId: organization.organizationId,
                }}
                surface={FAILURE_SURFACE.WORKSPACE_LINEAR_DISCONNECT}
                words={{
                  title: `Disconnect Linear from ${workspace.name}?`,
                  body: `Its issues and comments stop triggering this workspace's automations. Uninstall ${PRODUCT_NAME} in Linear's settings to remove it there too.`,
                  verb: "Disconnect Linear",
                }}
              />
            ) : null
          }
        </SettingsRow>
      ))}
    </SettingsSection>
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
    linear: WorkspaceLinear;
    slack: WorkspaceSlack;
    sentry: WorkspaceSentry;
  }) => React.JSX.Element | null;
}): React.JSX.Element | null {
  const { held, retry } = useLiveRead(workspaceIntegrationsQuery(workspace.id));
  const integrations = heldValue(held);

  if (integrations === undefined) {
    return held.standing === HELD_STANDING.NEVER_FAILED ? (
      <ReadFailed line={failedLine} surface={failedSurface} error={held} onRetry={retry} />
    ) : null;
  }

  return children(integrations);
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
      <IntegrationsRead
        workspace={workspace}
        failedLine={WORKSPACE_READ_FAILED.LINEAR}
        failedSurface={FAILURE_SURFACE.WORKSPACE_LINEAR_READ}
      >
        {({ linear }) =>
          linearReachable(linear) ? (
            <LinearLinkRow
              workspace={workspace}
              linear={linear}
              onOpen={() => onOpen(INTEGRATION_PROVIDER.LINEAR)}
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
    case INTEGRATION_PROVIDER.LINEAR:
      return (
        <IntegrationsRead
          workspace={workspace}
          failedLine={WORKSPACE_READ_FAILED.LINEAR}
          failedSurface={FAILURE_SURFACE.WORKSPACE_LINEAR_READ}
        >
          {({ linear }) =>
            linearReachable(linear) ? (
              <LinearPage workspace={workspace} linear={linear} />
            ) : (
              <UnavailableRow service={INTEGRATION_PROVIDER.LINEAR} />
            )
          }
        </IntegrationsRead>
      );
    default:
      return null;
  }
}
