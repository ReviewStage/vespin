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
import {
  type HostPairingAnswer,
  hostUserCodeOf,
  shownHostUserCode,
} from "@repo/features/host-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  ActionRow,
  BUZZ,
  buzz,
  CodeRow,
  EmptyState,
  GLYPH,
  ListSection,
  NoteRow,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
} from "@repo/ui-native";
import { type UseQueryResult, useQuery } from "@tanstack/react-query";
import { Predicate } from "effect";
import { Stack, useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { useHostActs } from "../../../host/host-provider.js";
import { PLATFORM_SYMBOL } from "../../../machine-symbol.js";
import { SETTINGS_ROUTE } from "../../../settings-button.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const SETTLED_OPTIONS = {
  title: HOST_CONNECT_WORDS.TITLE,
  headerBackVisible: true,
  gestureEnabled: true,
} as const;

const HOST_PAIRING_QUERY = "host-pairing";

const PAIRING_SYMBOL = GLYPH.MAC;

const TEST_IDS = {
  CODE: "machine-connect-code",
} as const;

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

const NOT_FOUND: HostPairingFailed = { failure: HOST_PAIRING_CALL_FAILURE.NOT_FOUND };

function failedStanding(failed: HostPairingFailed, unanswered: Standing): Standing {
  return failed.failure === HOST_PAIRING_CALL_FAILURE.UNANSWERED
    ? unanswered
    : { kind: STANDING.REFUSED, refusal: failed };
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

export default function MachineConnectScreen() {
  const { code: named } = useLocalSearchParams<{ code?: string }>();
  const code = Predicate.isString(named) ? hostUserCodeOf(named) : undefined;

  return code === undefined ? <Refused refusal={NOT_FOUND} /> : <Pairing key={code} code={code} />;
}

function Refused({ refusal }: { readonly refusal: HostPairingFailed }) {
  const words = hostConnectRefusalWords(refusal);

  return (
    <>
      <Stack.Screen options={SETTLED_OPTIONS} />
      <Screen ground={SCREEN_GROUND.GROUPED}>
        <EmptyState title={words.title} description={words.body} symbol={GLYPH.FAILED} />
      </Screen>
    </>
  );
}

function Pairing({ code }: { readonly code: string }) {
  const acts = useHostActs();
  const router = useRouter();
  const navigation = useNavigation();
  const standing = useRef(true);
  useEffect(() => {
    standing.current = true;

    return () => {
      standing.current = false;
    };
  }, []);

  const pairing = useQuery({
    queryKey: [HOST_PAIRING_QUERY, code],
    queryFn: () => acts[ACT_KIND.HOSTS_PAIRING_READ]({ code }),
    retry: false,
  });

  const [afterPress, setAfterPress] = useState<Standing | undefined>(undefined);
  const out = useRef(false);
  const now = afterPress ?? readStanding(pairing);

  const answer = (box: HostPairingAnswer, pressed: Answer) => {
    if (out.current) return;
    out.current = true;
    setAfterPress({ kind: STANDING.ASKING, box, sending: pressed });

    const sent =
      pressed === ANSWER.CONNECT
        ? acts[ACT_KIND.HOSTS_PAIRING_APPROVE]({ code })
        : acts[ACT_KIND.HOSTS_PAIRING_DENY]({ code });

    void sent
      .catch((): HostPairingFailed => UNANSWERED)
      .then((answered) => {
        out.current = false;
        const unanswered = { kind: STANDING.ASKING, box, sending: SENDING.UNANSWERED } as const;

        if ("failure" in answered) {
          buzz(BUZZ.ERROR);
          setAfterPress(failedStanding(answered, unanswered));

          return;
        }

        buzz(BUZZ.SUCCESS);

        if (pressed === ANSWER.DENY) {
          setAfterPress({ kind: STANDING.DENIED, box });

          return;
        }

        setAfterPress({ kind: STANDING.CONNECTED, box });

        if (standing.current && navigation.isFocused()) router.replace(SETTINGS_ROUTE.MACHINES);
      });
  };

  switch (now.kind) {
    case STANDING.ASKING:
    case STANDING.CONNECTED:
      return (
        <Ask
          code={code}
          box={now.box}
          sending={now.kind === STANDING.ASKING ? now.sending : undefined}
          connected={now.kind === STANDING.CONNECTED}
          onAnswer={(pressed) => answer(now.box, pressed)}
        />
      );
    case STANDING.DENIED:
      return (
        <>
          <Stack.Screen options={SETTLED_OPTIONS} />
          <Screen ground={SCREEN_GROUND.GROUPED}>
            <EmptyState
              title={hostDeniedTitle(now.box)}
              description={HOST_CONNECT_WORDS.DENIED}
              symbol={PAIRING_SYMBOL}
            />
          </Screen>
        </>
      );
    case STANDING.REFUSED:
      return <Refused refusal={now.refusal} />;
    default:
      return (
        <>
          <Stack.Screen options={SETTLED_OPTIONS} />
          <Screen ground={SCREEN_GROUND.GROUPED}>
            {now.kind === STANDING.UNREAD ? (
              <EmptyState
                title={HOST_CONNECT_WORDS.UNREAD}
                symbol={GLYPH.FAILED}
                readFailed
                retry={() => void pairing.refetch()}
              />
            ) : (
              <EmptyState title={HOST_CONNECT_WORDS.READING} symbol={PAIRING_SYMBOL} loading />
            )}
          </Screen>
        </>
      );
  }
}

function Ask({
  code,
  box,
  sending,
  connected,
  onAnswer,
}: {
  readonly code: string;
  readonly box: HostPairingAnswer;
  readonly sending: Sending | undefined;
  readonly connected: boolean;
  readonly onAnswer: (answer: Answer) => void;
}) {
  const navigation = useNavigation();
  const inFlight = sending === SENDING.CONNECT || sending === SENDING.DENY;
  const settled = inFlight || connected;
  useEffect(() => {
    const sheet = navigation.getParent();

    if (!inFlight || sheet === undefined) return undefined;
    sheet.setOptions({ gestureEnabled: false });

    return () => sheet.setOptions({ gestureEnabled: true });
  }, [navigation, inFlight]);

  return (
    <>
      <Stack.Screen
        options={{
          title: hostConnectQuestion(box),
          headerBackVisible: !inFlight,
          gestureEnabled: !inFlight,
        }}
      />
      <Screen ground={SCREEN_GROUND.GROUPED}>
        <SettingsForm>
          <ListSection footer={HOST_CONNECT_WORDS.MATCH}>
            <NoteRow
              symbol={PLATFORM_SYMBOL[box.platform]}
              words={hostShownName(box)}
              line={hostBoxFacts(box)}
            />
          </ListSection>
          <ListSection footer={hostCodeExpiryText(box.expiresAt)}>
            <CodeRow code={shownHostUserCode(code)} testId={TEST_IDS.CODE} />
          </ListSection>
          <ListSection
            footer={sending === SENDING.UNANSWERED ? HOST_CONNECT_WORDS.UNANSWERED : undefined}
          >
            <ActionRow
              label={
                sending === SENDING.CONNECT
                  ? HOST_CONNECT_WORDS.CONNECTING
                  : HOST_CONNECT_WORDS.CONNECT
              }
              disabled={settled}
              onPress={() => onAnswer(ANSWER.CONNECT)}
            />
            <ActionRow
              label={
                sending === SENDING.DENY ? HOST_CONNECT_WORDS.DENYING : HOST_CONNECT_WORDS.DENY
              }
              disabled={settled}
              onPress={() => onAnswer(ANSWER.DENY)}
            />
          </ListSection>
        </SettingsForm>
      </Screen>
    </>
  );
}
