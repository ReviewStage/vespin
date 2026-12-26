import { CREDENTIAL_WORDS, PLAN_LOGIN_WORDS } from "@repo/features/agent-credentials-model";
import {
  PLAN_LOGIN_STANDING,
  PLAN_LOGIN_STARTING,
  type PlanLoginStanding,
  planLoginModel,
} from "@repo/features/plan-login-model";
import { PLAN_NAME, PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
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
import { useRouter } from "expo-router";
import { openBrowserAsync } from "expo-web-browser";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useCloseSheet } from "../close-sheet.js";
import { useHostActs } from "../host/host-provider.js";
import { SheetBar } from "../sheet-bar.js";
import { useTasksWorkspace } from "../tasks/tasks-workspace.js";
import { agentKeyPasteRoute, PASTE_KIND } from "./agent-keys.js";

const PROVIDER = PROVIDER_KEY_PROVIDER.ANTHROPIC;

const WORDS = {
  ...PLAN_LOGIN_WORDS[PROVIDER],
  TITLE: PLAN_NAME[PROVIDER],
  CONNECT: "Connect",
  STEPS: "Sign in, copy the code Claude shows you, and paste it here.",
} as const;

const CODE_FIELD_ID = "claude-code-field";

interface ClaudeLogin {
  readonly standing: PlanLoginStanding;
  readonly send: (code: string) => void;
  readonly retry: () => void;
}

function useClaudeLogin(onConnected: () => void): ClaudeLogin {
  const acts = useHostActs();
  const workspaceId = useTasksWorkspace()?.id;
  const [standing, setStanding] = useState(PLAN_LOGIN_STARTING);
  const connected = useRef(onConnected);
  useEffect(() => {
    connected.current = onConnected;
  }, [onConnected]);

  const model = useMemo(
    () =>
      planLoginModel({
        provider: PROVIDER,
        start: acts[ACT_KIND.PLAN_LOGIN_START],
        wait: acts[ACT_KIND.PLAN_LOGIN_WAIT],
        code: acts[ACT_KIND.PLAN_LOGIN_CODE],
        cancel: (login) => void acts[ACT_KIND.PLAN_LOGIN_CANCEL](login).catch(() => {}),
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

  return { standing, send: model.send, retry: start };
}

export function ClaudeSignIn() {
  const colors = useColors();
  const close = useCloseSheet();
  const router = useRouter();
  const { standing, send, retry } = useClaudeLogin(close);
  const [code, setCode] = useState("");
  const awaiting = standing.kind === PLAN_LOGIN_STANDING.AWAITING_CODE ? standing : undefined;

  const openPage = (url: string) =>
    void openBrowserAsync(url, { controlsColor: colors.ACCENT }).catch((cause: unknown) =>
      console.error("Claude's sign-in page did not open.", cause),
    );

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
        <ListSection
          title={WORDS.CODE}
          footer={awaiting.codeFailed ? WORDS.CODE_FAILED : undefined}
          footerTone={footerToneOf(awaiting.codeFailed ? WORDS.CODE_FAILED : undefined)}
        >
          <WordsField
            look={WORDS_LOOK.SECRET}
            placeholder={WORDS.CODE}
            onWords={setCode}
            disabled={awaiting.sending}
            testId={CODE_FIELD_ID}
          />
        </ListSection>
      </>
    ) : standing.kind === PLAN_LOGIN_STANDING.FAILED ? (
      <ListSection footer={standing.words} footerTone={footerToneOf(standing.words)}>
        <ActionRow
          label={TRY_AGAIN_WORDS}
          onPress={() => {
            buzz(BUZZ.LIGHT);
            setCode("");
            retry();
          }}
        />
      </ListSection>
    ) : (
      <ListSection>
        <LoadingRow
          words={
            standing.kind === PLAN_LOGIN_STANDING.SIGNING_IN ? WORDS.SIGNING_IN : WORDS.STARTING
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
          disabled: awaiting === undefined || awaiting.sending || code.trim() === "",
          onPress: () => send(code),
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
