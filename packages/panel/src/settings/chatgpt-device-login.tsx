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
import {
  type ChatGptDeviceStartAnswer,
  CREDENTIAL_SAVE_KIND,
  KEY_REJECTION_STAGE,
  PROVIDER_KEY_PROVIDER,
} from "@repo/features/provider-key-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { VERB } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import {
  ANNOUNCE,
  BUTTON_VARIANT,
  Button,
  ErrorLine,
  GAP,
  Inline,
  JUSTIFY,
  OutsideLink,
  Snippet,
  SnippetAddon,
  SnippetCopyButton,
  SnippetInput,
  Stack,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TextPopover,
  WaitingLine,
} from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { useMutation } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { copyThroughShell } from "../copy-feedback.js";
import { refusalCause, refusedShown } from "../failure-report.js";
import { useOpenLink } from "../tasks/use-open-link.js";
import { useKeysWorkspace } from "./keys-workspace.js";

const WORDS = CHATGPT_DEVICE_WORDS;

type UseDeviceLoginResult = { standing: DeviceLoginStanding; retry: () => void };

function useDeviceLogin(add: boolean, onConnected: () => void): UseDeviceLoginResult {
  const { mutateAsync: sendChatgptDeviceStart } = useMutation(
    actMutation(ACT_KIND.CHATGPT_DEVICE_START),
  );

  const { mutateAsync: sendChatgptDeviceWait } = useMutation(
    actMutation(ACT_KIND.CHATGPT_DEVICE_WAIT),
  );

  const { mutate: sendChatgptDeviceCancel } = useMutation(
    actMutation(ACT_KIND.CHATGPT_DEVICE_CANCEL),
  );

  const workspaceId = useKeysWorkspace();
  const [standing, setStanding] = useState(DEVICE_LOGIN_STARTING);
  const connected = useRef(onConnected);
  connected.current = onConnected;

  const model = useMemo(
    () =>
      chatGptDeviceLoginModel({
        start: sendChatgptDeviceStart,
        wait: sendChatgptDeviceWait,
        cancel: (login) => sendChatgptDeviceCancel(login),
        shown: setStanding,
      }),
    [sendChatgptDeviceStart, sendChatgptDeviceWait, sendChatgptDeviceCancel],
  );

  const start = useCallback(
    () => model.start(add ? { add, workspaceId } : { workspaceId }, () => connected.current()),
    [model, add, workspaceId],
  );

  useEffect(start, [start]);
  useEffect(() => model.stop, [model]);

  return { standing, retry: start };
}

function DeviceCode({ login }: { login: ChatGptDeviceStartAnswer }): React.JSX.Element {
  const openLink = useOpenLink();

  return (
    <Stack gap={GAP.CONTROL}>
      <ReplayPrivate>
        <Snippet code={login.userCode}>
          <SnippetInput label={WORDS.CODE} />
          <SnippetAddon>
            <SnippetCopyButton what="code" copy={copyThroughShell} />
          </SnippetAddon>
        </Snippet>
      </ReplayPrivate>
      <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
        {WORDS.ENTER_CODE_ON}
        <OutsideLink href={login.verificationUrl} open={openLink}>
          {WORDS.SIGN_IN_PAGE}
        </OutsideLink>
      </Text>
      <Inline justify={JUSTIFY.BETWEEN}>
        <WaitingLine quiet>{WORDS.WAITING}</WaitingLine>
        <TextPopover label={WORDS.NOT_WORKING}>
          <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
            {WORDS.CHOOSE_WORKSPACE}
          </Text>
          <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
            {WORDS.TURN_ON_BEFORE}
            <OutsideLink href={CHATGPT_SECURITY_SETTINGS_URL} open={openLink}>
              {WORDS.SETTINGS_SECURITY}
            </OutsideLink>
            {WORDS.TURN_ON_AFTER}
          </Text>
          <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
            {WORDS.TURN_ON_HINT}
          </Text>
        </TextPopover>
      </Inline>
    </Stack>
  );
}

export function ChatGptDeviceLogin({
  add = false,
  onConnected,
}: {
  add?: boolean;
  onConnected: () => void;
}): React.JSX.Element {
  const { standing, retry } = useDeviceLogin(add, onConnected);

  return standing.kind === DEVICE_LOGIN_STANDING.STARTING ? (
    <WaitingLine quiet>{WORDS.GETTING_CODE}</WaitingLine>
  ) : standing.kind === DEVICE_LOGIN_STANDING.WAITING ? (
    <DeviceCode login={standing.login} />
  ) : (
    <Stack gap={GAP.CONTROL}>
      <ErrorLine
        level={ANNOUNCE.ALERT}
        error={refusedShown(
          standing.words,
          FAILURE_SURFACE.AGENT_KEY_SAVE,
          {
            provider: PROVIDER_KEY_PROVIDER.OPENAI,
            credentialKind: CREDENTIAL_SAVE_KIND.CHATGPT_DEVICE,
            rejectionStage: KEY_REJECTION_STAGE.SERVER,
            rejectionReason: standing.reason,
          },
          refusalCause(standing.reason),
        )}
      />
      <Inline>
        <Button variant={BUTTON_VARIANT.OUTLINE} onClick={retry}>
          {VERB.TRY_AGAIN}
        </Button>
      </Inline>
    </Stack>
  );
}
