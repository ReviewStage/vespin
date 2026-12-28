import { INTEGRATIONS_PAGE_WORDS } from "@repo/features/integration-settings-words";
import {
  INTEGRATION_NAME,
  INTEGRATION_PROVIDER,
  INTEGRATION_STATUS,
} from "@repo/features/integration-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { readFailed } from "@repo/features/read-failed";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  SLACK_CONFIG_TOKEN_WORDS,
  slackConfigTokenMissing,
  slackConfigTokenSaved,
} from "@repo/features/slack-config-token-view";
import {
  SLACK_MANAGER_APP_ROW_STATE,
  type SlackManagerAppRow,
} from "@repo/features/slack-manager-app-wire";
import { MANAGER_WORDS } from "@repo/features/task-standing-words";
import { loadingWords, readFailedWords } from "@repo/features/words";
import type { WorkspaceSlack } from "@repo/features/workspace-integrations-live";
import { managesWorkspace } from "@repo/features/workspace-role";
import {
  WORKSPACE_SERVICE_OPENING,
  WORKSPACE_SERVICE_WORDS,
  workspaceServiceDisconnectQuestion,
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
  CONFIRM_LOSS,
  ConfirmDialog,
  ErrorLine,
  SETTINGS_ROW_MARK_WIDTH,
  SETTINGS_SKELETON_CONTROL,
  SettingsGroup,
  SettingsPageAction,
  SettingsRowMark,
  SettingsRowsSkeleton,
  SettingsSection,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { actMutation } from "../act-mutations.js";
import { ANSWER_ACCEPTED, refusedWith, useConfirmAtOnce } from "../confirm-act.js";
import { refusedShown } from "../failure-report.js";
import { useIntegrationStatuses } from "../integration-statuses.js";
import { useLiveRead, workspaceIntegrationsQuery } from "../live-reads.js";
import { MANAGER_FACE_SIZE, ManagerFace } from "../manager-face/manager-face.js";
import { useAgentsPending } from "../task-list-collections.js";
import { useAgentFace } from "../tasks/use-known-names.js";
import { connectWords, IntegrationProviderPage, NO_ACCOUNT } from "./integration-provider-page.js";
import {
  ManagerSlackSetupRow,
  SLACK_ASK_TO_CONNECT,
  slackManagerAppsQuery,
  useManagerSlackSetup,
} from "./manager-slack-app-row.js";
import { ReadFailed, replayMaskedError } from "./marks.js";
import { MenuRow } from "./menu-row.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import {
  SlackTokenSteps,
  SlackTokensMenu,
  slackConfigTokenQuery,
  useSignedInAccountId,
} from "./slack-config-token.js";
import {
  type SlackMemberConnect,
  SlackMemberTokenRow,
  slackRepliesApart,
  useSlackMemberConnect,
} from "./slack-member-token-row.js";
import { ConnectButton, useSlackConnect } from "./workspace-integrations.js";

const SLACK = INTEGRATION_PROVIDER.SLACK;

const MANAGERS_HEADING = "Managers";

const BOT_NAME = `${PRODUCT_NAME} Slack bot`;

const BOT_USE = `Mention or DM @${PRODUCT_NAME} in Slack to start an agent.`;

const BOT_FIRST = `Connect the ${BOT_NAME} first`;

const NO_MANAGERS = "No Managers";

const MANAGERS_SKELETON = [
  { described: false, mark: SETTINGS_ROW_MARK_WIDTH, controls: [SETTINGS_SKELETON_CONTROL.BUTTON] },
];

const NONE: readonly SlackManagerAppRow[] = [];

type SlackTeam = NonNullable<WorkspaceSlack["team"]>;

function RepliesAccount({
  member,
  apart,
}: {
  member: SlackMemberConnect;
  apart: React.JSX.Element | undefined;
}): React.JSX.Element {
  const { connected, opening, connect } = member;

  return (
    <>
      {connected === false ? (
        <SettingsPageAction>
          <Button
            variant={BUTTON_VARIANT.PRIMARY}
            busy={opening.running}
            busyLabel={WORKSPACE_SERVICE_OPENING[SLACK]}
            onClick={connect}
          >
            {connectWords(SLACK)}
          </Button>
        </SettingsPageAction>
      ) : null}
      <SettingsSection
        {...settingsSectionHead(SECTION.INTEGRATION_ACCOUNTS, { group: "Accounts" })}
        empty={apart === undefined ? NO_ACCOUNT : undefined}
      >
        {apart}
      </SettingsSection>
      <ErrorLine
        level={ANNOUNCE.ALERT}
        error={replayMaskedError(
          refusedShown(opening.refusal, FAILURE_SURFACE.WORKSPACE_SLACK_MEMBER_TOKEN),
        )}
      />
    </>
  );
}

