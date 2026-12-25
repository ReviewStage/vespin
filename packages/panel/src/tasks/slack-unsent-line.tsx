import {
  type ManagerChatLiveMessage,
  SLACK_UNSENT,
  type SlackUnsent,
} from "@repo/features/manager-chat-live";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  BUTTON_SIZE,
  DIALOG_SIZE,
  Dialog,
  ErrorLine,
  Inline,
  SettingsSection,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
} from "@repo/ui";
import type { ShownError } from "@repo/ui/reported-failure";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { refusedShown } from "../failure-report.js";
import { workspaceIntegrationsQuery } from "../live-reads.js";
import { ManagerSlackSetupRow, useManagerSlackSetup } from "../settings/manager-slack-app-row.js";
import { replayMaskedError } from "../settings/marks.js";
import { useSlackMemberConnect } from "../settings/slack-member-token-row.js";
import { ConnectButton } from "../settings/workspace-integrations.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";

const WORDS = {
  MANAGER_LEAD: "Not sent to Slack. Connect ",
  MANAGER_REST: " so it can post there.",
  MEMBER: "Not sent to Slack. Connect to reply there as you.",
  OPENING: "Opening Slack",
  TITLE: (name: string) => `Connect ${name} to Slack`,
  CLOSE: "Close",
} as const;

function UnsentLine({
  running,
  error,
  onConnect,
  children,
}: {
  running: boolean;
  error?: ShownError | undefined;
  onConnect: () => void;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <>
      <Inline>
        <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          {children}
        </Text>
        <ConnectButton
          size={BUTTON_SIZE.COMPACT}
          running={running}
          busyLabel={WORDS.OPENING}
          onConnect={onConnect}
        />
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
  const [open, setOpen] = useState(false);

  if (setup.slack?.configured !== true || setup.standing === undefined || setup.installed) {
    return null;
  }

  return (
    <>
      <UnsentLine
        running={false}
        onConnect={() => {
          setup.begin();
          setOpen(true);
        }}
      >
        {WORDS.MANAGER_LEAD}
        <ReplayPrivate>{name}</ReplayPrivate>
        {WORDS.MANAGER_REST}
      </UnsentLine>
      <Dialog
        open={open}
        size={DIALOG_SIZE.WIDE}
        title={WORDS.TITLE(name)}
        titleReplayMasked
        closeLabel={WORDS.CLOSE}
        onDismiss={() => setOpen(false)}
      >
        <SettingsSection>
          <ManagerSlackSetupRow setup={setup} />
        </SettingsSection>
      </Dialog>
    </>
  );
}

function MemberUnsentLine({ workspaceId }: { workspaceId: string }): ReactNode {
  const slack = useQuery(workspaceIntegrationsQuery(workspaceId)).data?.slack;
  const { connected, opening, connect } = useSlackMemberConnect(workspaceId);

  if (slack?.configured !== true || slack.team === undefined || connected !== false) return null;

  return (
    <UnsentLine
      running={opening.running}
      error={replayMaskedError(
        refusedShown(opening.refusal, FAILURE_SURFACE.WORKSPACE_SLACK_MEMBER_TOKEN),
      )}
      onConnect={connect}
    >
      {WORDS.MEMBER}
    </UnsentLine>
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
