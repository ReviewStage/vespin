import { SLACK_TOKEN_STEP } from "@repo/features/slack-app-page-view";
import {
  SLACK_CONFIG_TOKEN_REMOVE_QUESTION,
  SLACK_CONFIG_TOKEN_WORDS,
} from "@repo/features/slack-config-token-view";
import { SLACK_CONFIG_TOKEN_APPS_URL } from "@repo/features/slack-config-token-wire";
import { ACT_UNREACHED_WORDS } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { selectAccountId } from "@repo/host/app-state-reads";
import { SECTION, SETTINGS_SECTIONS } from "@repo/settings/settings-sections";
import {
  ActionRow,
  ConfirmAsk,
  ConnectionRow,
  FOOTER_TONE,
  ListSection,
  useAsyncAction,
  useColors,
  WORDS_LOOK,
  WordsField,
} from "@repo/ui-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { openBrowserAsync } from "expo-web-browser";
import { useState } from "react";
import { useHostActs } from "../host/host-provider.js";
import { useAppState } from "../host/use-app-state.js";
import { useWrite } from "../use-write.js";

const ACCESS_FIELD_ID = "slack-access-token-field";

const REFRESH_FIELD_ID = "slack-refresh-token-field";

function tokenKey(workspaceId: string) {
  return [ACT_KIND.SLACK_CONFIG_TOKEN_READ, workspaceId] as const;
}

export function useSlackConfigTokens(workspaceId: string, asked: boolean) {
  const acts = useHostActs();
  const accountId = useAppState(selectAccountId);

  return useQuery({
    queryKey: [...tokenKey(workspaceId), accountId ?? ""],
    queryFn: () => acts[ACT_KIND.SLACK_CONFIG_TOKEN_READ]({ workspaceId }),
    enabled: asked,
  });
}

export function SlackTokenSteps({
  workspaceId,
  teamName,
  refused,
  onSaved,
}: {
  readonly workspaceId: string;
  readonly teamName: string;
  readonly refused: boolean;
  readonly onSaved: () => void;
}) {
  const colors = useColors();
  const acts = useHostActs();
  const client = useQueryClient();
  const write = useWrite();
  const saving = useAsyncAction(() => ACT_UNREACHED_WORDS);
  const [refusal, setRefusal] = useState<string | undefined>(undefined);
  const [accessToken, setAccessToken] = useState("");
  const [refreshToken, setRefreshToken] = useState("");

  const type = (keep: (words: string) => void) => (words: string) => {
    keep(words);
    setRefusal(undefined);
  };

  const openSlack = () =>
    void openBrowserAsync(SLACK_CONFIG_TOKEN_APPS_URL, { controlsColor: colors.ACCENT }).catch(
      (cause: unknown) => console.error("Slack's apps page did not open.", cause),
    );

  const save = () => {
    setRefusal(undefined);
    void saving.run(async () => {
      const went = await write(
        () =>
          acts[ACT_KIND.SLACK_CONFIG_TOKEN_SAVE]({
            workspaceId,
            accessToken: accessToken.trim(),
            refreshToken: refreshToken.trim(),
          }),
        {
          refused: (answer) =>
            "failure" in answer ? SLACK_CONFIG_TOKEN_WORDS.SAVE_FAILED : undefined,
          unanswered: SLACK_CONFIG_TOKEN_WORDS.SAVE_FAILED,
          inPlace: setRefusal,
        },
      );

      if (!went) return;
      await client.invalidateQueries({ queryKey: tokenKey(workspaceId) });
      onSaved();
    });
  };

  return (
    <ListSection
      title={SETTINGS_SECTIONS[SECTION.SLACK_TOKEN_STEPS].head}
      footer={refusal ?? (refused ? SLACK_CONFIG_TOKEN_WORDS.REFUSED : undefined)}
      footerTone={FOOTER_TONE.FAILURE}
    >
      <ConnectionRow
        step={1}
        name={`${SLACK_TOKEN_STEP.GENERATE}${teamName}`}
        lines={[]}
        act={{ label: SLACK_TOKEN_STEP.OPEN_SLACK, onPress: openSlack }}
      />
      <ConnectionRow step={2} name={SLACK_TOKEN_STEP.PASTE} lines={[]} />
      <WordsField
        look={WORDS_LOOK.SECRET}
        placeholder={SLACK_CONFIG_TOKEN_WORDS.ACCESS}
        label={SLACK_CONFIG_TOKEN_WORDS.ACCESS}
        onWords={type(setAccessToken)}
        disabled={saving.running}
        testId={ACCESS_FIELD_ID}
      />
      <WordsField
        look={WORDS_LOOK.SECRET}
        placeholder={SLACK_CONFIG_TOKEN_WORDS.REFRESH}
        label={SLACK_CONFIG_TOKEN_WORDS.REFRESH}
        onWords={type(setRefreshToken)}
        disabled={saving.running}
        testId={REFRESH_FIELD_ID}
      />
      <ActionRow
        label={saving.running ? SLACK_CONFIG_TOKEN_WORDS.SAVING : SLACK_CONFIG_TOKEN_WORDS.SAVE}
        disabled={saving.running || accessToken.trim() === "" || refreshToken.trim() === ""}
        onPress={save}
      />
      <ConnectionRow step={3} name={SLACK_TOKEN_STEP.ADD} lines={[]} />
    </ListSection>
  );
}

export function SlackConfigTokenRemoveAsk({
  workspaceId,
  presented,
  onDismiss,
}: {
  readonly workspaceId: string;
  readonly presented: boolean;
  readonly onDismiss: () => void;
}) {
  const acts = useHostActs();
  const client = useQueryClient();
  const write = useWrite();

  return (
    <ConfirmAsk
      title={SLACK_CONFIG_TOKEN_REMOVE_QUESTION.title}
      message={SLACK_CONFIG_TOKEN_REMOVE_QUESTION.body}
      act={SLACK_CONFIG_TOKEN_REMOVE_QUESTION.verb}
      destructive
      presented={presented}
      onDismiss={onDismiss}
      onAct={() => {
        onDismiss();
        void write(() => acts[ACT_KIND.SLACK_CONFIG_TOKEN_REMOVE]({ workspaceId }), {
          refused: (answer) =>
            "failure" in answer ? SLACK_CONFIG_TOKEN_WORDS.REMOVE_FAILED : undefined,
          unanswered: SLACK_CONFIG_TOKEN_WORDS.REMOVE_FAILED,
        }).then(() => client.invalidateQueries({ queryKey: tokenKey(workspaceId) }));
      }}
    />
  );
}
