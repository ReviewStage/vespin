import {
  type EndLineParts,
  TRY_AGAIN_LABEL,
  TRYING_AGAIN_LABEL,
} from "@repo/features/agent-end-line";
import { AGENT_FAILURE, type AgentFailure } from "@repo/features/agent-wire";
import { FAILURE_REASON, type FailureReason, remedyLabel } from "@repo/features/failure-remedy";
import type { ModelProvider } from "@repo/features/models-wire";
import {
  FAILURE_CONDITION,
  FAILURE_SURFACE,
  type FailureAbout,
} from "@repo/features/shown-failure";
import { ANNOUNCE, BUTTON_VARIANT, Button, TurnEnd, useAnnounce } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { rejectionWords, useAsyncAction } from "@repo/ui/use-async-action";
import { type ReactNode, useRef, useState } from "react";
import { failureShown } from "../failure-report.js";
import { HarnessMark } from "../harness-mark.js";

const TURN_FAILURE_CAUSE: ReadonlyMap<AgentFailure, { readonly code: AgentFailure }> = new Map(
  Object.values(AGENT_FAILURE).map((failure) => [failure, { code: failure }]),
);

const REFUSED_TURN_FAILURES: ReadonlySet<AgentFailure> = new Set([
  AGENT_FAILURE.PROVIDER_KEY,
  AGENT_FAILURE.MACHINE_SIGN_IN,
  AGENT_FAILURE.PLAN_MISSING,
  AGENT_FAILURE.PLAN_SIGNED_OUT,
  AGENT_FAILURE.PLAN_UNREADABLE,
  AGENT_FAILURE.PLAN_UNREACHABLE,
  AGENT_FAILURE.PLAN_INELIGIBLE,
  AGENT_FAILURE.MODEL_NOT_IN_PLAN,
  AGENT_FAILURE.CREDENTIAL_MISSING,
  AGENT_FAILURE.MACHINE_REMOVED,
  AGENT_FAILURE.MACHINE_AWAY,
  AGENT_FAILURE.NOT_REACHED_HERE,
  AGENT_FAILURE.MODES_UNSUPPORTED,
  AGENT_FAILURE.MODE_REFUSED,
  AGENT_FAILURE.HARNESS_MISSING,
  AGENT_FAILURE.REFUSAL,
]);

const SWEPT_TURN_FAILURES: ReadonlySet<AgentFailure> = new Set([
  AGENT_FAILURE.ABANDONED,
  AGENT_FAILURE.RUNNER_LOST,
  AGENT_FAILURE.NO_PROGRESS,
  AGENT_FAILURE.LINE_UNTAKEN,
  AGENT_FAILURE.PLAN_LIMIT,
  AGENT_FAILURE.DISK_FULL,
]);

export function useTurnEndSaid(ended: EndLineParts | undefined, working: boolean): void {
  const [sawRunning, setSawRunning] = useState(false);

  if (!sawRunning && working && ended === undefined) setSawRunning(true);
  useAnnounce(ANNOUNCE.POLITE, sawRunning ? (ended?.words ?? "") : "");
}

export function AgentEndRow({
  ended,
  endReason,
  keyProvider,
  onOpenApiKeys,
  about,
  press,
  centered = false,
}: {
  ended: EndLineParts;
  endReason: FailureReason | undefined;
  keyProvider: ModelProvider | undefined;
  onOpenApiKeys: (() => void) | undefined;
  about: FailureAbout;
  press: ReactNode;
  centered?: boolean;
}): React.JSX.Element {
  const remedy =
    ended.failed && endReason === FAILURE_REASON.API_KEY
      ? remedyLabel({ reason: FAILURE_REASON.API_KEY, text: ended.words, provider: keyProvider })
      : undefined;

  const failure = ended.failed
    ? failureShown({
        surface: FAILURE_SURFACE.AGENT_TURN,
        cause:
          (ended.failure === undefined ? undefined : TURN_FAILURE_CAUSE.get(ended.failure)) ??
          FAILURE_CONDITION.UNREAD,
        about,
        ...(ended.failure !== undefined &&
          REFUSED_TURN_FAILURES.has(ended.failure) && { refused: true }),
        ...(ended.failure !== undefined &&
          SWEPT_TURN_FAILURES.has(ended.failure) && { reported: true }),
      })
    : undefined;

  return (
    <TurnEnd
      failure={failure}
      press={
        remedy === undefined ? (
          press
        ) : (
          <Button
            variant={BUTTON_VARIANT.OUTLINE}
            icon={keyProvider === undefined ? undefined : <HarnessMark provider={keyProvider} />}
            onClick={onOpenApiKeys}
          >
            {remedy}
          </Button>
        )
      }
      centered={centered}
    >
      {ended.words}
    </TurnEnd>
  );
}

export function TryAgainPress({ onPress }: { onPress: () => Promise<boolean> }): React.JSX.Element {
  const taken = useRef(false);
  const [sent, setSent] = useState(false);
  const press = useAsyncAction(rejectionWords);

  const tryAgain = () => {
    if (taken.current) return;
    void press.run(() =>
      onPress().then((took) => {
        taken.current = took;
        setSent(took);
      }),
    );
  };

  return (
    <Button
      variant={BUTTON_VARIANT.OUTLINE}
      icon={<GLYPH.RETRY />}
      busy={press.running}
      busyLabel={TRYING_AGAIN_LABEL}
      disabled={sent}
      onClick={tryAgain}
    >
      {TRY_AGAIN_LABEL}
    </Button>
  );
}
