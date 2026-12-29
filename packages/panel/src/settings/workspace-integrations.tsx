import { activeGitHubAccounts, githubApprovalLine } from "@repo/features/github-held-elsewhere";
import { INTEGRATIONS_PAGE_WORDS } from "@repo/features/integration-settings-words";
import { INTEGRATION_NAME, INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import type { WorkspaceLinear } from "@repo/features/linear-install-wire";
import type { WorkspaceSentry } from "@repo/features/sentry-install-wire";
import { FAILURE_SURFACE, type FailureSurface } from "@repo/features/shown-failure";
import { noneYetWords, TERM } from "@repo/features/words";
import { linearReachable } from "@repo/features/workspace-integrations-live";
import { managesWorkspace } from "@repo/features/workspace-role";
import {
  LINEAR_CONNECTED_LINE,
  WORKSPACE_SERVICE_OPENING,
  WORKSPACE_SERVICE_WORDS,
  workspaceServiceDisconnectQuestion,
} from "@repo/features/workspace-services";
import { WORKSPACE_READ_FAILED } from "@repo/features/workspace-settings-words";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import type { SettingsSubPage } from "@repo/settings/settings-views";
import {
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  type ButtonSize,
  CONFIRM_LOSS,
  ConfirmDialog,
  GAP,
  Inline,
  ProviderMark,
  SETTINGS_ROW_CONTROLS,
  SettingsLinkRow,
  SettingsRow,
  SettingsRowMark,
  SettingsSection,
  usePhoneSettingsRows,
} from "@repo/ui";
import { ExternalLinkIcon, GLYPH } from "@repo/ui/icons";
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
import { MenuRow } from "./menu-row.js";
import { SECTION as SECTION_HEAD, settingsSectionHead } from "./settings-sections.js";
import { GitHubAccountRows } from "./workspace-github-accounts.js";
import {
  AddTokenRepository,
  TOKEN_REPOSITORIES_READ,
  TokenOwnerRows,
  useTokenRepositories,
} from "./workspace-token-repositories.js";

const CONNECTIONS = [
  INTEGRATION_PROVIDER.GITHUB,
  INTEGRATION_PROVIDER.SENTRY,
  INTEGRATION_PROVIDER.LINEAR,
] as const satisfies readonly SettingsSubPage[];

type Connection = (typeof CONNECTIONS)[number];

export const WORKSPACE_SERVICE_COUNT = CONNECTIONS.length;

const MARK = {
  [INTEGRATION_PROVIDER.GITHUB]: (
    <SettingsRowMark>
      <ProviderMark provider={INTEGRATION_PROVIDER.GITHUB} />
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
} as const satisfies Record<Connection, ReactNode>;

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
      {WORKSPACE_SERVICE_WORDS.CONNECT}
    </Button>
  );
}

