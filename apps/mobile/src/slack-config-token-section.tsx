import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { readFailed } from "@repo/features/read-failed";
import {
  SLACK_CONFIG_TOKEN_REMOVE_QUESTION,
  SLACK_CONFIG_TOKEN_WORDS,
  slackConfigTokenMissing,
  slackConfigTokenSaved,
  slackConfigTokenSteps,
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
  footerToneOf,
  INTEGRATION_MARK_ASSET,
  ListSection,
  PUSH_ROW_GOES,
  PushRow,
  TRY_AGAIN_WORDS,
  useAsyncAction,
  useColors,
  WORDS_LOOK,
  WordsField,
} from "@repo/ui-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { openBrowserAsync } from "expo-web-browser";
import { useState } from "react";
import { appStateQuery } from "./host/app-state-query.js";
import { useHostActs } from "./host/host-provider.js";
import { useWrite } from "./use-write.js";

const ACCESS_FIELD_ID = "slack-access-token-field";

const REFRESH_FIELD_ID = "slack-refresh-token-field";

function tokenKey(workspaceId: string) {
  return [ACT_KIND.SLACK_CONFIG_TOKEN_READ, workspaceId] as const;
}

export function SlackConfigTokenSection({
  workspaceId,
  teamName,
  onRemove,
}: {
  readonly workspaceId: string;
  readonly teamName: string;
  readonly onRemove: () => void;
}) {
  const colors = useColors();
  const acts = useHostActs();
  const write = useWrite();
  const { data: accountId } = useQuery({ ...appStateQuery, select: selectAccountId });
  const saving = useAsyncAction(() => ACT_UNREACHED_WORDS);
  const [refusal, setRefusal] = useState<string | undefined>(undefined);
  const [accessToken, setAccessToken] = useState("");
  const [refreshToken, setRefreshToken] = useState("");

  const read = useQuery({
    queryKey: [...tokenKey(workspaceId), accountId ?? ""],
    queryFn: () => acts[ACT_KIND.SLACK_CONFIG_TOKEN_READ]({ workspaceId }),
  });

  const missing = slackConfigTokenMissing(read.data);
  const saved = slackConfigTokenSaved(read.data);
  const failed = !missing && !saved && readFailed(read);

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
      setAccessToken("");
      setRefreshToken("");
      await read.refetch();
    });
  };

  return (
    <ListSection
      title={SETTINGS_SECTIONS[SECTION.SLACK_CONFIG_TOKENS].head}
      footer={refusal ?? SLACK_CONFIG_TOKEN_WORDS.NEEDED}
      footerTone={footerToneOf(refusal)}
    >
      <ConnectionRow
        name={SLACK_CONFIG_TOKEN_WORDS.LABEL}
        mark={INTEGRATION_MARK_ASSET[INTEGRATION_PROVIDER.SLACK]}
        lines={
          missing
            ? [{ text: slackConfigTokenSteps(teamName) }]
            : failed
              ? [{ text: SLACK_CONFIG_TOKEN_WORDS.READ_FAILED, problem: true }]
              : []
        }
        act={failed ? { label: TRY_AGAIN_WORDS, onPress: () => void read.refetch() } : undefined}
      />
      {saved ? (
        <ActionRow label={SLACK_CONFIG_TOKEN_WORDS.REMOVE} destructive onPress={onRemove} />
      ) : null}
      {missing ? (
        <>
          <PushRow
            label={SLACK_CONFIG_TOKEN_WORDS.OPEN}
            goes={PUSH_ROW_GOES.OUT}
            onPress={openSlack}
          />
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
        </>
      ) : null}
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
