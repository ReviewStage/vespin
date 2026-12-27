import {
  CLAUDE_LOGIN_WORDS,
  CREDENTIAL_WORDS,
  claudeLoginRejection,
  claudeLoginRejectionWords,
  planPlacement,
} from "@repo/features/agent-credentials-model";
import type { ClaudeLoginFinishParams } from "@repo/features/agent-view";
import {
  PLAN_NAME,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_REJECTION,
} from "@repo/features/provider-key-wire";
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
import { useEffect, useState } from "react";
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

export function ClaudeSignIn({ replacing }: { readonly replacing: string | undefined }) {
  const acts = useHostActs();
  const colors = useColors();
  const close = useCloseSheet();
  const router = useRouter();
  const workspaceId = useTasksWorkspace()?.id;
  const [code, setCode] = useState("");

  const start = useMutation({
    mutationFn: () => acts[ACT_KIND.CLAUDE_LOGIN_START](undefined),
  });

  const finish = useMutation({
    mutationFn: (coded: ClaudeLoginFinishParams) => acts[ACT_KIND.CLAUDE_LOGIN_FINISH](coded),
  });

  const { mutate: sendStart } = start;

  useEffect(() => sendStart(), [sendStart]);

  const login = start.data === undefined || "failure" in start.data ? undefined : start.data;
  const rejection = claudeLoginRejection(finish);
  const refusal = rejection === undefined ? undefined : claudeLoginRejectionWords(rejection);

  const openPage = (url: string) =>
    void openBrowserAsync(url, { controlsColor: colors.ACCENT }).catch((cause: unknown) =>
      console.error("Claude's sign-in page did not open.", cause),
    );

  const send = () => {
    if (login === undefined || workspaceId === undefined) return;
    finish.mutate(
      {
        ...planPlacement(replacing),
        challengeToken: login.challengeToken,
        code,
        workspaceId,
      },
      {
        onSuccess: (answer) => {
          if ("failure" in answer) return;

          if (answer.rejected === undefined) close();

          if (answer.rejected === PROVIDER_KEY_REJECTION.INVALID) {
            setCode("");
            sendStart();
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
        <ListSection title={WORDS.CODE} footer={refusal} footerTone={footerToneOf(refusal)}>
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
            sendStart();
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
              onPress={() =>
                router.replace(agentKeyPasteRoute(PROVIDER, PASTE_KIND.TOKEN, replacing))
              }
            />
          </ListSection>
        </SettingsForm>
      </Screen>
    </>
  );
}
