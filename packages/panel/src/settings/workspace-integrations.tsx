import {
  activeGitHubAccounts,
  GITHUB_CONNECT_ANOTHER,
  GITHUB_HELD_WORDS,
  type GitHubHeldElsewhere,
  githubApprovalLine,
  githubMoveHere,
  githubMoveQuestion,
} from "@repo/features/github-held-elsewhere";
import { NO_ACCOUNT_WORDS } from "@repo/features/integration-settings-words";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { FAILURE_SURFACE, type FailureSurface } from "@repo/features/shown-failure";
import { noneYetWords, TERM } from "@repo/features/words";
import { managesWorkspace } from "@repo/features/workspace-role";
import {
  WORKSPACE_SERVICE_LABEL,
  WORKSPACE_SERVICE_OPENING,
  WORKSPACE_SERVICE_WORDS,
  type WorkspaceService,
  type WorkspaceServiceAccount,
  workspaceServiceAccounts,
  workspaceServiceDisconnectQuestion,
  workspaceServiceManage,
  workspaceServiceOffered,
} from "@repo/features/workspace-services";
import { WORKSPACE_READ_FAILED } from "@repo/features/workspace-settings-words";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { SETTINGS_SCOPE_HEADING } from "@repo/settings/settings-views";
import {
  AccountWords,
  ANNOUNCE,
  BUTTON_VARIANT,
  Button,
  type ButtonSize,
  CONFIRM_LOSS,
  ConfirmDialog,
  ErrorLine,
  GAP,
  Inline,
  SETTINGS_ROW_CONTROLS,
  SettingsGroup,
  SettingsRow,
  SettingsSection,
  useConfirmDialog,
  useMenu,
} from "@repo/ui";
import { ExternalLinkIcon, GLYPH } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { rejectionWords, useAsyncAction } from "@repo/ui/use-async-action";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { actMutation } from "../act-mutations.js";
import { ANSWER_ACCEPTED, refusedWith, useConfirmAct, useConfirmAtOnce } from "../confirm-act.js";
import { ActionMenu } from "../desktop/action-menu.js";
import { confirmFailure, refusedShown } from "../failure-report.js";
import { useLiveRead, workspaceIntegrationsQuery } from "../live-reads.js";
import { useHeldElsewhere } from "../onboarding/setup-github.js";
import { useOpenLink } from "../tasks/use-open-link.js";
import { GitHubRepositoriesEditor, useEditsRepositories } from "./github-repositories-editor.js";
import { mockDesign } from "./github-repositories-mock.js";
import { RepositoriesMockup } from "./github-repositories-mockup.js";
import { useConnectSize } from "./integration-provider-page.js";
import { ReadFailed, replayMaskedError } from "./marks.js";
import { MenuRow } from "./menu-row.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { GitHubAccountRows } from "./workspace-github-accounts.js";
import {
  AddTokenRepository,
  TOKEN_REPOSITORIES_READ,
  TokenOwnerRows,
  useTokenRepositories,
} from "./workspace-token-repositories.js";

const GITHUB_APP = "GitHub App";

const CONNECTING = "Connecting";

type ConnectedService = Exclude<WorkspaceService, typeof INTEGRATION_PROVIDER.SLACK>;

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

function GitHubConnectMenu({
  workspace,
  movable,
  opening,
}: {
  workspace: Workspace;
  movable: readonly GitHubHeldElsewhere[];
  opening: Connect;
}): React.JSX.Element {
  const { mutateAsync, ...moving } = useMutation(actMutation(ACT_KIND.WORKSPACE_GITHUB_MOVE));
  const menu = useMenu(true);
  const size = useConnectSize();
  const [asked, setAsked] = useState<GitHubHeldElsewhere>();

  const moveAct = useConfirmAct(moving, {
    send: async () => {
      if (asked === undefined) return;
      await mutateAsync({ workspaceId: workspace.id, sourceWorkspaceId: asked.workspaceId });
    },
    answered: () => ANSWER_ACCEPTED,
    failed: refusedWith,
  });

  const move = useConfirmDialog(moveAct, confirmFailure(FAILURE_SURFACE.WORKSPACE_GITHUB));

  const moves = movable.map((held) => ({
    ...githubMoveHere(held),
    replayMasked: true,
    detailMasked: true,
    icon: <GLYPH.MOVE />,
    onSelect: () => {
      setAsked(held);
      move.ask();
    },
  }));

  const another = {
    label: GITHUB_CONNECT_ANOTHER,
    icon: <ExternalLinkIcon />,
    onSelect: opening.connect,
  };

  return (
    <>
      <Button
        variant={BUTTON_VARIANT.OUTLINE}
        size={size}
        busy={opening.running}
        busyLabel={CONNECTING}
        {...menu.trigger()}
      >
        {WORKSPACE_SERVICE_WORDS.CONNECT}
      </Button>
      {menu.drawn === undefined ? null : (
        <ActionMenu
          label={`${WORKSPACE_SERVICE_WORDS.CONNECT} ${GITHUB_APP}`}
          menu={menu.drawn}
          groups={[moves, [another]]}
          onClose={menu.close}
        />
      )}
      {asked === undefined ? null : (
        <ConfirmDialog
          open
          confirm={move}
          question={{
            ...githubMoveQuestion(asked, workspace.name),
            titleReplayMasked: true,
            bodyReplayMasked: true,
            running: GITHUB_HELD_WORDS.MOVING,
            loss: CONFIRM_LOSS.AFFECTS_OTHERS,
          }}
        />
      )}
    </>
  );
}

