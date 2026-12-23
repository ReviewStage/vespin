import { AGENT_CALL_FAILURE, type GeminiPlanPollAnswerView } from "@repo/features/agent-view";
import {
  CREDENTIAL_SAVE_KIND,
  GEMINI_PLAN_LOGIN,
  GEMINI_PLAN_LOGIN_FAILURE_MESSAGE,
  type GeminiPlanLoginStartAnswer,
  type GeminiPlanLoginStartRequest,
  geminiPlanLoginPending,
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
  OutsideLink,
  PasteSteps,
  Stack,
  WaitingLine,
} from "@repo/ui";
import { useMutation } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { refusalCause, refusedShown } from "../failure-report.js";
import { useOpenLink } from "../tasks/use-open-link.js";
import { useKeysWorkspace } from "./keys-workspace.js";

const WORDS = {
  STARTING: "Starting Google sign in. This may take a few seconds.",
  SIGN_IN: "Sign in with the Google account whose plan your agents run on",
  SIGN_IN_PAGE: "Open Google's sign-in page",
  CODE: "Code Google shows",
  CODE_PLACEHOLDER: "Paste the code",
  SENDING: "Signing in",
  SIGNING_IN: "Waiting for Gemini to sign in",
  START_FAILED: "Couldn't start Gemini's sign-in. Try again.",
  START_UNSUPPORTED: "Gemini's sign-in can't run on this deployment's sandboxes.",
  WAIT_FAILED: "Couldn't reach Gemini to finish connecting. Try again.",
  CODE_FAILED: "Couldn't hand Gemini the code. Try again.",
} as const;

const UNANSWERED = { failure: AGENT_CALL_FAILURE.UNANSWERED } as const;

const STANDING = {
  STARTING: "starting",
  STANDING: "standing",
  FAILED: "failed",
} as const;

type PendingOutcome =
  | typeof GEMINI_PLAN_LOGIN.STARTING
  | typeof GEMINI_PLAN_LOGIN.AWAITING_CODE
  | typeof GEMINI_PLAN_LOGIN.SIGNING_IN;

const GEMINI_PLAN_FAILURE_REASON = {
  START_FAILED: "start_failed",
  WAIT_FAILED: "wait_failed",
  CODE_FAILED: "code_failed",
} as const;

type Standing =
  | { readonly kind: typeof STANDING.STARTING }
  | {
      readonly kind: typeof STANDING.STANDING;
      readonly login: GeminiPlanLoginStartAnswer;
      readonly outcome: PendingOutcome;
      readonly loginUrl: string | undefined;
    }
  | { readonly kind: typeof STANDING.FAILED; readonly words: string; readonly reason: string };

const STARTING: Standing = { kind: STANDING.STARTING };

