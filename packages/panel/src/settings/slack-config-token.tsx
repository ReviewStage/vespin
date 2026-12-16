import { signedInAccountId } from "@repo/credentials/snapshot";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  SLACK_CONFIG_TOKEN_APPS_URL,
  type SlackConfigTokenAnswer,
} from "@repo/features/slack-config-token-wire";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  BUTTON_VARIANT,
  Button,
  CONFIRM_LOSS,
  ConfirmDialog,
  GAP,
  Inline,
  JUSTIFY,
  OutsideLink,
  ProviderMark,
  SecretField,
  SettingsRow,
  SettingsRowMark,
  SettingsSection,
  Stack,
  useConfirmDialog,
} from "@repo/ui";
import type { ShownError } from "@repo/ui/reported-failure";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { askAct } from "../act.js";
import { sameAnswer, useConfirmAct } from "../confirm-act.js";
import { confirmFailure, refusedShown } from "../failure-report.js";
import { workspaceIntegrationsQuery } from "../live-reads.js";
import { useOpenLink } from "../tasks/use-open-link.js";
import { selectAccount, selectWorkspaces, useAppStateSlice } from "../use-app-state.js";
import { replayMaskedError } from "./marks.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";

const SLACK_CONFIG_TOKEN_WORDS = {
  OWN: "Each member adds their own Slack app configuration tokens, and yours cover only you.",
  REFUSED: "Slack refused your configuration tokens, so make new ones.",
  OPEN: "api.slack.com/apps",
} as const;

const WORDS = {
  SAVED: "Saved",
  ACCESS: "Access token",
  REFRESH: "Refresh token",
  SAVE: "Save tokens",
  SAVING: "Saving",
  REMOVE: "Remove",
  REMOVING: "Removing",
  SAVE_FAILED: "The tokens could not be saved. Check that you copied both, then try again.",
  REMOVE_FAILED: "The tokens could not be removed. Try again.",
} as const;

export const SLACK_MARK = (
  <SettingsRowMark>
    <ProviderMark provider={INTEGRATION_PROVIDER.SLACK} />
  </SettingsRowMark>
);

type TokenAnswer = SlackConfigTokenAnswer | { readonly failure: string };

interface SlackConfigTokenForm {
  readonly description: React.JSX.Element;
  readonly below: () => React.JSX.Element;
  readonly error: ShownError | undefined;
}

export function slackConfigTokenQuery(workspaceId: string, accountId: string | undefined) {
  return {
    queryKey: [ACT_KIND.SLACK_CONFIG_TOKEN_READ, workspaceId, accountId] as const,
    queryFn: (): Promise<TokenAnswer> => askAct(ACT_KIND.SLACK_CONFIG_TOKEN_READ, { workspaceId }),
  };
}

function slackConfigTokenSaved(answer: TokenAnswer | undefined): boolean {
  return answer !== undefined && !("failure" in answer) && answer.saved;
}

export function slackConfigTokenMissing(answer: TokenAnswer | undefined): boolean {
  return answer !== undefined && !("failure" in answer) && !answer.saved;
}

export function useSignedInAccountId(): string | undefined {
  return signedInAccountId(useAppStateSlice(selectAccount));
}

function AppsLink(): React.JSX.Element {
  const openLink = useOpenLink();

  return (
    <OutsideLink href={SLACK_CONFIG_TOKEN_APPS_URL} open={openLink}>
      {SLACK_CONFIG_TOKEN_WORDS.OPEN}
    </OutsideLink>
  );
}

function TokenSteps({ refused }: { refused: boolean }): React.JSX.Element {
  return (
    <>
      {refused ? SLACK_CONFIG_TOKEN_WORDS.REFUSED : SLACK_CONFIG_TOKEN_WORDS.OWN} On <AppsLink />,
      under Your App Configuration Tokens, press Generate Token and pick this Slack workspace, then
      paste both tokens below.
    </>
  );
}

