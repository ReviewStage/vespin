import {
  CHATGPT_DEVICE_WORDS,
  CHATGPT_SECURITY_SETTINGS_URL,
} from "@repo/features/agent-credentials-model";
import {
  chatGptDeviceLoginModel,
  DEVICE_LOGIN_STANDING,
  DEVICE_LOGIN_STARTING,
  type DeviceLoginStanding,
} from "@repo/features/chatgpt-device-login-model";
import type { ChatGptDeviceStartAnswer } from "@repo/features/provider-key-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  ActionRow,
  BAR_TITLE,
  BUZZ,
  buzz,
  CodeRow,
  FOOTER_TONE,
  GLYPH,
  glyphSymbol,
  ListSection,
  LOADING_ROW_LOOK,
  LoadingRow,
  PUSH_ROW_GOES,
  PushRow,
  Screen,
  SettingsForm,
  TRY_AGAIN_WORDS,
  useColors,
} from "@repo/ui-native";
import { setStringAsync } from "expo-clipboard";
import { Stack } from "expo-router";
import { dismissBrowser, openBrowserAsync } from "expo-web-browser";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useCloseSheet } from "../close-sheet.js";
import { useHostActs } from "../host/host-provider.js";
import { useTasksWorkspace } from "../tasks/tasks-workspace.js";

const WORDS = {
  TITLE: "Codex plan",
  CANCEL: "Cancel",
  TRY_AGAIN: TRY_AGAIN_WORDS,
  STEPS:
    "Sign in with your Codex account, select your workspace if prompted, and enter this code. It's copied when the page opens.",
} as const;

interface DeviceLogin {
  readonly standing: DeviceLoginStanding;
  readonly retry: () => void;
}

function useDeviceLogin(onConnected: () => void): DeviceLogin {
  const acts = useHostActs();
  const workspaceId = useTasksWorkspace()?.id;
  const [standing, setStanding] = useState(DEVICE_LOGIN_STARTING);
  const connected = useRef(onConnected);
  useEffect(() => {
    connected.current = onConnected;
  }, [onConnected]);

  const model = useMemo(
    () =>
      chatGptDeviceLoginModel({
        start: acts[ACT_KIND.CHATGPT_DEVICE_START],
        wait: acts[ACT_KIND.CHATGPT_DEVICE_WAIT],
        cancel: (login) => void acts[ACT_KIND.CHATGPT_DEVICE_CANCEL](login).catch(() => {}),
        shown: setStanding,
      }),
    [acts],
  );

  const start = useCallback(() => {
    if (workspaceId !== undefined)
      model.start({ add: true, workspaceId }, () => connected.current());
  }, [model, workspaceId]);

  useEffect(start, [start]);
  useEffect(() => model.stop, [model]);

  return { standing, retry: start };
}

export function ChatGptSignIn() {
  const colors = useColors();
  const close = useCloseSheet();

  const done = useCallback(() => {
    dismissBrowser();
    close();
  }, [close]);

  const { standing, retry } = useDeviceLogin(done);
  const [helpOpen, setHelpOpen] = useState(false);

  const openPage = (login: ChatGptDeviceStartAnswer) =>
    void setStringAsync(login.userCode)
      .then(() => {
        buzz(BUZZ.LIGHT);

        return openBrowserAsync(login.verificationUrl, { controlsColor: colors.ACCENT });
      })
      .catch((cause: unknown) => console.error("The verification page did not open.", cause));

  const openSecuritySettings = () => {
    buzz(BUZZ.LIGHT);
    void openBrowserAsync(CHATGPT_SECURITY_SETTINGS_URL, { controlsColor: colors.ACCENT }).catch(
      (cause: unknown) => console.error("ChatGPT security settings did not open.", cause),
    );
  };

  const body =
    standing.kind === DEVICE_LOGIN_STANDING.STARTING ? (
      <ListSection>
        <LoadingRow words={CHATGPT_DEVICE_WORDS.GETTING_CODE} look={LOADING_ROW_LOOK.SAID} />
      </ListSection>
    ) : standing.kind === DEVICE_LOGIN_STANDING.FAILED ? (
      <ListSection footer={standing.words} footerTone={FOOTER_TONE.FAILURE}>
        <ActionRow
          label={WORDS.TRY_AGAIN}
          onPress={() => {
            buzz(BUZZ.LIGHT);
            retry();
          }}
        />
      </ListSection>
    ) : (
      <>
        <ListSection title={CHATGPT_DEVICE_WORDS.CODE} footer={WORDS.STEPS}>
          <CodeRow code={standing.login.userCode} />
          <PushRow
            label={CHATGPT_DEVICE_WORDS.VERIFICATION_PAGE}
            goes={PUSH_ROW_GOES.OUT}
            onPress={() => openPage(standing.login)}
          />
        </ListSection>
        <ListSection
          footer={
            helpOpen
              ? `${CHATGPT_DEVICE_WORDS.TURN_ON_BEFORE}${CHATGPT_DEVICE_WORDS.SETTINGS_SECURITY}${CHATGPT_DEVICE_WORDS.TURN_ON_AFTER} ${CHATGPT_DEVICE_WORDS.TURN_ON_HINT}`
              : undefined
          }
        >
          <LoadingRow words={CHATGPT_DEVICE_WORDS.WAITING} look={LOADING_ROW_LOOK.SAID} />
          <ActionRow
            label={CHATGPT_DEVICE_WORDS.NOT_WORKING}
            onPress={() => {
              buzz(BUZZ.LIGHT);
              setHelpOpen((was) => !was);
            }}
          />
          {helpOpen ? (
            <PushRow
              label={CHATGPT_DEVICE_WORDS.SETTINGS_SECURITY}
              goes={PUSH_ROW_GOES.OUT}
              onPress={openSecuritySettings}
            />
          ) : null}
        </ListSection>
      </>
    );

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title: WORDS.TITLE,
          headerTintColor: colors.TEXT,
          headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.GROUPED },
        }}
      />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          icon={glyphSymbol(GLYPH.CLOSE)}
          accessibilityLabel={WORDS.CANCEL}
          onPress={close}
        >
          {WORDS.CANCEL}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <Screen>
        <SettingsForm>{body}</SettingsForm>
      </Screen>
    </>
  );
}
