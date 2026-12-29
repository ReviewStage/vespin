import { signedInAccountId } from "@repo/credentials/snapshot";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  SLACK_CONFIG_TOKEN_REMOVE_QUESTION,
  type SlackConfigTokenRead,
  SLACK_CONFIG_TOKEN_WORDS as WORDS,
} from "@repo/features/slack-config-token-view";
import { SLACK_CONFIG_TOKEN_APPS_URL } from "@repo/features/slack-config-token-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  BUTTON_VARIANT,
  Button,
  ButtonLink,
  CONFIRM_LOSS,
  ConfirmDialog,
  ExternalIcon,
  GAP,
  Inline,
  JUSTIFY,
  MoreButton,
  moreLabel,
  OutsideLink,
  ProviderMark,
  SecretField,
  SettingsRow,
  SettingsRowMark,
  SettingsSection,
  Stack,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  useConfirmDialog,
  useMenu,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import type { ShownError } from "@repo/ui/reported-failure";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { askAct } from "../act.js";
import { useConfirmAct } from "../confirm-act.js";
import { ActionMenu } from "../desktop/action-menu.js";
import { confirmFailure, refusedShown } from "../failure-report.js";
import { linkPressOf, useOpenLink } from "../tasks/use-open-link.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";
import { replayMaskedError } from "./marks.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";

export const SLACK_MARK = (
  <SettingsRowMark>
    <ProviderMark provider={INTEGRATION_PROVIDER.SLACK} />
  </SettingsRowMark>
);

const TOKENS = "Slack tokens";

const STEP = {
  GENERATE: "Generate your configuration tokens for ",
  OPEN_SLACK: "Open Slack",
  PASTE: "Paste your tokens",
  ADD: "Add your Managers",
} as const;

interface SlackConfigTokenForm {
  readonly description: React.JSX.Element;
  readonly below: () => React.JSX.Element;
  readonly error: ShownError | undefined;
}

export function slackConfigTokenQuery(workspaceId: string, accountId: string | undefined) {
  return {
    queryKey: [ACT_KIND.SLACK_CONFIG_TOKEN_READ, workspaceId, accountId] as const,
    queryFn: (): Promise<SlackConfigTokenRead> =>
      askAct(ACT_KIND.SLACK_CONFIG_TOKEN_READ, { workspaceId }),
    retryOnMount: false,
  };
}

export function useSignedInAccountId(): string | undefined {
  return signedInAccountId(useAppStateSlice(selectAccount));
}

function AppsLink(): React.JSX.Element {
  const openLink = useOpenLink();

  return (
    <OutsideLink href={SLACK_CONFIG_TOKEN_APPS_URL} open={openLink}>
      {WORDS.OPEN}
    </OutsideLink>
  );
}

function TokenSteps({
  refused,
  teamName,
}: {
  refused: boolean;
  teamName: string;
}): React.JSX.Element {
  return (
    <>
      {refused ? `${WORDS.REFUSED} ` : null}
      {WORDS.STEPS.LEAD}
      <ReplayPrivate>{teamName}</ReplayPrivate>
      {WORDS.STEPS.AT}
      <AppsLink />.
    </>
  );
}

export function useSlackConfigTokenForm(
  workspaceId: string,
  teamName: string,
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
    description: <TokenSteps refused={refused} teamName={teamName} />,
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
  });

  return useConfirmDialog(removalAct, confirmFailure(FAILURE_SURFACE.WORKSPACE_SLACK_CONFIG_TOKEN));
}

function StepMark({ step }: { step: number }): React.JSX.Element {
  return (
    <SettingsRowMark>
      <span className="flex size-full items-center justify-center rounded-full border border-border text-caption text-muted-foreground">
        {step}
      </span>
    </SettingsRowMark>
  );
}

export function SlackTokenSteps({
  workspaceId,
  teamName,
}: {
  workspaceId: string;
  teamName: string;
}): React.JSX.Element {
  const form = useSlackConfigTokenForm(workspaceId, teamName);
  const openLink = useOpenLink();

  return (
    <SettingsSection {...settingsSectionHead(SECTION.SLACK_TOKEN_STEPS)}>
      <SettingsRow
        leading={<StepMark step={1} />}
        label={
          <>
            {STEP.GENERATE}
            <ReplayPrivate>{teamName}</ReplayPrivate>
          </>
        }
      >
        {() => (
          <ButtonLink
            variant={BUTTON_VARIANT.OUTLINE}
            icon={<ExternalIcon />}
            href={SLACK_CONFIG_TOKEN_APPS_URL}
            onClick={linkPressOf(openLink, SLACK_CONFIG_TOKEN_APPS_URL)}
          >
            {STEP.OPEN_SLACK}
          </ButtonLink>
        )}
      </SettingsRow>
      <SettingsRow
        leading={<StepMark step={2} />}
        label={STEP.PASTE}
        error={form.error}
        below={form.below}
      />
      <SettingsRow
        leading={<StepMark step={3} />}
        label={
          <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.INHERIT} tone={TEXT_TONE.MUTED}>
            {STEP.ADD}
          </Text>
        }
      />
    </SettingsSection>
  );
}

export function SlackTokensMenu({ workspaceId }: { workspaceId: string }): React.JSX.Element {
  const client = useQueryClient();
  const { queryKey } = slackConfigTokenQuery(workspaceId, useSignedInAccountId());
  const menu = useMenu(true);
  const door = useRef<HTMLButtonElement | null>(null);

  const removal = useTokenRemoval(workspaceId, () => {
    void client.invalidateQueries({ queryKey });
  });

  return (
    <>
      <MoreButton ref={door} thing={TOKENS} {...menu.trigger()} />
      {menu.drawn === undefined ? null : (
        <ActionMenu
          label={moreLabel(TOKENS)}
          menu={menu.drawn}
          groups={[
            [
              {
                label: `${WORDS.REMOVE} your ${TOKENS}`,
                icon: <GLYPH.DELETE />,
                danger: true,
                onSelect: removal.ask,
              },
            ],
          ]}
          onClose={menu.close}
        />
      )}
      <ConfirmDialog
        open
        confirm={removal}
        question={{
          ...SLACK_CONFIG_TOKEN_REMOVE_QUESTION,
          running: WORDS.REMOVING,
          loss: CONFIRM_LOSS.IRREVERSIBLE,
        }}
      />
    </>
  );
}
