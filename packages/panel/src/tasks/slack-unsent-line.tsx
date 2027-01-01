import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import {
  type ManagerChatLiveMessage,
  SLACK_UNSENT,
  type SlackUnsent,
} from "@repo/features/manager-chat-live";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { SLACK_APP_PAGE_WORDS } from "@repo/features/slack-app-page-view";
import { heldValue } from "@repo/host/held-read";
import { useRead, workspaceIntegrationsQuery } from "@repo/host/react";
import {
  BUTTON_SIZE,
  DIALOG_SIZE,
  Dialog,
  ErrorLine,
  Inline,
  PROVIDER_MARK_SIZE,
  ProviderMark,
  SettingsSection,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
} from "@repo/ui";
import type { ShownError } from "@repo/ui/reported-failure";
import { type ReactNode, useState } from "react";
import { refusedShown } from "../failure-report.js";
import { ManagerSlackSetupRow, useManagerSlackSetup } from "../settings/manager-slack-app-row.js";
import { replayMaskedError } from "../settings/marks.js";
import { useSlackMemberConnect } from "../settings/slack-member-token-row.js";
import { ConnectButton } from "../settings/workspace-integrations.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";

const WORDS = {
  UNSENT: "Not sent to Slack",
  OPENING: "Opening Slack",
  TITLE: (name: string) => `Connect ${name} to Slack`,
  CLOSE: "Close",
} as const;

function UnsentLine({
  running,
  error,
  onConnect,
}: {
  running: boolean;
  error?: ShownError | undefined;
  onConnect: (() => void) | undefined;
}): React.JSX.Element {
  return (
    <>
      <Inline>
        <ProviderMark provider={INTEGRATION_PROVIDER.SLACK} size={PROVIDER_MARK_SIZE.CAPTION} />
        <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          {onConnect === undefined
            ? `${WORDS.UNSENT}. ${SLACK_APP_PAGE_WORDS.ASK_TO_CONNECT}`
            : WORDS.UNSENT}
        </Text>
        {onConnect === undefined ? null : (
          <ConnectButton
            size={BUTTON_SIZE.COMPACT}
            running={running}
            busyLabel={WORDS.OPENING}
            onConnect={onConnect}
          />
        )}
      </Inline>
      <ErrorLine error={error} />
    </>
  );
}

function ManagerUnsentLine({
  workspaceId,
  agentId,
  name,
}: {
  workspaceId: string;
  agentId: string;
  name: string;
}): ReactNode {
  const setup = useManagerSlackSetup(workspaceId, agentId);
  const [asked, setAsked] = useState(false);
  const [typing, setTyping] = useState(false);
  const { slack, workspaceMissing, connectingWorkspace, installing } = setup;

  if (slack?.configured !== true || setup.standing === undefined || setup.installed) return null;

  const needsTyping =
    !workspaceMissing &&
    (setup.tokensMissing || setup.tokenRefusal !== undefined || setup.nameRefused);

  if (asked && needsTyping && !typing) setTyping(true);

  const slackOpened = installing.data !== undefined && installing.data.failure === undefined;
  const dialogOpen = typing && !slackOpened;

  const error = workspaceMissing
    ? refusedShown(connectingWorkspace.refusal, FAILURE_SURFACE.WORKSPACE_SLACK_BOT)
    : refusedShown(
        dialogOpen ? undefined : setup.problem,
        FAILURE_SURFACE.WORKSPACE_SLACK_MANAGER_APP,
        {
          agentId,
        },
      );

  const dismiss = () => {
    setAsked(false);
    setTyping(false);
  };

  const connect = () => {
    installing.reset();
    setTyping(false);
    setAsked(true);
    setup.connect();
  };

  const tokensSaved = () => {
    dismiss();
    setup.tokensSaved();
    setup.install(undefined);
  };

  return (
    <>
      <UnsentLine
        running={connectingWorkspace.running || installing.isPending}
        error={replayMaskedError(error)}
        onConnect={workspaceMissing && !setup.manages ? undefined : connect}
      />
      <Dialog
        open={dialogOpen}
        size={DIALOG_SIZE.WIDE}
        title={WORDS.TITLE(name)}
        titleReplayMasked
        closeLabel={WORDS.CLOSE}
        onDismiss={dismiss}
      >
        <SettingsSection>
          <ManagerSlackSetupRow setup={{ ...setup, tokensSaved }} />
        </SettingsSection>
      </Dialog>
    </>
  );
}

function MemberUnsentLine({ workspaceId }: { workspaceId: string }): ReactNode {
  const slack = heldValue(useRead(workspaceIntegrationsQuery(workspaceId)))?.slack;
  const { connected, opening, connect } = useSlackMemberConnect(workspaceId);

  if (slack?.configured !== true || slack.team === undefined || connected !== false) return null;

  return (
    <UnsentLine
      running={opening.running}
      error={replayMaskedError(
        refusedShown(opening.refusal, FAILURE_SURFACE.WORKSPACE_SLACK_MEMBER_TOKEN),
      )}
      onConnect={connect}
    />
  );
}

interface UnsentManager {
  readonly agentId: string;
  readonly name: string;
}

function UnsentLineOf({
  slackUnsent,
  manager,
}: {
  slackUnsent: SlackUnsent;
  manager: UnsentManager;
}): ReactNode {
  const { agentId, name } = manager;
  const workspaceId = useTaskListRow(useTaskListCollections().agents, agentId)?.workspaceId;

  if (workspaceId === undefined) return null;

  return slackUnsent === SLACK_UNSENT.MANAGER ? (
    <ManagerUnsentLine workspaceId={workspaceId} agentId={agentId} name={name} />
  ) : (
    <MemberUnsentLine workspaceId={workspaceId} />
  );
}

export function SlackUnsentLine({
  message,
  manager,
  readerId,
}: {
  message: ManagerChatLiveMessage;
  manager: UnsentManager;
  readerId: string | undefined;
}): ReactNode {
  const { slackUnsent, authorUserId } = message;

  if (slackUnsent === undefined) return null;

  if (slackUnsent === SLACK_UNSENT.MEMBER && authorUserId !== readerId) return null;

  return <UnsentLineOf slackUnsent={slackUnsent} manager={manager} />;
}
