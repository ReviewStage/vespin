import type { SlackManagerAppCreateAnswerView } from "@repo/features/agent-view";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  SLACK_MANAGER_APP_FAILURE,
  SLACK_MANAGER_APP_ROW_STATE,
  type SlackManagerAppFailure,
  type SlackManagerAppListAnswer,
  type SlackManagerAppRow,
  type SlackManagerAppRowState,
} from "@repo/features/slack-manager-app-wire";
import { ACT_KIND } from "@repo/host/acts";
import { BUTTON_VARIANT, Button, SettingsRow, SettingsSection } from "@repo/ui";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { askAct } from "../act.js";
import { refusedShown } from "../failure-report.js";
import { ReadFailed, replayMaskedError } from "./marks.js";
import { SECTION as SECTION_HEAD, settingsSectionHead } from "./settings-sections.js";

const UNTITLED_MANAGER = "Manager";

const STATE_WORDS: Record<SlackManagerAppRowState, string> = {
  [SLACK_MANAGER_APP_ROW_STATE.NONE]: "No app yet",
  [SLACK_MANAGER_APP_ROW_STATE.CREATED]: "Created, not installed",
  [SLACK_MANAGER_APP_ROW_STATE.INSTALLED]: "Installed",
};

const FAILURE_WORDS: Record<SlackManagerAppFailure, string> = {
  [SLACK_MANAGER_APP_FAILURE.TOKEN_MISSING]: "Add your config token above, then create the app.",
  [SLACK_MANAGER_APP_FAILURE.TOKEN_REFUSED]:
    "Slack refused your config token. Paste new tokens above, then try again.",
  [SLACK_MANAGER_APP_FAILURE.SLACK_REFUSED]: "Slack refused to create the app. Try again.",
  [SLACK_MANAGER_APP_FAILURE.SLACK_UNANSWERED]: "Slack didn't answer. Try again.",
};

const WORDS = {
  CREATE: "Create in Slack",
  CREATING: "Creating",
  INSTALL: "Install",
  OPENING: "Opening Slack",
  CREATE_FAILED: "The app could not be created. Try again.",
  INSTALL_FAILED: "Slack could not be opened to install the app. Try again.",
  NONE: "No Managers in this workspace yet.",
  READ_FAILED: "Your Managers' Slack apps couldn't be read.",
} as const;

type ListAnswer = SlackManagerAppListAnswer | { readonly failure: string };

function listQueryKey(workspaceId: string) {
  return [ACT_KIND.SLACK_MANAGER_APP_LIST, workspaceId] as const;
}

function managersOf(answer: ListAnswer | undefined): readonly SlackManagerAppRow[] | undefined {
  if (answer === undefined || "failure" in answer) return undefined;

  return answer.managers;
}

function createFailureWords(
  answer: SlackManagerAppCreateAnswerView | undefined,
): string | undefined {
  if (answer === undefined || !("app" in answer)) return WORDS.CREATE_FAILED;

  if (answer.app !== null) return undefined;

  const words = answer.failure === undefined ? WORDS.CREATE_FAILED : FAILURE_WORDS[answer.failure];

  return answer.detail === undefined ? words : `${words} Slack said: ${answer.detail}`;
}

function ManagerAppRow({
  workspaceId,
  manager,
  onChanged,
}: {
  workspaceId: string;
  manager: SlackManagerAppRow;
  onChanged: () => void;
}): React.JSX.Element {
  const [problem, setProblem] = useState<string>();
  const asked = { workspaceId, agentId: manager.agentId };

  const creating = useMutation({
    mutationKey: [ACT_KIND.SLACK_MANAGER_APP_CREATE, workspaceId, manager.agentId],
    mutationFn: () => askAct(ACT_KIND.SLACK_MANAGER_APP_CREATE, asked).catch(() => undefined),
    onSuccess: (answer) => {
      setProblem(createFailureWords(answer));
      onChanged();
    },
  });

  const installing = useMutation({
    mutationKey: [ACT_KIND.SLACK_MANAGER_APP_INSTALL_URL, workspaceId, manager.agentId],
    mutationFn: () => askAct(ACT_KIND.SLACK_MANAGER_APP_INSTALL_URL, asked),
    onError: () => setProblem(WORDS.INSTALL_FAILED),
  });

  const begin = (act: { mutate: () => void }) => () => {
    setProblem(undefined);
    act.mutate();
  };

  return (
    <SettingsRow
      label={<ReplayMask>{manager.title?.trim() || UNTITLED_MANAGER}</ReplayMask>}
      description={STATE_WORDS[manager.state]}
      error={replayMaskedError(refusedShown(problem, FAILURE_SURFACE.WORKSPACE_SLACK_MANAGER_APP))}
    >
      {() => {
        if (manager.state === SLACK_MANAGER_APP_ROW_STATE.NONE) {
          return (
            <Button
              variant={BUTTON_VARIANT.OUTLINE}
              busy={creating.isPending}
              busyLabel={WORDS.CREATING}
              onClick={begin(creating)}
            >
              {WORDS.CREATE}
            </Button>
          );
        }

        if (manager.state === SLACK_MANAGER_APP_ROW_STATE.CREATED) {
          return (
            <Button
              variant={BUTTON_VARIANT.OUTLINE}
              busy={installing.isPending}
              busyLabel={WORDS.OPENING}
              onClick={begin(installing)}
            >
              {WORDS.INSTALL}
            </Button>
          );
        }

        return null;
      }}
    </SettingsRow>
  );
}

export function SlackManagerAppsSection({
  workspaceId,
}: {
  workspaceId: string;
}): React.JSX.Element {
  const client = useQueryClient();
  const key = listQueryKey(workspaceId);

  const read = useQuery({
    queryKey: key,
    queryFn: (): Promise<ListAnswer> => askAct(ACT_KIND.SLACK_MANAGER_APP_LIST, { workspaceId }),
    refetchOnWindowFocus: "always",
  });

  const managers = managersOf(read.data);
  const settle = () => void client.invalidateQueries({ queryKey: key });

  return (
    <SettingsSection {...settingsSectionHead(SECTION_HEAD.MANAGERS_IN_SLACK)}>
      {read.isError || (read.data !== undefined && managers === undefined) ? (
        <ReadFailed
          line={WORDS.READ_FAILED}
          surface={FAILURE_SURFACE.WORKSPACE_SLACK_MANAGER_APP}
          about={{ workspaceId }}
          error={read.error}
          onRetry={() => void read.refetch()}
        />
      ) : null}
      {managers?.length === 0 ? <SettingsRow label={WORDS.NONE}>{() => null}</SettingsRow> : null}
      {(managers ?? []).map((manager) => (
        <ManagerAppRow
          key={manager.agentId}
          workspaceId={workspaceId}
          manager={manager}
          onChanged={settle}
        />
      ))}
    </SettingsSection>
  );
}
