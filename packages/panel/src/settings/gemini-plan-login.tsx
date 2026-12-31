import { GEMINI_PLAN_LOGIN_WORDS } from "@repo/features/agent-credentials-model";
import {
  GEMINI_LOGIN_FAILURE_REASON,
  GEMINI_LOGIN_STANDING,
  GEMINI_LOGIN_STARTING,
  geminiPlanLoginModel,
} from "@repo/features/gemini-plan-login-model";
import {
  CREDENTIAL_SAVE_KIND,
  type GeminiPlanLoginStartRequest,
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
  ConnectForm,
  ErrorLine,
  GAP,
  Inline,
  OutsideLink,
  Stack,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  WaitingLine,
} from "@repo/ui";
import { useMutation } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { refusalCause, refusedShown } from "../failure-report.js";
import { useOpenLink } from "../tasks/use-open-link.js";
import { useKeysWorkspace } from "./keys-workspace.js";

const WORDS = GEMINI_PLAN_LOGIN_WORDS;

function useGeminiPlanLogin(landing: GeminiPlanLoginStartRequest, onConnected: () => void) {
  const { mutateAsync: sendStart } = useMutation(actMutation(ACT_KIND.GEMINI_PLAN_START));
  const { mutateAsync: sendWait } = useMutation(actMutation(ACT_KIND.GEMINI_PLAN_WAIT));
  const { mutateAsync: sendCode } = useMutation(actMutation(ACT_KIND.GEMINI_PLAN_CODE));
  const { mutate: sendCancel } = useMutation(actMutation(ACT_KIND.GEMINI_PLAN_CANCEL));
  const [standing, setStanding] = useState(GEMINI_LOGIN_STARTING);
  const connected = useRef(onConnected);
  connected.current = onConnected;
  const landingAsked = useRef(landing);
  const workspaceId = useKeysWorkspace();

  const model = useMemo(
    () =>
      geminiPlanLoginModel({
        start: sendStart,
        wait: sendWait,
        sendCode,
        cancel: (login) => sendCancel(login),
        shown: setStanding,
      }),
    [sendStart, sendWait, sendCode, sendCancel],
  );

  const start = useCallback(
    () => model.start({ ...landingAsked.current, workspaceId }, () => connected.current()),
    [model, workspaceId],
  );

  useEffect(start, [start]);
  useEffect(() => model.stop, [model]);

  return { standing, change: model.change, send: model.send, retry: start };
}

export function GeminiPlanLogin({
  landing,
  onDone,
}: {
  landing: GeminiPlanLoginStartRequest;
  onDone: () => void;
}): React.JSX.Element {
  const { standing, change, send, retry } = useGeminiPlanLogin(landing, onDone);
  const openLink = useOpenLink();
  const field = useRef<HTMLInputElement | null>(null);
  const awaitingCode = standing.kind === GEMINI_LOGIN_STANDING.AWAITING_CODE;

  useEffect(() => {
    if (awaitingCode) field.current?.focus();
  }, [awaitingCode]);

  if (standing.kind === GEMINI_LOGIN_STANDING.FAILED) {
    return (
      <Stack gap={GAP.CONTROL}>
        <ErrorLine
          level={ANNOUNCE.ALERT}
          error={refusedShown(
            standing.words,
            FAILURE_SURFACE.AGENT_KEY_SAVE,
            {
              provider: PROVIDER_KEY_PROVIDER.GOOGLE,
              credentialKind: CREDENTIAL_SAVE_KIND.GEMINI_PLAN,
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

  if (standing.kind === GEMINI_LOGIN_STANDING.SIGNING_IN) {
    return <WaitingLine quiet>{WORDS.SIGNING_IN}</WaitingLine>;
  }

  if (standing.kind === GEMINI_LOGIN_STANDING.STARTING) {
    return <WaitingLine quiet>{WORDS.STARTING}</WaitingLine>;
  }

  return (
    <ConnectForm
      fieldRef={field}
      label={WORDS.CODE}
      busy={standing.sending}
      busyWords={WORDS.SENDING}
      error={
        standing.refused
          ? refusedShown(
              WORDS.CODE_FAILED,
              FAILURE_SURFACE.AGENT_KEY_SAVE,
              {
                provider: PROVIDER_KEY_PROVIDER.GOOGLE,
                credentialKind: CREDENTIAL_SAVE_KIND.GEMINI_PLAN,
                rejectionStage: KEY_REJECTION_STAGE.SERVER,
                rejectionReason: GEMINI_LOGIN_FAILURE_REASON.CODE_FAILED,
              },
              refusalCause(GEMINI_LOGIN_FAILURE_REASON.CODE_FAILED),
            )
          : undefined
      }
      value={standing.pasted}
      onChange={change}
      onSave={send}
      onEscape={onDone}
    >
      <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
        <OutsideLink href={standing.loginUrl} open={openLink}>
          {WORDS.SIGN_IN}
        </OutsideLink>
      </Text>
    </ConnectForm>
  );
}
