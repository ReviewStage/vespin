import {
  HOST_CONNECT_WORDS,
  hostBoxFacts,
  hostCodeExpiryText,
  hostConnectQuestion,
  hostConnectRefusalWords,
  hostDeniedTitle,
  hostShownName,
} from "@repo/features/host-connect-words";
import {
  HOST_PAIRING_CALL_FAILURE,
  type HostPairingFailed,
} from "@repo/features/host-pairing-view";
import { type HostPairingAnswer, shownHostUserCode } from "@repo/features/host-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import {
  ANNOUNCE,
  DIALOG_TONE,
  Dialog,
  DialogActions,
  ErrorLine,
  ErrorState,
  GAP,
  SettingsRow,
  SettingsRowMark,
  SettingsSection,
  SpinnerRegion,
  Stack,
  TEXT_FONT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
} from "@repo/ui";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { queryOptions, type UseQueryResult, useMutation, useQuery } from "@tanstack/react-query";
import { createStore, useSelector } from "@tanstack/react-store";
import { useCallback, useState } from "react";
import { askAct } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { unreadShown } from "../failure-report.js";
import { QUERY_ROOT } from "../query-keys.js";
import { DeviceGlyph } from "../tasks/runs-on.js";

const hostConnectStore = createStore<string | undefined>(undefined);

const WORDS = HOST_CONNECT_WORDS;

const STANDING = {
  READING: "reading",
  UNREAD: "unread",
  ASKING: "asking",
  CONNECTED: "connected",
  DENIED: "denied",
  REFUSED: "refused",
} as const;

const ANSWER = {
  CONNECT: "connect",
  DENY: "deny",
} as const;

type Answer = (typeof ANSWER)[keyof typeof ANSWER];

const SENDING = {
  ...ANSWER,
  UNANSWERED: "unanswered",
} as const;

type Sending = (typeof SENDING)[keyof typeof SENDING];

type Standing =
  | { readonly kind: typeof STANDING.READING | typeof STANDING.UNREAD }
  | {
      readonly kind: typeof STANDING.ASKING;
      readonly box: HostPairingAnswer;
      readonly sending?: Sending;
    }
  | {
      readonly kind: typeof STANDING.CONNECTED | typeof STANDING.DENIED;
      readonly box: HostPairingAnswer;
    }
  | { readonly kind: typeof STANDING.REFUSED; readonly refusal: HostPairingFailed };

const UNANSWERED: HostPairingFailed = { failure: HOST_PAIRING_CALL_FAILURE.UNANSWERED };

function failedStanding(failed: HostPairingFailed, unanswered: Standing): Standing {
  return failed.failure === HOST_PAIRING_CALL_FAILURE.UNANSWERED
    ? unanswered
    : { kind: STANDING.REFUSED, refusal: failed };
}

function hostPairingQueryOptions(code: string) {
  return queryOptions({
    queryKey: [QUERY_ROOT.HOST_PAIRING, code],
    queryFn: () => askAct(ACT_KIND.HOSTS_PAIRING_READ, { code }),
    retry: false,
  });
}

function readStanding(pairing: UseQueryResult<HostPairingAnswer | HostPairingFailed>): Standing {
  if (pairing.isPending || (pairing.isError && pairing.isFetching))
    return { kind: STANDING.READING };

  if (pairing.isError) return failedStanding(UNANSWERED, { kind: STANDING.UNREAD });
  const answer = pairing.data;

  return "failure" in answer
    ? failedStanding(answer, { kind: STANDING.UNREAD })
    : { kind: STANDING.ASKING, box: answer };
}

export function useOpenHostConnect(): (code: string) => void {
  return useCallback((code: string) => hostConnectStore.setState(() => code), []);
}

export function useHostConnect(): readonly [string | undefined, () => void] {
  const code = useSelector(hostConnectStore);
  const close = useCallback(() => hostConnectStore.setState(() => undefined), []);

  return [code, close];
}