function GitHubSections({ workspace }: { workspace: Workspace }): React.JSX.Element {
  const connections = activeGitHubAccounts(workspace);
  const repositories = useTokenRepositories(workspace.id);
  const opening = useGitHubConnect(workspace.id);
  const size = useConnectSize();
  const [addRefusal, setAddRefusal] = useState<string>();
  const [editing, setEditing] = useState(false);
  const connected = connections.length > 0;
  const manages = managesWorkspace(workspace);
  const movable = useHeldElsewhere(workspace.id).filter((held) => held.canMove);
  const edits = useEditsRepositories(workspace.id, connected, repositories);

  const owns =
    connected ||
    repositories.read === TOKEN_REPOSITORIES_READ.FAILED ||
    repositories.listed.length > 0;

  return (
    <>
      {manages ? (
        <SettingsSection>
          <SettingsRow
            controls={SETTINGS_ROW_CONTROLS.BESIDE}
            label={GITHUB_APP}
            description={githubApprovalLine(workspace)}
            error={replayMaskedError(
              refusedShown(opening.refusal, FAILURE_SURFACE.WORKSPACE_GITHUB),
            )}
          >
            {() =>
              connected ? (
                <Button
                  variant={BUTTON_VARIANT.OUTLINE}
                  size={size}
                  icon={<ExternalLinkIcon />}
                  busy={opening.running}
                  busyLabel="Opening GitHub"
                  onClick={opening.connect}
                >
                  Manage on GitHub
                </Button>
              ) : movable.length > 0 ? (
                <GitHubConnectMenu workspace={workspace} movable={movable} opening={opening} />
              ) : (
                <ConnectButton
                  size={size}
                  running={opening.running}
                  busyLabel={CONNECTING}
                  onConnect={opening.connect}
                />
              )
            }
          </SettingsRow>
        </SettingsSection>
      ) : connected ? null : (
        <SettingsSection empty={githubApprovalLine(workspace) ?? NO_ACCOUNT_WORDS} />
      )}
      {mockDesign() !== undefined ? (
        <RepositoriesMockup workspace={workspace} />
      ) : editing ? (
        <GitHubRepositoriesEditor
          workspaceId={workspace.id}
          connected={connected}
          onClose={() => setEditing(false)}
        />
      ) : owns || edits ? (
        <SettingsSection
          {...settingsSectionHead(SECTION.GITHUB_ACCOUNTS)}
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
      ) : null}
      <ErrorLine
        level={ANNOUNCE.ALERT}
        error={replayMaskedError(refusedShown(addRefusal, FAILURE_SURFACE.WORKSPACE_GITHUB))}
      />
    </>
  );
}

export function useSlackConnect(workspaceId: string) {
  const { mutateAsync } = useMutation(actMutation(ACT_KIND.WORKSPACE_SLACK_BOT_INSTALL));

  return useConnect(() => mutateAsync({ workspaceId }).then(() => undefined));
}

interface ServiceTerms {
  readonly install: string;
  readonly installSurface: FailureSurface;
  readonly disconnectSurface: FailureSurface;
  readonly readFailed: string;
  readonly readSurface: FailureSurface;
}

const SERVICE = {
  [INTEGRATION_PROVIDER.SENTRY]: {
    install: ACT_KIND.WORKSPACE_SENTRY_INSTALL,
    installSurface: FAILURE_SURFACE.WORKSPACE_SENTRY,
    disconnectSurface: FAILURE_SURFACE.WORKSPACE_SENTRY_DISCONNECT,
    readFailed: WORKSPACE_READ_FAILED.SENTRY,
    readSurface: FAILURE_SURFACE.WORKSPACE_SENTRY_READ,
  },
  [INTEGRATION_PROVIDER.LINEAR]: {
    install: ACT_KIND.WORKSPACE_LINEAR_INSTALL,
    installSurface: FAILURE_SURFACE.WORKSPACE_LINEAR,
    disconnectSurface: FAILURE_SURFACE.WORKSPACE_LINEAR_DISCONNECT,
    readFailed: WORKSPACE_READ_FAILED.LINEAR,
    readSurface: FAILURE_SURFACE.WORKSPACE_LINEAR_READ,
  },
} as const satisfies Record<ConnectedService, ServiceTerms>;