function useConnectSize(): ButtonSize | undefined {
  return usePhoneSettingsRows() ? BUTTON_SIZE.COMPACT : undefined;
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

function GitHubLinkRow({
  workspace,
  onOpen,
}: {
  workspace: Workspace;
  onOpen: () => void;
}): React.JSX.Element {
  const connections = activeGitHubAccounts(workspace);
  const opening = useGitHubConnect(workspace.id);
  const size = useConnectSize();
  const offered = managesWorkspace(workspace) && connections.length === 0;

  return (
    <SettingsLinkRow
      leading={MARK[INTEGRATION_PROVIDER.GITHUB]}
      label={INTEGRATION_NAME[INTEGRATION_PROVIDER.GITHUB]}
      description={githubApprovalLine(workspace)}
      error={replayMaskedError(refusedShown(opening.refusal, FAILURE_SURFACE.WORKSPACE_GITHUB))}
      onOpen={onOpen}
      controls={SETTINGS_ROW_CONTROLS.BESIDE}
      control={
        offered
          ? () => (
              <ConnectButton
                size={size}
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

type DisconnectKind =
  | typeof ACT_KIND.WORKSPACE_SENTRY_DISCONNECT
  | typeof ACT_KIND.WORKSPACE_LINEAR_DISCONNECT;

function ConnectedServiceRow<Kind extends DisconnectKind>({
  workspace,
  service,
  account,
  description,
  kind,
  variables,
  surface,
}: {
  workspace: Workspace;
  service: typeof INTEGRATION_PROVIDER.SENTRY | typeof INTEGRATION_PROVIDER.LINEAR;
  account: string | undefined;
  description?: string;
  kind: Kind;
  variables: ActVariables<Kind>;
  surface: FailureSurface;
}): React.JSX.Element {
  const { mutateAsync: sendDisconnect } = useMutation(actMutation(kind));

  const disconnect = useConfirmAtOnce(
    { send: () => sendDisconnect(variables), failed: refusedWith },
    { surface, answered: () => ANSWER_ACCEPTED },
  );

  const actions = managesWorkspace(workspace)
    ? [
        {
          label: WORKSPACE_SERVICE_WORDS.DISCONNECT,
          icon: <GLYPH.DISCONNECT />,
          danger: true,
          onSelect: disconnect.ask,
        },
      ]
    : [];

  return (
    <>
      <MenuRow
        thing={account ?? INTEGRATION_NAME[service]}
        actions={actions}
        row={{
          leading: MARK[service],
          label:
            account === undefined ? (
              INTEGRATION_NAME[service]
            ) : (
              <ReplayPrivate>{account}</ReplayPrivate>
            ),
          description,
        }}
      />
      <ConfirmDialog
        open
        confirm={disconnect}
        question={{
          ...workspaceServiceDisconnectQuestion(service, workspace.name),
          titleReplayMasked: true,
          running: WORKSPACE_SERVICE_WORDS.DISCONNECTING,
          loss: CONFIRM_LOSS.AFFECTS_OTHERS,
        }}
      />
    </>
  );
}

function useSentryConnect(workspaceId: string) {
  const { mutateAsync } = useMutation(actMutation(ACT_KIND.WORKSPACE_SENTRY_INSTALL));

  return useConnect(() => mutateAsync({ workspaceId }).then(() => undefined));
}

function SentryConnectRow({ workspace }: { workspace: Workspace }): React.JSX.Element {
  const installing = useSentryConnect(workspace.id);
  const size = useConnectSize();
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
            size={size}
            running={installing.running}
            busyLabel={WORKSPACE_SERVICE_OPENING[INTEGRATION_PROVIDER.SENTRY]}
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

  return (
    <SettingsSection>
      {sentry.installations.map((installation) => (
        <ConnectedServiceRow
          key={installation.installationId}
          workspace={workspace}
          service={INTEGRATION_PROVIDER.SENTRY}
          account={installation.account}
          kind={ACT_KIND.WORKSPACE_SENTRY_DISCONNECT}
          variables={{ workspaceId: workspace.id, installationId: installation.installationId }}
          surface={FAILURE_SURFACE.WORKSPACE_SENTRY_DISCONNECT}
        />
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
  const size = useConnectSize();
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
            size={size}
            running={installing.running}
            busyLabel={WORKSPACE_SERVICE_OPENING[INTEGRATION_PROVIDER.LINEAR]}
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

  return (
    <SettingsSection>
      {linear.organizations.map((organization) => (
        <ConnectedServiceRow
          key={organization.organizationId}
          workspace={workspace}
          service={INTEGRATION_PROVIDER.LINEAR}
          account={organization.name}
          description={LINEAR_CONNECTED_LINE}
          kind={ACT_KIND.WORKSPACE_LINEAR_DISCONNECT}
          variables={{ workspaceId: workspace.id, organizationId: organization.organizationId }}
          surface={FAILURE_SURFACE.WORKSPACE_LINEAR_DISCONNECT}
        />
      ))}
    </SettingsSection>
  );
}

function UnavailableRow({ service }: { service: Connection }): React.JSX.Element {
  return (
    <SettingsSection>
      <SettingsRow
        leading={MARK[service]}
        label={INTEGRATION_NAME[service]}
        description={INTEGRATIONS_PAGE_WORDS.NOT_OFFERED(INTEGRATION_NAME[service])}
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
