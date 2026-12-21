import { WEBHOOK_WORDS } from "@repo/features/automation-editor-words";
import {
  AUTOMATION_FIRING,
  AUTOMATION_WEBHOOK,
  type AutomationRunSummary,
} from "@repo/features/automation-wire";
import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  AnchoredPopover,
  BUTTON_VARIANT,
  Button,
  CodeCard,
  ErrorState,
  GAP,
  Inline,
  JUSTIFY,
  POPOVER_ALIGN,
  POPOVER_WIDTH,
  PopoverPanel,
  RetryIcon,
  SettingsRow,
  Stack,
  TEXT_AREA_SUBMIT,
  TEXT_ELEMENT,
  TEXT_FIELD_FONT,
  TEXT_TONE,
  TEXT_VARIANT,
  TerminalIcon,
  Text,
  TextArea,
  Time,
  Tooltip,
  useMinute,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { inputProblem, UNREPORTED } from "@repo/ui/reported-failure";
import { ReplayPrivate, ReplayUnmask } from "@repo/ui/session-replay-marks";
import { rejectionWords, useAsyncAction } from "@repo/ui/use-async-action";
import { useId, useRef, useState } from "react";
import { copyThroughShell } from "../copy-feedback.js";
import { failureShown } from "../failure-report.js";
import type { RunsRead } from "./use-automation-runs.js";

const DEFAULT_TEST_BODY = '{\n  "event": "test"\n}';

const UTF8_ENCODER = new TextEncoder();

function webhookCurlSnippet(url: string, secret?: string): string {
  const token = secret ?? WEBHOOK_WORDS.SECRET_PLACEHOLDER;

  return [
    `curl -X POST "${url}" \\`,
    `  -H "Authorization: Bearer ${token}" \\`,
    '  -H "Content-Type: application/json" \\',
    `  -d '{"event":"test"}'`,
  ].join("\n");
}

function formatWebhookBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;

  return `${(bytes / 1024).toFixed(1)} KB`;
}

function webhookBodyProblem(body: string): string | undefined {
  if (body.includes("\u0000")) return WEBHOOK_WORDS.SEND_TEST_INVALID_CHAR;

  if (UTF8_ENCODER.encode(body).byteLength > AUTOMATION_WEBHOOK.MAX_BODY_BYTES) {
    return WEBHOOK_WORDS.SEND_TEST_TOO_LARGE;
  }

  return undefined;
}

function latestWebhookRun(runs: RunsRead):
  | (AutomationRunSummary & {
      readonly firing: { readonly kind: typeof AUTOMATION_FIRING.WEBHOOK; readonly bytes: number };
    })
  | undefined {
  if (runs === undefined || !("runs" in runs)) return undefined;

  for (const run of runs.runs) {
    if (run.firing.kind === AUTOMATION_FIRING.WEBHOOK) {
      return { ...run, firing: run.firing };
    }
  }

  return undefined;
}

export function WebhookCurlRow({
  url,
  secret,
}: {
  url: string;
  secret: string | undefined;
}): React.JSX.Element {
  const snippet = webhookCurlSnippet(url, secret);

  const card = (
    <CodeCard
      glyph={<TerminalIcon />}
      title="cURL"
      code={snippet}
      copied={snippet}
      copy={copyThroughShell}
      label={WEBHOOK_WORDS.CURL_LABEL}
    />
  );

  return (
    <SettingsRow
      label={<ReplayUnmask>{WEBHOOK_WORDS.CURL_LABEL}</ReplayUnmask>}
      description={
        <ReplayUnmask>
          {secret === undefined ? WEBHOOK_WORDS.CURL_DETAIL : WEBHOOK_WORDS.CURL_DETAIL_LIVE}
        </ReplayUnmask>
      }
      below={() => (secret === undefined ? card : <ReplayPrivate>{card}</ReplayPrivate>)}
    />
  );
}

