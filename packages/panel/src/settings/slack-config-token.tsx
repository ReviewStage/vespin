import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  SLACK_CONFIG_TOKEN_APPS_URL,
  type SlackConfigTokenAnswer,
} from "@repo/features/slack-config-token-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  BUTTON_VARIANT,
  Button,
  CONFIRM_LOSS,
  ConfirmDialog,
  GAP,
  OutsideLink,
  ProviderMark,
  SecretField,
  SettingsRow,
  SettingsRowMark,
  SettingsSection,
  Stack,
  useConfirmDialog,
} from "@repo/ui";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { askAct } from "../act.js";
import { sameAnswer, useConfirmAct } from "../confirm-act.js";
import { confirmFailure, refusedShown } from "../failure-report.js";
import { useOpenLink } from "../tasks/use-open-link.js";
import { replayMaskedError } from "./marks.js";

const WORDS = {
  LABEL: "Slack config token",
  SAVED: "Saved",
  ACCESS: "Access token",
  REFRESH: "Refresh token",
  SAVE: "Save",
  SAVING: "Saving",
  REMOVE: "Remove",
  REMOVING: "Removing",
  OPEN: "api.slack.com/apps",
  SAVE_FAILED: "The tokens could not be saved. Check that you copied both, then try again.",
  REMOVE_FAILED: "The tokens could not be removed. Try again.",
} as const;

const SLACK_MARK = (
  <SettingsRowMark>
    <ProviderMark provider={INTEGRATION_PROVIDER.SLACK} />
  </SettingsRowMark>
);

type TokenAnswer = SlackConfigTokenAnswer | { readonly failure: string };

function tokenQueryKey(workspaceId: string) {
  return [ACT_KIND.SLACK_CONFIG_TOKEN_READ, workspaceId] as const;
}

function savedOf(answer: TokenAnswer | undefined): boolean {
  return answer !== undefined && !("failure" in answer) && answer.saved;
}

function AppsLink(): React.JSX.Element {
  const openLink = useOpenLink();

  return (
    <OutsideLink href={SLACK_CONFIG_TOKEN_APPS_URL} open={openLink}>
      {WORDS.OPEN}
    </OutsideLink>
  );
}

function useTokenRemoval(workspaceId: string, onRemoved: () => void) {
  const removing = useMutation({
    mutationKey: [ACT_KIND.SLACK_CONFIG_TOKEN_REMOVE, workspaceId],
    mutationFn: (): Promise<ActionResult> =>
      askAct(ACT_KIND.SLACK_CONFIG_TOKEN_REMOVE, { workspaceId })
        .catch(() => undefined)
        .then((answer): ActionResult => {
          if (answer === undefined || "failure" in answer) {
            return { status: ACTION_RESULT_STATUS.REJECTED, reason: WORDS.REMOVE_FAILED };
          }

          onRemoved();

          return { status: ACTION_RESULT_STATUS.ACCEPTED };
        }),
  });

  const removalAct = useConfirmAct(removing, {
    send: () => removing.mutateAsync(),
    answered: sameAnswer,
  });

  return useConfirmDialog(
    { subject: true, surfaceOpen: true },
    removalAct,
    confirmFailure(FAILURE_SURFACE.WORKSPACE_SLACK_CONFIG_TOKEN),
  );
}

export function SlackConfigTokenSection({
  workspaceId,
}: {
  workspaceId: string;
}): React.JSX.Element {
  const client = useQueryClient();
  const key = tokenQueryKey(workspaceId);

  const read = useQuery({
    queryKey: key,
    queryFn: (): Promise<TokenAnswer> => askAct(ACT_KIND.SLACK_CONFIG_TOKEN_READ, { workspaceId }),
  });

  const [accessToken, setAccessToken] = useState("");
  const [refreshToken, setRefreshToken] = useState("");
  const [problem, setProblem] = useState<string>();
  const saved = savedOf(read.data);
  const settle = () => void client.invalidateQueries({ queryKey: key });
  const removal = useTokenRemoval(workspaceId, settle);

  const saving = useMutation({
    mutationKey: [ACT_KIND.SLACK_CONFIG_TOKEN_SAVE, workspaceId],
    mutationFn: () =>
      askAct(ACT_KIND.SLACK_CONFIG_TOKEN_SAVE, {
        workspaceId,
        accessToken: accessToken.trim(),
        refreshToken: refreshToken.trim(),
      }).catch(() => undefined),
    onSuccess: (answer) => {
      if (answer === undefined || "failure" in answer) {
        setProblem(WORDS.SAVE_FAILED);

        return;
      }

      settle();
      setAccessToken("");
      setRefreshToken("");
    },
  });

  const filled = accessToken.trim() !== "" && refreshToken.trim() !== "";

  const writing = saving.isPending || removal.busy;

  const save = () => {
    if (!filled || writing) return;
    setProblem(undefined);
    saving.mutate();
  };

  const change = (write: (value: string) => void) => (value: string) => {
    write(value);
    setProblem(undefined);
  };

  const error = replayMaskedError(
    refusedShown(problem, FAILURE_SURFACE.WORKSPACE_SLACK_CONFIG_TOKEN),
  );

  return (
    <SettingsSection>
      {saved ? (
        <SettingsRow
          leading={SLACK_MARK}
          label={WORDS.LABEL}
          description={WORDS.SAVED}
          error={error}
        >
          {() => (
            <Button
              variant={BUTTON_VARIANT.DANGER_OUTLINE}
              busy={removal.busy}
              busyLabel={WORDS.REMOVING}
              onClick={removal.ask}
            >
              {WORDS.REMOVE}
            </Button>
          )}
        </SettingsRow>
      ) : (
        <SettingsRow
          leading={SLACK_MARK}
          label={WORDS.LABEL}
          description={<AppsLink />}
          error={error}
          below={() => (
            <Stack gap={GAP.FIELD}>
              <SecretField
                label={WORDS.ACCESS}
                disabled={writing}
                value={accessToken}
                onChange={change(setAccessToken)}
                onEnter={save}
              />
              <SecretField
                label={WORDS.REFRESH}
                disabled={writing}
                value={refreshToken}
                onChange={change(setRefreshToken)}
                onEnter={save}
              />
            </Stack>
          )}
        >
          {() => (
            <Button
              variant={BUTTON_VARIANT.OUTLINE}
              disabled={!filled || removal.busy}
              busy={saving.isPending}
              busyLabel={WORDS.SAVING}
              onClick={save}
            >
              {WORDS.SAVE}
            </Button>
          )}
        </SettingsRow>
      )}
      <ConfirmDialog
        open
        confirm={removal}
        question={{
          title: "Remove your Slack config token?",
          body: `${PRODUCT_NAME} deletes the tokens it holds, and can't create Slack apps for your Managers until you add them again.`,
          verb: "Remove tokens",
          running: WORDS.REMOVING,
          loss: CONFIRM_LOSS.IRREVERSIBLE,
          replayUnmasked: true,
        }}
      />
    </SettingsSection>
  );
}