function useGeminiPlanLogin(landing: GeminiPlanLoginStartRequest, onConnected: () => void) {
  const { mutateAsync: sendStart } = useMutation(actMutation(ACT_KIND.GEMINI_PLAN_START));
  const { mutateAsync: sendWait } = useMutation(actMutation(ACT_KIND.GEMINI_PLAN_WAIT));
  const { mutateAsync: sendCode } = useMutation(actMutation(ACT_KIND.GEMINI_PLAN_CODE));
  const { mutate: sendCancel } = useMutation(actMutation(ACT_KIND.GEMINI_PLAN_CANCEL));
  const [standing, setStanding] = useState<Standing>(STARTING);
  const [code, setCode] = useState({ pasted: "", sending: false, refused: false });
  const starts = useRef(0);
  const standingLogin = useRef<string | undefined>(undefined);
  const connected = useRef(onConnected);
  connected.current = onConnected;
  const landingAsked = useRef(landing);
  const workspaceId = useKeysWorkspace();

  const moved = useCallback(
    (
      login: GeminiPlanLoginStartAnswer,
      answer: GeminiPlanPollAnswerView,
      failed: string,
      reason: string,
    ) => {
      if ("failure" in answer) {
        setStanding({ kind: STANDING.FAILED, words: failed, reason });

        return;
      }

      const { outcome } = answer;

      if (outcome === GEMINI_PLAN_LOGIN.CONNECTED) {
        standingLogin.current = undefined;
        connected.current();

        return;
      }

      if (geminiPlanLoginPending(outcome)) {
        setStanding({ kind: STANDING.STANDING, login, outcome, loginUrl: answer.loginUrl });

        return;
      }

      standingLogin.current = undefined;
      setStanding({
        kind: STANDING.FAILED,
        words: answer.message ?? GEMINI_PLAN_LOGIN_FAILURE_MESSAGE[outcome],
        reason: outcome,
      });
    },
    [],
  );

  const start = useCallback(() => {
    starts.current += 1;
    const mine = starts.current;
    const standingId = standingLogin.current;
    standingLogin.current = undefined;

    if (standingId !== undefined) sendCancel({ loginId: standingId });
    setStanding(STARTING);
    setCode({ pasted: "", sending: false, refused: false });
    void sendStart({ ...landingAsked.current, workspaceId })
      .catch(() => UNANSWERED)
      .then((answer) => {
        if (mine !== starts.current) {
          if (!("failure" in answer)) sendCancel({ loginId: answer.loginId });

          return;
        }

        if ("failure" in answer) {
          setStanding({
            kind: STANDING.FAILED,
            words:
              answer.failure === AGENT_CALL_FAILURE.SANDBOX_UNSUPPORTED
                ? WORDS.START_UNSUPPORTED
                : WORDS.START_FAILED,
            reason: GEMINI_PLAN_FAILURE_REASON.START_FAILED,
          });

          return;
        }

        standingLogin.current = answer.loginId;
        setStanding({
          kind: STANDING.STANDING,
          login: answer,
          outcome:
            answer.loginUrl === undefined
              ? GEMINI_PLAN_LOGIN.STARTING
              : GEMINI_PLAN_LOGIN.AWAITING_CODE,
          loginUrl: answer.loginUrl,
        });
      });
  }, [workspaceId, sendStart, sendCancel]);

  useEffect(() => {
    start();

    return () => {
      starts.current += 1;
      const loginId = standingLogin.current;
      standingLogin.current = undefined;

      if (loginId !== undefined) sendCancel({ loginId });
    };
  }, [start, sendCancel]);

  const login = standing.kind === STANDING.STANDING ? standing.login : undefined;
  const outcome = standing.kind === STANDING.STANDING ? standing.outcome : undefined;

  const awaitsCode = outcome === GEMINI_PLAN_LOGIN.AWAITING_CODE && !code.refused;

  useEffect(() => {
    if (login === undefined || outcome === undefined || awaitsCode) return;

    let waiting = true;
    void sendWait({
      loginId: login.loginId,
      intervalSeconds: login.intervalSeconds,
      since: outcome,
    })
      .catch(() => UNANSWERED)
      .then((answer) => {
        if (waiting)
          moved(login, answer, WORDS.WAIT_FAILED, GEMINI_PLAN_FAILURE_REASON.WAIT_FAILED);
      });

    return () => {
      waiting = false;
    };
  }, [login, outcome, awaitsCode, sendWait, moved]);

  const send = useCallback(
    (pasted: string) => {
      if (login === undefined || pasted.trim() === "") return;
      setCode({ pasted, sending: true, refused: false });
      void sendCode({ loginId: login.loginId, code: pasted })
        .catch(() => UNANSWERED)
        .then((answer) => {
          if (standingLogin.current !== login.loginId) return;
          setCode({ pasted: "", sending: false, refused: "failure" in answer });

          if (!("failure" in answer)) {
            moved(login, answer, WORDS.CODE_FAILED, GEMINI_PLAN_FAILURE_REASON.CODE_FAILED);
          }
        });
    },
    [login, sendCode, moved],
  );

  return {
    standing,
    code,
    change: (pasted: string) => setCode({ pasted, sending: false, refused: false }),
    send,
    retry: start,
  };
}

export function GeminiPlanLogin({
  landing,
  onDone,
}: {
  landing: GeminiPlanLoginStartRequest;
  onDone: () => void;
}): React.JSX.Element {
  const { standing, code, change, send, retry } = useGeminiPlanLogin(landing, onDone);
  const openLink = useOpenLink();
  const field = useRef<HTMLInputElement | null>(null);
  const awaitingCode = standing.kind === STANDING.STANDING && standing.loginUrl !== undefined;

  useEffect(() => {
    if (awaitingCode) field.current?.focus();
  }, [awaitingCode]);

  if (standing.kind === STANDING.FAILED) {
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
          <Button variant={BUTTON_VARIANT.PRIMARY} onClick={retry}>
            {VERB.TRY_AGAIN}
          </Button>
        </Inline>
      </Stack>
    );
  }

  if (standing.kind === STANDING.STANDING && standing.outcome === GEMINI_PLAN_LOGIN.SIGNING_IN) {
    return <WaitingLine>{WORDS.SIGNING_IN}</WaitingLine>;
  }

  if (standing.kind === STANDING.STARTING || standing.loginUrl === undefined) {
    return <WaitingLine>{WORDS.STARTING}</WaitingLine>;
  }

  const loginUrl = standing.loginUrl;

  return (
    <PasteSteps
      fieldRef={field}
      first={{
        title: WORDS.SIGN_IN,
        body: (done) => (
          <OutsideLink href={loginUrl} open={openLink} onOpened={done}>
            {WORDS.SIGN_IN_PAGE}
          </OutsideLink>
        ),
      }}
      label={WORDS.CODE}
      placeholder={WORDS.CODE_PLACEHOLDER}
      busy={code.sending}
      busyWords={WORDS.SENDING}
      error={
        code.refused
          ? refusedShown(
              WORDS.CODE_FAILED,
              FAILURE_SURFACE.AGENT_KEY_SAVE,
              {
                provider: PROVIDER_KEY_PROVIDER.GOOGLE,
                credentialKind: CREDENTIAL_SAVE_KIND.GEMINI_PLAN,
                rejectionStage: KEY_REJECTION_STAGE.SERVER,
                rejectionReason: GEMINI_PLAN_FAILURE_REASON.CODE_FAILED,
              },
              refusalCause(GEMINI_PLAN_FAILURE_REASON.CODE_FAILED),
            )
          : undefined
      }
      value={code.pasted}
      onChange={change}
      onSave={send}
      onEscape={onDone}
    />
  );
}