function ServiceConnectRow({
  workspace,
  service,
}: {
  workspace: Workspace;
  service: ConnectedService;
}): React.JSX.Element {
  const { install, installSurface } = SERVICE[service];
  const label = WORKSPACE_SERVICE_LABEL[service];
  const size = useConnectSize();
  const { mutateAsync } = useMutation(actMutation(install));

  const installing = useConnect(() =>
    mutateAsync({ workspaceId: workspace.id }).then(() => undefined),
  );

  return (
    <SettingsRow
      controls={SETTINGS_ROW_CONTROLS.BESIDE}
      label={label}
      error={replayMaskedError(refusedShown(installing.refusal, installSurface))}
    >
      {() => (
        <ConnectButton
          size={size}
          running={installing.running}
          busyLabel={WORKSPACE_SERVICE_OPENING[service]}
          onConnect={installing.connect}
        />
      )}
    </SettingsRow>
  );
}

function useServiceDisconnect(workspaceId: string, service: ConnectedService, id: string) {
  const sentry = useMutation(actMutation(ACT_KIND.WORKSPACE_SENTRY_DISCONNECT));
  const linear = useMutation(actMutation(ACT_KIND.WORKSPACE_LINEAR_DISCONNECT));

  return useConfirmAtOnce(
    {
      send: () =>
        service === INTEGRATION_PROVIDER.SENTRY
          ? sentry.mutateAsync({ workspaceId, installationId: id }).then(() => undefined)
          : linear.mutateAsync({ workspaceId, organizationId: id }).then(() => undefined),
      failed: refusedWith,
    },
    { surface: SERVICE[service].disconnectSurface, answered: () => ANSWER_ACCEPTED },
  );
}

function ServiceAccountRow({
  workspace,
  service,
  account,
}: {
  workspace: Workspace;
  service: ConnectedService;
  account: WorkspaceServiceAccount;
}): React.JSX.Element {
  const disconnect = useServiceDisconnect(workspace.id, service, account.id);
  const openLink = useOpenLink();
  const label = WORKSPACE_SERVICE_LABEL[service];
  const { name } = account;
  const managed = workspaceServiceManage(service, account);

  const manage =
    managed === undefined
      ? []
      : [
          {
            label: managed.label,
            icon: <ExternalLinkIcon />,
            onSelect: () => openLink(managed.url),
          },
        ];

  const actions = managesWorkspace(workspace)
    ? [
        ...manage,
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
        thing={label}
        actions={actions}
        row={{
          label,
          adornment:
            name === undefined ? undefined : (
              <AccountWords words={name}>
                <ReplayPrivate>{name}</ReplayPrivate>
              </AccountWords>
            ),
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

function ServiceGroup({
  workspace,
  service,
}: {
  workspace: Workspace;
  service: ConnectedService;
}): React.JSX.Element | null {
  const { held, retry } = useLiveRead(workspaceIntegrationsQuery(workspace.id));
  const integrations = heldValue(held);

  if (integrations === undefined) {
    return held.standing === HELD_STANDING.NEVER_FAILED ? (
      <SettingsGroup title={SETTINGS_SCOPE_HEADING.WORKSPACE}>
        <SettingsSection>
          <ReadFailed
            line={SERVICE[service].readFailed}
            surface={SERVICE[service].readSurface}
            error={held}
            onRetry={retry}
          />
        </SettingsSection>
      </SettingsGroup>
    ) : null;
  }

  const accounts = workspaceServiceAccounts(service, integrations);

  if (accounts.length === 0 && !workspaceServiceOffered(service, integrations)) return null;

  return (
    <SettingsGroup title={SETTINGS_SCOPE_HEADING.WORKSPACE}>
      {accounts.length === 0 && !managesWorkspace(workspace) ? (
        <SettingsSection empty={NO_ACCOUNT_WORDS} />
      ) : (
        <SettingsSection>
          {accounts.length === 0 ? (
            <ServiceConnectRow workspace={workspace} service={service} />
          ) : (
            accounts.map((account) => (
              <ServiceAccountRow
                key={account.id}
                workspace={workspace}
                service={service}
                account={account}
              />
            ))
          )}
        </SettingsSection>
      )}
    </SettingsGroup>
  );
}

export type WorkspaceConnectionProvider = ConnectedService | typeof INTEGRATION_PROVIDER.GITHUB;

export function WorkspaceConnectionGroup({
  workspace,
  provider,
}: {
  workspace: Workspace;
  provider: WorkspaceConnectionProvider;
}): React.JSX.Element {
  if (provider !== INTEGRATION_PROVIDER.GITHUB) {
    return <ServiceGroup workspace={workspace} service={provider} />;
  }

  return (
    <SettingsGroup title={SETTINGS_SCOPE_HEADING.WORKSPACE}>
      <GitHubSections workspace={workspace} />
    </SettingsGroup>
  );
}
