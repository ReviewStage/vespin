import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import {
  SLACK_MANAGER_APP_WORDS,
  slackManagerAppStandingOf,
} from "@repo/features/slack-manager-app-view";
import { SLACK_MANAGER_APP_ROW_STATE } from "@repo/features/slack-manager-app-wire";
import {
  ActionRow,
  FailedReadRow,
  FOOTER_TONE,
  GLYPH,
  ListSection,
  PUSH_ROW_GOES,
  PushRow,
  TRY_AGAIN_WORDS,
  ValueRow,
} from "@repo/ui-native";
import { useRouter } from "expo-router";
import { useChosenWorkspace } from "../chosen-workspace.js";
import { useWorkspaces } from "../host/use-app-state.js";
import {
  RENAME_SLACK_APP,
  useSlackManagerAppRename,
  useSlackManagerApps,
} from "../integrations/use-slack-manager-app.js";
import { SETTINGS_ROUTE } from "../settings-button.js";

const WORDS = {
  RENAMING: "Renaming…",
  TOKENS: "Slack settings",
} as const;

export function ManagerSlackAppSection({
  workspaceId,
  agentId,
}: {
  readonly workspaceId: string;
  readonly agentId: string;
}) {
  const router = useRouter();
  const { choose } = useChosenWorkspace(useWorkspaces());
  const read = useSlackManagerApps(workspaceId);
  const rename = useSlackManagerAppRename(workspaceId, agentId);

  if (read.isError) {
    return (
      <ListSection
        title={SLACK_MANAGER_APP_WORDS.LABEL}
        footer={rename.note}
        footerTone={FOOTER_TONE.FAILURE}
      >
        <FailedReadRow
          label={SLACK_MANAGER_APP_WORDS.READ_FAILED}
          act={TRY_AGAIN_WORDS}
          onPress={() => void read.refetch()}
        />
      </ListSection>
    );
  }

  const standing = slackManagerAppStandingOf(read.data, agentId);
  const handle = standing?.handle;

  if (standing === undefined || handle === undefined) return null;

  const openSlackSettings = () => {
    choose(workspaceId);
    router.push(
      { pathname: SETTINGS_ROUTE.INTEGRATION, params: { provider: INTEGRATION_PROVIDER.SLACK } },
      { withAnchor: true },
    );
  };

  return (
    <ListSection
      title={SLACK_MANAGER_APP_WORDS.LABEL}
      footer={rename.note}
      footerTone={FOOTER_TONE.FAILURE}
    >
      <ValueRow
        label={
          standing.state === SLACK_MANAGER_APP_ROW_STATE.INSTALLED
            ? SLACK_MANAGER_APP_WORDS.INSTALLED_AS
            : SLACK_MANAGER_APP_WORDS.CREATED_AS
        }
        value={handle}
      />
      <ActionRow
        label={rename.running ? WORDS.RENAMING : RENAME_SLACK_APP}
        symbol={GLYPH.RENAME}
        disabled={rename.running}
        onPress={() => rename.ask(handle)}
      />
      {rename.needsTokens ? (
        <PushRow label={WORDS.TOKENS} goes={PUSH_ROW_GOES.PAGE} onPress={openSlackSettings} />
      ) : null}
    </ListSection>
  );
}
