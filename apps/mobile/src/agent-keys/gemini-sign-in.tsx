import { GEMINI_PLAN_LOGIN_WORDS, planPlacement } from "@repo/features/agent-credentials-model";
import {
  GEMINI_LOGIN_STANDING,
  GEMINI_LOGIN_STARTING,
  geminiPlanLoginModel,
} from "@repo/features/gemini-plan-login-model";
import { PLAN_NAME, PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  ActionRow,
  BUZZ,
  buzz,
  FOOTER_TONE,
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
import { openBrowserAsync } from "expo-web-browser";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useCloseSheet } from "../close-sheet.js";
import { useHostActs } from "../host/host-provider.js";
import { SheetBar } from "../sheet-bar.js";
import { useTasksWorkspace } from "../tasks/tasks-workspace.js";

const WORDS = {
  ...GEMINI_PLAN_LOGIN_WORDS,
  TITLE: PLAN_NAME[PROVIDER_KEY_PROVIDER.GOOGLE],
  CONNECT: "Connect",
  STEPS: "Sign in, copy the code Google shows you, and paste it here.",
} as const;

const CODE_FIELD_ID = "gemini-code-field";

function useGeminiLogin(replacing: string | undefined, onConnected: () => void) {
  const acts = useHostActs();
  const workspaceId = useTasksWorkspace()?.id;
  const [standing, setStanding] = useState(GEMINI_LOGIN_STARTING);
  const connected = useRef(onConnected);
  useEffect(() => {
    connected.current = onConnected;
  }, [onConnected]);

  const model = useMemo(
    () =>
      geminiPlanLoginModel({
        start: acts[ACT_KIND.GEMINI_PLAN_START],
        wait: acts[ACT_KIND.GEMINI_PLAN_WAIT],
        sendCode: acts[ACT_KIND.GEMINI_PLAN_CODE],
        cancel: (login) => void acts[ACT_KIND.GEMINI_PLAN_CANCEL](login).catch(() => {}),
        shown: setStanding,
      }),
    [acts],
  );

  const start = useCallback(() => {
    if (workspaceId !== undefined)
      model.start({ ...planPlacement(replacing), workspaceId }, () => connected.current());
  }, [model, replacing, workspaceId]);

  useEffect(start, [start]);
  useEffect(() => model.stop, [model]);

  return { standing, change: model.change, send: model.send, retry: start };
}

export function GeminiSignIn({ replacing }: { readonly replacing: string | undefined }) {
  const colors = useColors();
  const close = useCloseSheet();
  const { standing, change, send, retry } = useGeminiLogin(replacing, close);

  const openPage = (url: string) =>
    void openBrowserAsync(url, { controlsColor: colors.ACCENT }).catch((cause: unknown) =>
      console.error("Google's sign-in page did not open.", cause),
    );

  const awaiting = standing.kind === GEMINI_LOGIN_STANDING.AWAITING_CODE ? standing : undefined;
  const refusal = awaiting?.refused === true ? WORDS.CODE_FAILED : undefined;

  const body =
    awaiting !== undefined ? (
      <>
        <ListSection footer={WORDS.STEPS}>
          <PushRow
            label={WORDS.SIGN_IN}
            goes={PUSH_ROW_GOES.OUT}
            onPress={() => openPage(awaiting.loginUrl)}
          />
        </ListSection>
        <ListSection title={WORDS.CODE} footer={refusal} footerTone={footerToneOf(refusal)}>
          <WordsField
            look={WORDS_LOOK.SECRET}
            placeholder={WORDS.CODE}
            words={awaiting.pasted}
            onWords={change}
            disabled={awaiting.sending}
            testId={CODE_FIELD_ID}
          />
        </ListSection>
      </>
    ) : standing.kind === GEMINI_LOGIN_STANDING.FAILED ? (
      <ListSection footer={standing.words} footerTone={FOOTER_TONE.FAILURE}>
        <ActionRow
          label={TRY_AGAIN_WORDS}
          onPress={() => {
            buzz(BUZZ.LIGHT);
            retry();
          }}
        />
      </ListSection>
    ) : (
      <ListSection>
        <LoadingRow
          words={
            standing.kind === GEMINI_LOGIN_STANDING.SIGNING_IN ? WORDS.SIGNING_IN : WORDS.STARTING
          }
          look={LOADING_ROW_LOOK.SAID}
        />
      </ListSection>
    );

  return (
    <>
      <SheetBar
        title={WORDS.TITLE}
        act={{
          words: WORDS.CONNECT,
          disabled: awaiting === undefined || awaiting.sending || awaiting.pasted.trim() === "",
          onPress: send,
        }}
        onCancel={close}
      />
      <Screen>
        <SettingsForm>{body}</SettingsForm>
      </Screen>
    </>
  );
}
