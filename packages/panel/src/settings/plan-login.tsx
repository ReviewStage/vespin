import { PLAN_LOGIN_WORDS } from "@repo/features/agent-credentials-model";
import {
  PLAN_LOGIN_FAILURE_REASON,
  PLAN_LOGIN_STANDING,
  PLAN_LOGIN_STARTING,
  type PlanLoginStanding,
  planLoginModel,
} from "@repo/features/plan-login-model";
import {
  CREDENTIAL_SAVE_KIND,
  KEY_REJECTION_STAGE,
  type PlanLoginProvider,
  type PlanLoginStartRequest,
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

const PLAN_LOGIN = {
  [PROVIDER_KEY_PROVIDER.ANTHROPIC]: {
    credentialKind: CREDENTIAL_SAVE_KIND.SETUP_TOKEN,
    start: ACT_KIND.CLAUDE_PLAN_START,
    wait: ACT_KIND.CLAUDE_PLAN_WAIT,
    code: ACT_KIND.CLAUDE_PLAN_CODE,
    cancel: ACT_KIND.CLAUDE_PLAN_CANCEL,
  },
  [PROVIDER_KEY_PROVIDER.GOOGLE]: {
    credentialKind: CREDENTIAL_SAVE_KIND.GEMINI_PLAN,
    start: ACT_KIND.GEMINI_PLAN_START,
    wait: ACT_KIND.GEMINI_PLAN_WAIT,
    code: ACT_KIND.GEMINI_PLAN_CODE,
    cancel: ACT_KIND.GEMINI_PLAN_CANCEL,
  },
} as const;

interface UsePlanLoginResult {
  readonly standing: PlanLoginStanding;
  readonly send: (code: string) => void;
  readonly retry: () => void;
}

function usePlanLogin(
  provider: PlanLoginProvider,
  landing: PlanLoginStartRequest,
  onConnected: () => void,
): UsePlanLoginResult {
  const acts = PLAN_LOGIN[provider];
  const { mutateAsync: sendStart } = useMutation(actMutation(acts.start));
  const { mutateAsync: sendWait } = useMutation(actMutation(acts.wait));
  const { mutateAsync: sendCode } = useMutation(actMutation(acts.code));
  const { mutate: sendCancel } = useMutation(actMutation(acts.cancel));
  const workspaceId = useKeysWorkspace();
  const [standing, setStanding] = useState(PLAN_LOGIN_STARTING);
  const connected = useRef(onConnected);
  connected.current = onConnected;
  const landingAsked = useRef(landing);

  const model = useMemo(
    () =>
      planLoginModel({
        provider,
        start: sendStart,
        wait: sendWait,
        code: sendCode,
        cancel: (login) => sendCancel(login),
        shown: setStanding,
      }),
    [provider, sendStart, sendWait, sendCode, sendCancel],
  );

  const start = useCallback(
    () => model.start({ ...landingAsked.current, workspaceId }, () => connected.current()),
    [model, workspaceId],
  );

  useEffect(start, [start]);
  useEffect(() => model.stop, [model]);

  return { standing, send: model.send, retry: start };
}

function failureShown(provider: PlanLoginProvider, words: string, reason: string) {
  return refusedShown(
    words,
    FAILURE_SURFACE.AGENT_KEY_SAVE,
    {
      provider,
      credentialKind: PLAN_LOGIN[provider].credentialKind,
      rejectionStage: KEY_REJECTION_STAGE.SERVER,
      rejectionReason: reason,
    },
    refusalCause(reason),
  );
}

function CodeForm({
  provider,
  standing,
  onSend,
  onEscape,
}: {
  provider: PlanLoginProvider;
  standing: Extract<PlanLoginStanding, { kind: typeof PLAN_LOGIN_STANDING.AWAITING_CODE }>;
  onSend: (code: string) => void;
  onEscape: () => void;
}): React.JSX.Element {
  const words = PLAN_LOGIN_WORDS[provider];
  const openLink = useOpenLink();
  const field = useRef<HTMLInputElement | null>(null);
  const [pasted, setPasted] = useState("");

  useEffect(() => field.current?.focus(), []);

  return (
    <ConnectForm
      fieldRef={field}
      label={words.CODE}
      busy={standing.sending}
      busyWords={words.SENDING}
      error={
        standing.codeFailed
          ? failureShown(provider, words.CODE_FAILED, PLAN_LOGIN_FAILURE_REASON.CODE_FAILED)
          : undefined
      }
      value={pasted}
      onChange={setPasted}
      onSave={(code) => {
        setPasted(code);
        onSend(code);
      }}
      onEscape={onEscape}
    >
      <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
        <OutsideLink href={standing.loginUrl} open={openLink}>
          {words.SIGN_IN}
        </OutsideLink>
      </Text>
    </ConnectForm>
  );
}

export function PlanLogin({
  provider,
  landing,
  onDone,
}: {
  provider: PlanLoginProvider;
  landing: PlanLoginStartRequest;
  onDone: () => void;
}): React.JSX.Element {
  const words = PLAN_LOGIN_WORDS[provider];
  const { standing, send, retry } = usePlanLogin(provider, landing, onDone);

  switch (standing.kind) {
    case PLAN_LOGIN_STANDING.STARTING:
      return <WaitingLine quiet>{words.STARTING}</WaitingLine>;
    case PLAN_LOGIN_STANDING.SIGNING_IN:
      return <WaitingLine quiet>{words.SIGNING_IN}</WaitingLine>;
    case PLAN_LOGIN_STANDING.AWAITING_CODE:
      return <CodeForm provider={provider} standing={standing} onSend={send} onEscape={onDone} />;
    case PLAN_LOGIN_STANDING.FAILED:
      return (
        <Stack gap={GAP.CONTROL}>
          <ErrorLine
            level={ANNOUNCE.ALERT}
            error={failureShown(provider, standing.words, standing.reason)}
          />
          <Inline>
            <Button variant={BUTTON_VARIANT.OUTLINE} onClick={retry}>
              {VERB.TRY_AGAIN}
            </Button>
          </Inline>
        </Stack>
      );
  }
}
