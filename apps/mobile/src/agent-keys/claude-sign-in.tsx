import {
  CLAUDE_LOGIN_WORDS,
  CREDENTIAL_WORDS,
  claudeLoginRefusal,
} from "@repo/features/agent-credentials-model";
import type { ClaudeLoginFinishParams, ClaudeLoginStartParams } from "@repo/features/agent-view";
import { CLAUDE_LOGIN, PLAN_NAME, PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  ActionRow,
  BUZZ,
  buzz,
  footerToneOf,
  ListSection,
  LOADING_ROW_LOOK,
  LoadingRow,
  PUSH_ROW_GOES,
  PushRow,
  Screen,
  SettingsForm,
  TRY_AGAIN_WORDS,
  useColors,
  WORDS_LOOK,
  WordsField,
} from "@repo/ui-native";
import { useMutation } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { openBrowserAsync } from "expo-web-browser";
import { useCallback, useEffect, useState } from "react";
import { useCloseSheet } from "../close-sheet.js";
import { useHostActs } from "../host/host-provider.js";
import { SheetBar } from "../sheet-bar.js";
import { useTasksWorkspace } from "../tasks/tasks-workspace.js";
import { agentKeyPasteRoute, PASTE_KIND } from "./agent-keys.js";

const PROVIDER = PROVIDER_KEY_PROVIDER.ANTHROPIC;

const WORDS = {
  ...CLAUDE_LOGIN_WORDS,
  TITLE: PLAN_NAME[PROVIDER],
  CONNECT: "Connect",
  STEPS: "Sign in, copy the code Claude shows you, and paste it here.",
} as const;

const CODE_FIELD_ID = "claude-code-field";

export function ClaudeSignIn() {
  const acts = useHostActs();
  const colors = useColors();
  const close = useCloseSheet();
  const router = useRouter();
  const workspaceId = useTasksWorkspace()?.id;
  const [code, setCode] = useState("");

  const start = useMutation({
    mutationFn: (asked: ClaudeLoginStartParams) => acts[ACT_KIND.CLAUDE_LOGIN_START](asked),
  });

  const finish = useMutation({
    mutationFn: (coded: ClaudeLoginFinishParams) => acts[ACT_KIND.CLAUDE_LOGIN_FINISH](coded),
  });

  const { mutate: sendStart } = start;

  const begin = useCallback(() => {
    if (workspaceId !== undefined) sendStart({ add: true, workspaceId });
  }, [sendStart, workspaceId]);

  useEffect(begin, [begin]);

  const login = start.data === undefined || "failure" in start.data ? undefined : start.data;
  const refusal = claudeLoginRefusal(finish);

  const openPage = (url: string) =>
    void openBrowserAsync(url, { controlsColor: colors.ACCENT }).catch((cause: unknown) =>
      console.error("Claude's sign-in page did not open.", cause),
    );

  const send = () => {
    if (login === undefined || workspaceId === undefined) return;
    finish.mutate(
      { challengeToken: login.challengeToken, code, workspaceId },
      {
        onSuccess: (answer) => {
          if ("failure" in answer) return;

          if (answer.outcome === CLAUDE_LOGIN.CONNECTED) close();

          if (answer.outcome === CLAUDE_LOGIN.EXPIRED) {
            setCode("");
            begin();
          }
        },
      },
    );
  };

  const body =
    login !== undefined ? (
      <>
        <ListSection footer={WORDS.STEPS}>
          <PushRow
            label={WORDS.SIGN_IN}
            goes={PUSH_ROW_GOES.OUT}
            onPress={() => openPage(login.authorizeUrl)}
          />
        </ListSection>
        <ListSection
          title={WORDS.CODE}
          footer={refusal?.words}
          footerTone={footerToneOf(refusal?.words)}
        >
          <WordsField
            look={WORDS_LOOK.SECRET}
            placeholder={WORDS.CODE}
            words={code}
            onWords={(words) => {
              setCode(words);
              finish.reset();
            }}
            disabled={finish.isPending}
            testId={CODE_FIELD_ID}
          />
        </ListSection>
      </>
    ) : start.isPending || start.isIdle ? (
      <ListSection>
        <LoadingRow words={WORDS.STARTING} look={LOADING_ROW_LOOK.SAID} />
      </ListSection>
    ) : (
      <ListSection footer={WORDS.START_FAILED} footerTone={footerToneOf(WORDS.START_FAILED)}>
        <ActionRow
          label={TRY_AGAIN_WORDS}
          onPress={() => {
            buzz(BUZZ.LIGHT);
            begin();
          }}
        />
      </ListSection>
    );

  return (
    <>
      <SheetBar
        title={WORDS.TITLE}
        act={{
          words: WORDS.CONNECT,
          disabled: login === undefined || finish.isPending || code.trim() === "",
          onPress: send,
        }}
        onCancel={close}
      />
      <Screen>
        <SettingsForm>
          {body}
          <ListSection>
            <PushRow
              label={CREDENTIAL_WORDS.OR_PASTE_SETUP_TOKEN}
              goes={PUSH_ROW_GOES.PAGE}
              onPress={() => router.replace(agentKeyPasteRoute(PROVIDER, PASTE_KIND.TOKEN))}
            />
          </ListSection>
        </SettingsForm>
      </Screen>
    </>
  );
}
