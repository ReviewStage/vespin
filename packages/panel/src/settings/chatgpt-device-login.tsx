import { CHATGPT_DEVICE_WORDS } from "@repo/features/agent-credentials-model";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import {
  CHATGPT_DEVICE_FAILURE_MESSAGE,
  CHATGPT_DEVICE_LOGIN,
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
  COPY_FIELD_WIDTH,
  CopyField,
  ErrorLine,
  GAP,
  Inline,
  OutsideLink,
  OutsideSteps,
  STEP_STATE,
  Stack,
  Step,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  WaitingLine,
} from "@repo/ui";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { useMutation } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { copyThroughShell } from "../copy-feedback.js";
import { refusalCause, refusedShown } from "../failure-report.js";
import { useOpenLink } from "../tasks/use-open-link.js";
import { useKeysWorkspace } from "./keys-workspace.js";

const WORDS = CHATGPT_DEVICE_WORDS;

const STANDING = {
  STARTING: "starting",
  WAITING: "waiting",
  FAILED: "failed",
} as const;

const DEVICE_LOGIN_FAILURE_REASON = {
  START_FAILED: "start_failed",
  WAIT_FAILED: "wait_failed",
} as const;

type Standing =
  | { readonly kind: typeof STANDING.STARTING }
  | { readonly kind: typeof STANDING.WAITING; readonly login: ChatGptDeviceStartAnswer }
  | { readonly kind: typeof STANDING.FAILED; readonly words: string; readonly reason: string };

const STARTING: Standing = { kind: STANDING.STARTING };

const UNANSWERED = { failure: AGENT_CALL_FAILURE.UNANSWERED } as const;

type UseDeviceLoginResult = { standing: Standing; retry: () => void };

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
  const [standing, setStanding] = useState<Standing>(STARTING);
  const starts = useRef(0);
  const connected = useRef(onConnected);
  connected.current = onConnected;

  const start = useCallback(() => {
    starts.current += 1;
    const mine = starts.current;
    setStanding(STARTING);
    void sendChatgptDeviceStart(add ? { add, workspaceId } : { workspaceId })
      .catch(() => UNANSWERED)
      .then((answer) => {
        if (mine !== starts.current) {
          if (!("failure" in answer)) {
            sendChatgptDeviceCancel({ loginId: answer.loginId });
          }

          return;
        }

        setStanding(
          "failure" in answer
            ? {
                kind: STANDING.FAILED,
                words: WORDS.START_FAILED,
                reason: DEVICE_LOGIN_FAILURE_REASON.START_FAILED,
              }
            : { kind: STANDING.WAITING, login: answer },
        );
      });
  }, [add, workspaceId, sendChatgptDeviceStart, sendChatgptDeviceCancel]);

  useEffect(() => {
    start();

    return () => {
      starts.current += 1;
    };
  }, [start]);

  const login = standing.kind === STANDING.WAITING ? standing.login : undefined;
  useEffect(() => {
    if (login === undefined) return;
    const { loginId, intervalSeconds } = login;
    let waiting = true;
    void sendChatgptDeviceWait({ loginId, intervalSeconds })
      .catch(() => UNANSWERED)
      .then((answer) => {
        if (!waiting) return;
        waiting = false;

        if ("failure" in answer) {
          setStanding({
            kind: STANDING.FAILED,
            words: WORDS.WAIT_FAILED,
            reason: DEVICE_LOGIN_FAILURE_REASON.WAIT_FAILED,
          });

          return;
        }

        const { outcome } = answer;

        if (outcome === CHATGPT_DEVICE_LOGIN.CONNECTED) {
          connected.current();

          return;
        }

        if (outcome === CHATGPT_DEVICE_LOGIN.PENDING) return;
        setStanding({
          kind: STANDING.FAILED,
          words: answer.message ?? CHATGPT_DEVICE_FAILURE_MESSAGE[outcome],
          reason: outcome,
        });
      });

    return () => {
      if (!waiting) return;
      waiting = false;
      sendChatgptDeviceCancel({ loginId });
    };
  }, [login, sendChatgptDeviceWait, sendChatgptDeviceCancel]);

  return { standing, retry: start };
}

function CodeSteps({ login }: { login: ChatGptDeviceStartAnswer }): React.JSX.Element {
  const openLink = useOpenLink();
  const url = login.verificationUrl;

  return (
    <OutsideSteps waiting={WORDS.WAITING}>
      <Step number={1} title={WORDS.TURN_ON} state={STEP_STATE.CURRENT}>
        <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          {WORDS.TURN_ON_HINT}
        </Text>
      </Step>
      <Step number={2} title={WORDS.ENTER_CODE} state={STEP_STATE.CURRENT}>
        <ReplayMask>
          <CopyField
            label={WORDS.CODE}
            value={login.userCode}
            what="code"
            copy={copyThroughShell}
            width={COPY_FIELD_WIDTH.HUG}
          />
        </ReplayMask>
        <OutsideLink href={url} open={openLink}>
          {WORDS.VERIFICATION_PAGE}
        </OutsideLink>
      </Step>
    </OutsideSteps>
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

  return standing.kind === STANDING.STARTING ? (
    <WaitingLine>{WORDS.GETTING_CODE}</WaitingLine>
  ) : standing.kind === STANDING.WAITING ? (
    <CodeSteps login={standing.login} />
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
        <Button variant={BUTTON_VARIANT.PRIMARY} onClick={retry}>
          {VERB.TRY_AGAIN}
        </Button>
      </Inline>
    </Stack>
  );
}