function AskDialog({
  code,
  box,
  sending,
  connected,
  onAnswer,
  onClose,
}: {
  code: string;
  box: HostPairingAnswer;
  sending: Sending | undefined;
  connected: boolean;
  onAnswer: (answer: Answer) => void;
  onClose: () => void;
}): React.JSX.Element {
  const inFlight = sending === SENDING.CONNECT || sending === SENDING.DENY;
  const settled = inFlight || connected;

  return (
    <Dialog
      open
      title={hostConnectQuestion(box)}
      replayUnmasked
      titleReplayMasked
      busy={settled}
      onDismiss={settled ? () => undefined : onClose}
      actions={
        <DialogActions
          onCancel={onClose}
          other={{
            verb: WORDS.DENY,
            onPress: () => onAnswer(ANSWER.DENY),
            busy: sending === SENDING.DENY,
            running: WORDS.DENYING,
          }}
          act={{
            verb: WORDS.CONNECT,
            tone: DIALOG_TONE.PRIMARY,
            running: WORDS.CONNECTING,
            onPress: () => onAnswer(ANSWER.CONNECT),
            busy: sending === SENDING.CONNECT,
            disabled: sending === SENDING.DENY,
            landed: connected,
            onShown: onClose,
          }}
        />
      }
    >
      <Stack gap={GAP.CONTROL}>
        <SettingsSection>
          <SettingsRow
            leading={
              <SettingsRowMark>
                <DeviceGlyph device={box} />
              </SettingsRowMark>
            }
            label={<ReplayMask>{hostShownName(box)}</ReplayMask>}
            description={<ReplayMask>{hostBoxFacts(box)}</ReplayMask>}
          />
        </SettingsSection>
        <Text>{WORDS.MATCH}</Text>
        <Text variant={TEXT_VARIANT.SECTION} font={TEXT_FONT.MONO}>
          <ReplayMask>{shownHostUserCode(code)}</ReplayMask>
        </Text>
        <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          {hostCodeExpiryText(box.expiresAt)}
        </Text>
        <ErrorLine
          level={ANNOUNCE.ALERT}
          error={
            sending === SENDING.UNANSWERED
              ? {
                  words: WORDS.UNANSWERED,
                  failure: unreadShown(FAILURE_SURFACE.HOST_PAIRING_ANSWER),
                }
              : undefined
          }
        />
      </Stack>
    </Dialog>
  );
}

function EndedDialog({
  title,
  titleReplayMasked = false,
  body,
  onClose,
}: {
  title: string;
  titleReplayMasked?: boolean;
  body: string;
  onClose: () => void;
}): React.JSX.Element {
  return (
    <Dialog
      open
      title={title}
      replayUnmasked
      titleReplayMasked={titleReplayMasked}
      onDismiss={onClose}
      actions={<DialogActions onDone={onClose} />}
    >
      <Text>{body}</Text>
    </Dialog>
  );
}

function ReadingDialog({
  unread,
  onRetry,
  onClose,
}: {
  unread: boolean;
  onRetry: () => void;
  onClose: () => void;
}): React.JSX.Element {
  return (
    <Dialog
      open
      title={WORDS.TITLE}
      replayUnmasked
      onDismiss={onClose}
      actions={unread ? <DialogActions onDone={onClose} /> : undefined}
    >
      {unread ? (
        <ErrorState failure={unreadShown(FAILURE_SURFACE.HOST_PAIRING_READ)} onRetry={onRetry}>
          {WORDS.UNREAD}
        </ErrorState>
      ) : (
        <SpinnerRegion label={WORDS.READING} />
      )}
    </Dialog>
  );
}

export function HostConnectDialog({
  code,
  onClose,
}: {
  code: string;
  onClose: () => void;
}): React.JSX.Element {
  const { mutateAsync: sendHostsPairingApprove } = useMutation(
    actMutation(ACT_KIND.HOSTS_PAIRING_APPROVE),
  );

  const { mutateAsync: sendHostsPairingDeny } = useMutation(
    actMutation(ACT_KIND.HOSTS_PAIRING_DENY),
  );

  const pairing = useQuery(hostPairingQueryOptions(code));

  const [afterPress, setAfterPress] = useState<{
    readonly code: string;
    readonly standing: Standing;
  }>();

  const standing = afterPress?.code === code ? afterPress.standing : readStanding(pairing);

  const answer = useCallback(
    (box: HostPairingAnswer, pressed: Answer) => {
      setAfterPress({ code, standing: { kind: STANDING.ASKING, box, sending: pressed } });

      const sent =
        pressed === ANSWER.CONNECT
          ? sendHostsPairingApprove({ code })
          : sendHostsPairingDeny({ code });

      sent
        .catch(() => UNANSWERED)
        .then((answered) => {
          const unanswered = { kind: STANDING.ASKING, box, sending: SENDING.UNANSWERED } as const;
          const ended = pressed === ANSWER.CONNECT ? STANDING.CONNECTED : STANDING.DENIED;
          setAfterPress({
            code,
            standing:
              "failure" in answered ? failedStanding(answered, unanswered) : { kind: ended, box },
          });
        });
    },
    [sendHostsPairingApprove, sendHostsPairingDeny, code],
  );

  switch (standing.kind) {
    case STANDING.ASKING:
    case STANDING.CONNECTED:
      return (
        <AskDialog
          code={code}
          box={standing.box}
          sending={standing.kind === STANDING.ASKING ? standing.sending : undefined}
          connected={standing.kind === STANDING.CONNECTED}
          onAnswer={(pressed) => answer(standing.box, pressed)}
          onClose={onClose}
        />
      );
    case STANDING.DENIED:
      return (
        <EndedDialog
          title={hostDeniedTitle(standing.box)}
          titleReplayMasked
          body={WORDS.DENIED}
          onClose={onClose}
        />
      );
    case STANDING.REFUSED:
      return <EndedDialog {...hostConnectRefusalWords(standing.refusal)} onClose={onClose} />;
    default:
      return (
        <ReadingDialog
          unread={standing.kind === STANDING.UNREAD}
          onRetry={() => void pairing.refetch()}
          onClose={onClose}
        />
      );
  }
}