function YourAccounts({
  workspaceId,
  team,
}: {
  workspaceId: string;
  team: SlackTeam;
}): React.JSX.Element {
  const member = useSlackMemberConnect(workspaceId);
  const agentsConnected = useIntegrationStatuses().statusOf(SLACK) === INTEGRATION_STATUS.CONNECTED;

  const apart = slackRepliesApart(member, agentsConnected) ? (
    <SlackMemberTokenRow workspaceId={workspaceId} teamName={team.name} member={member} />
  ) : undefined;

  return (
    <IntegrationProviderPage
      provider={SLACK}
      apart={apart}
      unoffered={<RepliesAccount member={member} apart={apart} />}
    />
  );
}

function BotRow({
  workspace,
  team,
}: {
  workspace: Workspace;
  team: SlackTeam | undefined;
}): React.JSX.Element {
  const manages = managesWorkspace(workspace);
  const installing = useSlackConnect(workspace.id);

  const { mutateAsync: sendDisconnect } = useMutation(
    actMutation(ACT_KIND.WORKSPACE_SLACK_BOT_DISCONNECT),
  );

  const disconnect = useConfirmAtOnce(
    { send: () => sendDisconnect({ workspaceId: workspace.id }), failed: refusedWith },
    {
      surface: FAILURE_SURFACE.WORKSPACE_SLACK_BOT_DISCONNECT,
      answered: () => ANSWER_ACCEPTED,
    },
  );

  const actions =
    manages && team !== undefined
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
        thing={BOT_NAME}
        actions={actions}
        row={{
          label: BOT_NAME,
          adornment:
            team === undefined ? undefined : (
              <AccountWords words={team.name}>
                <ReplayPrivate>{team.name}</ReplayPrivate>
              </AccountWords>
            ),
          description: team === undefined && !manages ? SLACK_ASK_TO_CONNECT : BOT_USE,
          error: refusedShown(installing.refusal, FAILURE_SURFACE.WORKSPACE_SLACK_BOT),
          control:
            team === undefined && manages ? (
              <ConnectButton
                running={installing.running}
                busyLabel={WORKSPACE_SERVICE_OPENING[SLACK]}
                onConnect={installing.connect}
              />
            ) : undefined,
        }}
      />
      <ConfirmDialog
        open
        confirm={disconnect}
        question={{
          ...workspaceServiceDisconnectQuestion(SLACK, workspace.name),
          titleReplayMasked: true,
          running: WORKSPACE_SERVICE_WORDS.DISCONNECTING,
          loss: CONFIRM_LOSS.AFFECTS_OTHERS,
        }}
      />
    </>
  );
}

function ManagerRow({
  workspaceId,
  manager,
}: {
  workspaceId: string;
  manager: SlackManagerAppRow;
}): React.JSX.Element {
  const setup = useManagerSlackSetup(workspaceId, manager.agentId);
  const face = useAgentFace(manager.agentId);

  const mark = (
    <SettingsRowMark>
      {face === undefined ? (
        <GLYPH.MANAGER />
      ) : (
        <ManagerFace face={face} size={MANAGER_FACE_SIZE.ROW} />
      )}
    </SettingsRowMark>
  );

  return (
    <ManagerSlackSetupRow setup={setup} manager={{ name: manager.title ?? MANAGER_WORDS, mark }} />
  );
}

