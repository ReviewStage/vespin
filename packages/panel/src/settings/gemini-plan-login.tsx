import { AGENT_CALL_FAILURE, type GeminiPlanPollAnswerView } from "@repo/features/agent-view";
import {
  GEMINI_PLAN_LOGIN,
  GEMINI_PLAN_LOGIN_FAILURE_MESSAGE,
  type GeminiPlanLoginStartAnswer,
  type GeminiPlanLoginStartRequest,
  geminiPlanLoginPending,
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
import { refusedShown } from "../failure-report.js";
import { useOpenLink } from "../tasks/use-open-link.js";

/**
 * gemini-plan-login.tsx -- a Google AI plan's login in place, under Gemini's Add or a plan's Reconnect in Settings › Agents, through `agy`'s own login, which the service runs in a sandbox of the member's, on the desktop and the web alike.
 *
 * The login matches Codex's ChatGPT one (`chatgpt-device-login.tsx`) as
 * closely as Google's terms allow: the service starts `agy`'s login
 * (`GEMINI_PLAN_START`), told where the plan it connects lands, added at the
 * bottom of the account's order or in place of the plan it reconnects, and
 * waits on it (`GEMINI_PLAN_WAIT`) until `agy` prints Google's sign-in
 * address, which the first step opens outside the window; the second takes
 * the code Google shows, pasted, which goes to `agy` once
 * (`GEMINI_PLAN_CODE`), and the wait goes on until `agy` has signed in.
 * Connected, it tells its owner, who puts it away; the keys the answer
 * carries are laid where the host holds them, so the plan's row stands in
 * the harness's order as the steps go. A failure says the service's fixed
 * sentence and offers Retry, which starts afresh. Putting the login away,
 * Cancel or the surface going, withdraws it with its sandbox
 * (`GEMINI_PLAN_CANCEL`).
 *
 * Every word is the app's own, but the sign-in address and the pasted
 * code, which the field masks.
 */

const WORDS = {
  STARTING: "Starting Gemini's sign-in",
  SIGN_IN: "Sign in with the Google account whose plan your agents run on",
  SIGN_IN_PAGE: "Open Google's sign-in page",
  CODE: "Code Google shows",
  CODE_PLACEHOLDER: "Paste the code",
  SENDING: "Signing in",
  SIGNING_IN: "Waiting for Gemini to sign in",
  START_FAILED: "Couldn't start Gemini's sign-in. Try again.",
  WAIT_FAILED: "Couldn't reach Gemini to finish connecting. Try again.",
  CODE_FAILED: "Couldn't hand Gemini the code. Try again.",
} as const;

const UNANSWERED = { failure: AGENT_CALL_FAILURE.UNANSWERED } as const;

/** Where the login stands: being started, standing at the service's outcome, or ended in a failure Retry starts over from. */
const STANDING = {
  STARTING: "starting",
  STANDING: "standing",
  FAILED: "failed",
} as const;

/** An outcome the login still moves on from. */
type PendingOutcome =
  | typeof GEMINI_PLAN_LOGIN.STARTING
  | typeof GEMINI_PLAN_LOGIN.AWAITING_CODE
  | typeof GEMINI_PLAN_LOGIN.SIGNING_IN;

type Standing =
  | { readonly kind: typeof STANDING.STARTING }
  | {
      readonly kind: typeof STANDING.STANDING;
      readonly login: GeminiPlanLoginStartAnswer;
      /** Only a pending outcome: a settled one ends the login, as `moved` says. */
      readonly outcome: PendingOutcome;
      readonly loginUrl: string | undefined;
    }
  | { readonly kind: typeof STANDING.FAILED; readonly words: string };

const STARTING: Standing = { kind: STANDING.STARTING };

/**
 * The login while it is drawn: started as it mounts and on Retry, waited
 * on while the service has something more to say, handed the code once,
 * and withdrawn as it goes away unconnected.
 */
function useGeminiPlanLogin(landing: GeminiPlanLoginStartRequest, onConnected: () => void) {
  const { mutateAsync: sendStart } = useMutation(actMutation(ACT_KIND.GEMINI_PLAN_START));
  const { mutateAsync: sendWait } = useMutation(actMutation(ACT_KIND.GEMINI_PLAN_WAIT));
  const { mutateAsync: sendCode } = useMutation(actMutation(ACT_KIND.GEMINI_PLAN_CODE));
  const { mutate: sendCancel } = useMutation(actMutation(ACT_KIND.GEMINI_PLAN_CANCEL));
  const [standing, setStanding] = useState<Standing>(STARTING);
  const [code, setCode] = useState({ pasted: "", sending: false, refused: false });
  // Note that refs count the starts and hold the login standing, because answers read them as they land, which no render stands between.
  const starts = useRef(0);
  const standingLogin = useRef<string | undefined>(undefined);
  const connected = useRef(onConnected);
  connected.current = onConnected;
  // Note that where the plan lands is read as the steps open, since its owner names it afresh each draw and a new start would withdraw the login under way.
  const landingAsked = useRef(landing);

  /** The login moved to the answer the service gave, a failure or the connection among them. */
  const moved = useCallback(
    (login: GeminiPlanLoginStartAnswer, answer: GeminiPlanPollAnswerView, failed: string) => {
      if ("failure" in answer) {
        setStanding({ kind: STANDING.FAILED, words: failed });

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
      });
    },
    [],
  );

  const start = useCallback(() => {
    starts.current += 1;
    const mine = starts.current;
    // Note that a login still standing is withdrawn first, so a retry the service refuses leaves no sandbox of the last one waiting out its lapse.
    const standingId = standingLogin.current;
    standingLogin.current = undefined;

    if (standingId !== undefined) sendCancel({ loginId: standingId });
    setStanding(STARTING);
    setCode({ pasted: "", sending: false, refused: false });
    void sendStart(landingAsked.current)
      .catch(() => UNANSWERED)
      .then((answer) => {
        if (mine !== starts.current) {
          if (!("failure" in answer)) sendCancel({ loginId: answer.loginId });

          return;
        }

        if ("failure" in answer) {
          setStanding({ kind: STANDING.FAILED, words: WORDS.START_FAILED });

          return;
        }

        standingLogin.current = answer.loginId;
        setStanding({
          kind: STANDING.STANDING,
          login: answer,
          outcome: GEMINI_PLAN_LOGIN.STARTING,
          loginUrl: undefined,
        });
      });
  }, [sendStart, sendCancel]);

  useEffect(() => {
    start();

    return () => {
      // Note that going away counts as a start, so a login still on its way lands nowhere and is withdrawn, as is one standing.
      starts.current += 1;
      const loginId = standingLogin.current;
      standingLogin.current = undefined;

      if (loginId !== undefined) sendCancel({ loginId });
    };
  }, [start, sendCancel]);

  const login = standing.kind === STANDING.STANDING ? standing.login : undefined;
  const outcome = standing.kind === STANDING.STANDING ? standing.outcome : undefined;

  // Note that the wait goes on while the login waits for its code too, since each of its asks keeps the login's sandbox running.
  useEffect(() => {
    if (login === undefined || outcome === undefined) return;
    let waiting = true;
    void sendWait({
      loginId: login.loginId,
      intervalSeconds: login.intervalSeconds,
      since: outcome,
    })
      .catch(() => UNANSWERED)
      .then((answer) => {
        if (waiting) moved(login, answer, WORDS.WAIT_FAILED);
      });

    return () => {
      waiting = false;
    };
  }, [login, outcome, sendWait, moved]);

  const send = useCallback(
    (pasted: string) => {
      if (login === undefined || pasted.trim() === "") return;
      setCode({ pasted, sending: true, refused: false });
      void sendCode({ loginId: login.loginId, code: pasted })
        .catch(() => UNANSWERED)
        .then((answer) => {
          if (standingLogin.current !== login.loginId) return;
          // Note that the paste is cleared once it went, since it is no use again.
          setCode({ pasted: "", sending: false, refused: "failure" in answer });

          if (!("failure" in answer)) moved(login, answer, WORDS.CODE_FAILED);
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

/** The login in place, from the moment it is drawn: starting, its two steps, the wait on `agy`, or why it ended with Retry. */
export function GeminiPlanLogin({
  landing,
  onDone,
}: {
  /** Where the plan it connects lands: added at the bottom of the account's order, or in place of the plan of this id. */
  landing: GeminiPlanLoginStartRequest;
  onDone: () => void;
}): React.JSX.Element {
  const { standing, code, change, send, retry } = useGeminiPlanLogin(landing, onDone);
  const openLink = useOpenLink();
  const field = useRef<HTMLInputElement | null>(null);
  const awaitingCode = standing.kind === STANDING.STANDING && standing.loginUrl !== undefined;

  // Note that the field takes the focus once the address arrives, as a pasted key's does as its steps open.
  useEffect(() => {
    if (awaitingCode) field.current?.focus();
  }, [awaitingCode]);

  if (standing.kind === STANDING.FAILED) {
    return (
      <Stack gap={GAP.CONTROL}>
        <ErrorLine
          level={ANNOUNCE.ALERT}
          error={refusedShown(standing.words, FAILURE_SURFACE.AGENT_KEY_SAVE)}
        />
        <Inline>
          <Button variant={BUTTON_VARIANT.PRIMARY} onClick={retry}>
            {VERB.TRY_AGAIN}
          </Button>
        </Inline>
      </Stack>
    );
  }

  // Note that signing in is asked first, since `agy`'s address is answered only while it waits for the code.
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
        code.refused ? refusedShown(WORDS.CODE_FAILED, FAILURE_SURFACE.AGENT_KEY_SAVE) : undefined
      }
      value={code.pasted}
      onChange={change}
      onSave={send}
      onEscape={onDone}
    />
  );
}
