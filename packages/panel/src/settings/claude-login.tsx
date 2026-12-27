import { CLAUDE_LOGIN_WORDS, claudeLoginRefusal } from "@repo/features/agent-credentials-model";
import {
  CLAUDE_LOGIN,
  type ClaudeLoginStartRequest,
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
import { useCallback, useEffect, useRef, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { refusalCause, refusedShown } from "../failure-report.js";
import { useOpenLink } from "../tasks/use-open-link.js";
import { useKeysWorkspace } from "./keys-workspace.js";

const START_FAILED = "start_failed";

function failureShown(words: string, reason: string) {
  return refusedShown(
    words,
    FAILURE_SURFACE.AGENT_KEY_SAVE,
    {
      provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
      credentialKind: CREDENTIAL_SAVE_KIND.SETUP_TOKEN,
      rejectionStage: KEY_REJECTION_STAGE.SERVER,
      rejectionReason: reason,
    },
    refusalCause(reason),
  );
}

export function ClaudeLogin({
  landing,
  onDone,
}: {
  landing: ClaudeLoginStartRequest;
  onDone: () => void;
}): React.JSX.Element {
  const workspaceId = useKeysWorkspace();
  const openLink = useOpenLink();
  const start = useMutation(actMutation(ACT_KIND.CLAUDE_LOGIN_START));
  const finish = useMutation(actMutation(ACT_KIND.CLAUDE_LOGIN_FINISH));
  const field = useRef<HTMLInputElement | null>(null);
  const [pasted, setPasted] = useState("");
  const { mutate: sendStart } = start;
  const landingAsked = useRef(landing);

  const begin = useCallback(
    () => sendStart({ ...landingAsked.current, workspaceId }),
    [sendStart, workspaceId],
  );

  useEffect(begin, [begin]);

  const login = start.data === undefined || "failure" in start.data ? undefined : start.data;

  const challengeToken = login?.challengeToken;

  useEffect(() => {
    if (challengeToken !== undefined) field.current?.focus();
  }, [challengeToken]);

  if (login === undefined) {
    if (start.isPending || start.isIdle)
      return <WaitingLine quiet>{CLAUDE_LOGIN_WORDS.STARTING}</WaitingLine>;

    return (
      <Stack gap={GAP.CONTROL}>
        <ErrorLine
          level={ANNOUNCE.ALERT}
          error={failureShown(CLAUDE_LOGIN_WORDS.START_FAILED, START_FAILED)}
        />
        <Inline>
          <Button variant={BUTTON_VARIANT.OUTLINE} onClick={begin}>
            {VERB.TRY_AGAIN}
          </Button>
        </Inline>
      </Stack>
    );
  }

  const send = (code: string) => {
    if (code.trim() === "" || finish.isPending) return;
    finish.mutate(
      { challengeToken: login.challengeToken, code, workspaceId },
      {
        onSuccess: (answer) => {
          if ("failure" in answer) return;

          if (answer.outcome === CLAUDE_LOGIN.CONNECTED) onDone();

          if (answer.outcome === CLAUDE_LOGIN.EXPIRED) {
            setPasted("");
            begin();
          }
        },
      },
    );
  };

  const refusal = claudeLoginRefusal(finish);

  return (
    <ConnectForm
      fieldRef={field}
      label={CLAUDE_LOGIN_WORDS.CODE}
      busy={finish.isPending}
      busyWords={CLAUDE_LOGIN_WORDS.SENDING}
      error={refusal === undefined ? undefined : failureShown(refusal.words, refusal.reason)}
      value={pasted}
      onChange={(value) => {
        setPasted(value);
        finish.reset();
      }}
      onSave={send}
      onEscape={onDone}
    >
      <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
        <OutsideLink href={login.authorizeUrl} open={openLink}>
          {CLAUDE_LOGIN_WORDS.SIGN_IN}
        </OutsideLink>
      </Text>
    </ConnectForm>
  );
}