function ManagersGroup({
  workspaceId,
  team,
}: {
  workspaceId: string;
  team: SlackTeam | undefined;
}): React.JSX.Element | null {
  const read = useQuery(slackManagerAppsQuery(workspaceId));
  const managers = read.data !== undefined && "managers" in read.data ? read.data.managers : NONE;
  const agentIds = useMemo(() => managers.map(({ agentId }) => agentId), [managers]);
  useAgentsPending(agentIds);

  const tokens = useQuery({
    ...slackConfigTokenQuery(workspaceId, useSignedInAccountId()),
    enabled: team !== undefined,
  });

  if (readFailed(read)) {
    return (
      <SettingsGroup title={MANAGERS_HEADING}>
        <SettingsSection>
          <ReadFailed
            line={readFailedWords("your Managers")}
            surface={FAILURE_SURFACE.WORKSPACE_SLACK_MANAGER_APP}
            error={read.error}
            onRetry={() => void read.refetch()}
          />
        </SettingsSection>
      </SettingsGroup>
    );
  }

  if (read.data === undefined || (team !== undefined && tokens.isPending)) {
    return (
      <SettingsGroup title={MANAGERS_HEADING}>
        <SettingsSection>
          <SettingsRowsSkeleton label={loadingWords("your Managers")} rows={MANAGERS_SKELETON} />
        </SettingsSection>
      </SettingsGroup>
    );
  }

  const saved = slackConfigTokenSaved(tokens.data);
  const missing = slackConfigTokenMissing(tokens.data);
  const unread = readFailed(tokens) && !saved && !missing;

  const inSlack = managers.filter(({ state }) => state === SLACK_MANAGER_APP_ROW_STATE.INSTALLED);

  const notInSlack = managers.filter(
    ({ state }) => state !== SLACK_MANAGER_APP_ROW_STATE.INSTALLED,
  );

  const unmade = notInSlack.filter(({ state }) => state === SLACK_MANAGER_APP_ROW_STATE.NONE);
  const listed = missing ? notInSlack.filter((manager) => !unmade.includes(manager)) : notInSlack;

  const rowsOf = (rows: readonly SlackManagerAppRow[]) =>
    rows.map((manager) => (
      <ManagerRow key={manager.agentId} workspaceId={workspaceId} manager={manager} />
    ));

  if (managers.length === 0 && !saved && !unread) return null;

  return (
    <SettingsGroup title={MANAGERS_HEADING}>
      {inSlack.length === 0 ? null : (
        <SettingsSection {...settingsSectionHead(SECTION.SLACK_MANAGERS_IN)}>
          {rowsOf(inSlack)}
        </SettingsSection>
      )}
      {team === undefined ? (
        notInSlack.length === 0 ? null : (
          <SettingsSection {...settingsSectionHead(SECTION.SLACK_MANAGERS_OUT)} empty={BOT_FIRST} />
        )
      ) : (
        <>
          {unread ? (
            <SettingsSection {...settingsSectionHead(SECTION.SLACK_TOKEN_STEPS)}>
              <ReadFailed
                line={SLACK_CONFIG_TOKEN_WORDS.READ_FAILED}
                surface={FAILURE_SURFACE.WORKSPACE_SLACK_CONFIG_TOKEN}
                error={tokens.error}
                onRetry={() => void tokens.refetch()}
              />
            </SettingsSection>
          ) : null}
          {missing && unmade.length > 0 ? (
            <SlackTokenSteps workspaceId={workspaceId} teamName={team.name} />
          ) : null}
          {listed.length === 0 && !saved ? null : (
            <SettingsSection
              {...settingsSectionHead(SECTION.SLACK_MANAGERS_OUT)}
              action={saved ? <SlackTokensMenu workspaceId={workspaceId} /> : undefined}
              empty={listed.length === 0 ? NO_MANAGERS : undefined}
            >
              {rowsOf(listed)}
            </SettingsSection>
          )}
        </>
      )}
    </SettingsGroup>
  );
}

export function SlackAppPage({ workspace }: { workspace: Workspace }): React.JSX.Element {
  const { held, retry } = useLiveRead(workspaceIntegrationsQuery(workspace.id));
  const slack = heldValue(held)?.slack;
  const team = slack?.configured === true ? slack.team : undefined;

  return (
    <>
      {held.standing === HELD_STANDING.NEVER_FAILED ? (
        <SettingsGroup title={SETTINGS_SCOPE_HEADING.WORKSPACE}>
          <SettingsSection>
            <ReadFailed
              line={WORKSPACE_READ_FAILED.SLACK_BOT}
              surface={FAILURE_SURFACE.WORKSPACE_SLACK_BOT_READ}
              error={held}
              onRetry={retry}
            />
          </SettingsSection>
        </SettingsGroup>
      ) : slack === undefined ? null : (
        <SettingsGroup title={SETTINGS_SCOPE_HEADING.WORKSPACE}>
          <SettingsSection
            empty={
              slack.configured
                ? undefined
                : INTEGRATIONS_PAGE_WORDS.NOT_OFFERED(INTEGRATION_NAME[SLACK])
            }
          >
            {slack.configured ? <BotRow workspace={workspace} team={team} /> : null}
          </SettingsSection>
        </SettingsGroup>
      )}
      <SettingsGroup title={SETTINGS_SCOPE_HEADING.YOU}>
        {team === undefined ? (
          <IntegrationProviderPage provider={SLACK} />
        ) : (
          <YourAccounts workspaceId={workspace.id} team={team} />
        )}
      </SettingsGroup>
      {slack?.configured === true ? <ManagersGroup workspaceId={workspace.id} team={team} /> : null}
    </>
  );
}