function SendTestButton({
  automationId,
  onSendTest,
}: {
  automationId: string;
  onSendTest: (payload: string) => Promise<string | undefined>;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState(DEFAULT_TEST_BODY);
  const sending = useAsyncAction(rejectionWords);
  const popoverId = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const bodyField = useRef<HTMLTextAreaElement>(null);
  const problem = webhookBodyProblem(body);

  const close = () => {
    setOpen(false);
    sending.clear();
    trigger.current?.focus();
  };

  const send = () => {
    if (sending.running || problem !== undefined) return;
    void sending.run(async () => {
      const refusal = await onSendTest(body);

      if (refusal === undefined) setOpen(false);

      return refusal;
    });
  };

  return (
    <div className="webhook-test-popover relative flex min-w-0" ref={root}>
      <ReplayUnmask>
        <Button
          ref={trigger}
          variant={BUTTON_VARIANT.PRIMARY}
          icon={<GLYPH.DRAFTS_AND_SENT />}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? popoverId : undefined}
          onClick={() => {
            sending.clear();
            setOpen((was) => !was);
          }}
        >
          {WEBHOOK_WORDS.SEND_TEST}
        </Button>
      </ReplayUnmask>
      <AnchoredPopover
        open={open}
        align={POPOVER_ALIGN.START}
        width={POPOVER_WIDTH.WIDE}
        onPressAway={() => setOpen(false)}
      >
        <PopoverPanel
          open={open}
          id={popoverId}
          title={WEBHOOK_WORDS.SEND_TEST_TITLE}
          replayUnmasked
          closeLabel="Close"
          initialFocus={bodyField}
          onDismiss={close}
          onLeave={(left) => {
            if (!(left instanceof Node && root.current?.contains(left))) setOpen(false);
          }}
        >
          <Stack gap={GAP.CONTROL}>
            <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
              <ReplayUnmask>{WEBHOOK_WORDS.SEND_TEST_BODY_HINT}</ReplayUnmask>
            </Text>
            <ReplayPrivate>
              <TextArea
                ref={bodyField}
                label={WEBHOOK_WORDS.SEND_TEST_BODY_LABEL}
                font={TEXT_FIELD_FONT.MONO}
                rows={6}
                spellCheck={false}
                value={body}
                invalid={problem !== undefined}
                busy={sending.running}
                onChange={(next) => {
                  setBody(next);
                  sending.clear();
                }}
                onEscape={close}
                onSubmit={send}
                submitKey={TEXT_AREA_SUBMIT.MOD_ENTER}
              />
            </ReplayPrivate>
            {problem === undefined ? null : (
              <ErrorState failure={UNREPORTED.INPUT}>
                <ReplayUnmask>{problem}</ReplayUnmask>
              </ErrorState>
            )}
            {sending.refusal === undefined ? null : (
              <ErrorState
                failure={failureShown({
                  surface: FAILURE_SURFACE.AUTOMATION_RUN,
                  cause: FAILURE_CONDITION.REFUSED,
                  about: { automationId },
                  refused: true,
                })}
              >
                <ReplayUnmask>{sending.refusal}</ReplayUnmask>
              </ErrorState>
            )}
            <Inline gap={GAP.CONTROL} justify={JUSTIFY.END}>
              <ReplayUnmask>
                <Button variant={BUTTON_VARIANT.OUTLINE} onClick={close}>
                  Cancel
                </Button>
                <Button
                  variant={BUTTON_VARIANT.PRIMARY}
                  busy={sending.running}
                  busyLabel={WEBHOOK_WORDS.SEND_TEST_RUNNING}
                  disabled={problem !== undefined}
                  onClick={send}
                >
                  {WEBHOOK_WORDS.SEND_TEST_VERB}
                </Button>
              </ReplayUnmask>
            </Inline>
          </Stack>
        </PopoverPanel>
      </AnchoredPopover>
    </div>
  );
}

export function WebhookTestRow({
  automationId,
  runs,
  onSendTest,
  onReplayRun,
}: {
  automationId: string;
  runs: RunsRead;
  onSendTest: (payload: string) => Promise<string | undefined>;
  onReplayRun: (runId: string) => Promise<string | undefined>;
}): React.JSX.Element {
  const now = useMinute();
  const replaying = useAsyncAction(rejectionWords);
  const last = latestWebhookRun(runs);

  const replay = () => {
    if (last === undefined || replaying.running) return;
    void replaying.run(() => onReplayRun(last.id));
  };

  const replayButton = (
    <ReplayUnmask>
      <Button
        variant={BUTTON_VARIANT.OUTLINE}
        icon={<RetryIcon />}
        busy={replaying.running}
        busyLabel={WEBHOOK_WORDS.REPLAY_RUNNING}
        disabled={last === undefined}
        onClick={replay}
      >
        {WEBHOOK_WORDS.REPLAY_LAST}
      </Button>
    </ReplayUnmask>
  );

  return (
    <SettingsRow
      label={<ReplayUnmask>{WEBHOOK_WORDS.TEST_LABEL}</ReplayUnmask>}
      error={replaying.refusal === undefined ? undefined : inputProblem(replaying.refusal)}
      below={() => (
        <Inline gap={GAP.CONTROL}>
          <SendTestButton automationId={automationId} onSendTest={onSendTest} />
          {last === undefined ? (
            <Tooltip label="Receive or send a webhook payload first" fixedCopy>
              {replayButton}
            </Tooltip>
          ) : (
            replayButton
          )}
          {last === undefined ? null : (
            <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED} as={TEXT_ELEMENT.SPAN}>
              <ReplayUnmask>
                {formatWebhookBytes(last.firing.bytes)} · <Time at={last.firedAt} now={now} />
              </ReplayUnmask>
            </Text>
          )}
        </Inline>
      )}
    />
  );
}