export function useSlackConfigTokenForm(
  workspaceId: string,
  { refused = false, onSaved }: { refused?: boolean; onSaved?: () => void } = {},
): SlackConfigTokenForm {
  const client = useQueryClient();
  const accountId = useSignedInAccountId();
  const [accessToken, setAccessToken] = useState("");
  const [refreshToken, setRefreshToken] = useState("");
  const [problem, setProblem] = useState<string>();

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

      void client.invalidateQueries({
        queryKey: slackConfigTokenQuery(workspaceId, accountId).queryKey,
      });
      setAccessToken("");
      setRefreshToken("");
      onSaved?.();
    },
  });

  const filled = accessToken.trim() !== "" && refreshToken.trim() !== "";

  const save = () => {
    if (!filled || saving.isPending) return;
    setProblem(undefined);
    saving.mutate();
  };

  const change = (write: (value: string) => void) => (value: string) => {
    write(value);
    setProblem(undefined);
  };

  return {
    description: <TokenSteps refused={refused} />,
    error: replayMaskedError(refusedShown(problem, FAILURE_SURFACE.WORKSPACE_SLACK_CONFIG_TOKEN)),
    below: () => (
      <Stack gap={GAP.FIELD}>
        <SecretField
          label={WORDS.ACCESS}
          disabled={saving.isPending}
          value={accessToken}
          onChange={change(setAccessToken)}
          onEnter={save}
        />
        <SecretField
          label={WORDS.REFRESH}
          disabled={saving.isPending}
          value={refreshToken}
          onChange={change(setRefreshToken)}
          onEnter={save}
        />
        <Inline justify={JUSTIFY.END}>
          <Button
            variant={BUTTON_VARIANT.OUTLINE}
            disabled={!filled}
            busy={saving.isPending}
            busyLabel={WORDS.SAVING}
            onClick={save}
          >
            {WORDS.SAVE}
          </Button>
        </Inline>
      </Stack>
    ),
  };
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

function WorkspaceTokenRow({ workspace }: { workspace: Workspace }): React.JSX.Element {
  const client = useQueryClient();
  const query = slackConfigTokenQuery(workspace.id, useSignedInAccountId());
  const saved = slackConfigTokenSaved(useQuery(query).data);

  const removal = useTokenRemoval(workspace.id, () => {
    void client.invalidateQueries({ queryKey: query.queryKey });
  });

  const form = useSlackConfigTokenForm(workspace.id);
  const label = <ReplayMask>{workspace.name}</ReplayMask>;

  return (
    <>
      {saved ? (
        <SettingsRow leading={SLACK_MARK} label={label} description={WORDS.SAVED}>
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
          label={label}
          description={form.description}
          error={form.error}
          below={form.below}
        />
      )}
      <ConfirmDialog
        open
        confirm={removal}
        question={{
          title: "Remove your Slack configuration tokens?",
          body: `${PRODUCT_NAME} deletes the tokens it holds for you, and can't create Slack apps for your Managers until you add them again.`,
          verb: "Remove tokens",
          running: WORDS.REMOVING,
          loss: CONFIRM_LOSS.IRREVERSIBLE,
          replayUnmasked: true,
        }}
      />
    </>
  );
}

export function SlackConfigTokensSection(): React.JSX.Element | null {
  const workspaces = useAppStateSlice(selectWorkspaces) ?? [];

  const reads = useQueries({
    queries: workspaces.map((workspace) => workspaceIntegrationsQuery(workspace.id)),
  });

  const connected = workspaces.filter((_, at) => {
    const slack = reads[at]?.data?.slack;

    return slack?.configured === true && slack.team !== undefined;
  });

  if (connected.length === 0) return null;

  return (
    <SettingsSection {...settingsSectionHead(SECTION.SLACK_CONFIG_TOKENS)}>
      {connected.map((workspace) => (
        <WorkspaceTokenRow key={workspace.id} workspace={workspace} />
      ))}
    </SettingsSection>
  );
}
