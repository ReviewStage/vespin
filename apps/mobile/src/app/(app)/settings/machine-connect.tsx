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
  failedStanding,
  PAIRING_ANSWER,
  PAIRING_SENDING,
  PAIRING_STANDING,
  PAIRING_UNANSWERED,
  type PairingAnswer,
  type PairingSending,
  type PairingStanding,
  readStanding,
} from "@repo/features/host-pairing-standing";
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
  BUTTON_LOOK,
  BUTTON_SIZE,
  BUZZ,
  Button,
  ButtonsRow,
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
import { useQuery } from "@tanstack/react-query";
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

const NOT_FOUND: HostPairingFailed = { failure: HOST_PAIRING_CALL_FAILURE.NOT_FOUND };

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

  const [afterPress, setAfterPress] = useState<PairingStanding | undefined>(undefined);
  const out = useRef(false);
  const now = afterPress ?? readStanding(pairing);

  const answer = (box: HostPairingAnswer, pressed: PairingAnswer) => {
    if (out.current) return;
    out.current = true;
    setAfterPress({ kind: PAIRING_STANDING.ASKING, box, sending: pressed });

    const sent =
      pressed === PAIRING_ANSWER.CONNECT
        ? acts[ACT_KIND.HOSTS_PAIRING_APPROVE]({ code })
        : acts[ACT_KIND.HOSTS_PAIRING_DENY]({ code });

    void sent
      .catch((): HostPairingFailed => PAIRING_UNANSWERED)
      .then((answered) => {
        out.current = false;

        const unanswered = {
          kind: PAIRING_STANDING.ASKING,
          box,
          sending: PAIRING_SENDING.UNANSWERED,
        } as const;

        if ("failure" in answered) {
          buzz(BUZZ.ERROR);
          setAfterPress(failedStanding(answered, unanswered));

          return;
        }

        buzz(BUZZ.SUCCESS);

        if (pressed === PAIRING_ANSWER.DENY) {
          setAfterPress({ kind: PAIRING_STANDING.DENIED, box });

          return;
        }

        setAfterPress({ kind: PAIRING_STANDING.CONNECTED, box });

        if (standing.current && navigation.isFocused()) router.dismissTo(SETTINGS_ROUTE.MACHINES);
      });
  };

  switch (now.kind) {
    case PAIRING_STANDING.ASKING:
    case PAIRING_STANDING.CONNECTED:
      return (
        <Ask
          code={code}
          box={now.box}
          sending={now.kind === PAIRING_STANDING.ASKING ? now.sending : undefined}
          connected={now.kind === PAIRING_STANDING.CONNECTED}
          onAnswer={(pressed) => answer(now.box, pressed)}
        />
      );
    case PAIRING_STANDING.DENIED:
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
    case PAIRING_STANDING.REFUSED:
      return <Refused refusal={now.refusal} />;
    default:
      return (
        <>
          <Stack.Screen options={SETTLED_OPTIONS} />
          <Screen ground={SCREEN_GROUND.GROUPED}>
            {now.kind === PAIRING_STANDING.UNREAD ? (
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
  readonly sending: PairingSending | undefined;
  readonly connected: boolean;
  readonly onAnswer: (answer: PairingAnswer) => void;
}) {
  const navigation = useNavigation();
  const inFlight = sending === PAIRING_SENDING.CONNECT || sending === PAIRING_SENDING.DENY;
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
              symbol={box.platform === undefined ? GLYPH.HOST : PLATFORM_SYMBOL[box.platform]}
              words={hostShownName(box)}
              line={hostBoxFacts(box)}
            />
          </ListSection>
          <ListSection footer={hostCodeExpiryText(box.expiresAt)}>
            <CodeRow code={shownHostUserCode(code)} testId={TEST_IDS.CODE} />
          </ListSection>
          <ListSection
            footer={
              sending === PAIRING_SENDING.UNANSWERED ? HOST_CONNECT_WORDS.UNANSWERED : undefined
            }
          >
            <ButtonsRow>
              <Button
                label={
                  sending === PAIRING_SENDING.CONNECT
                    ? HOST_CONNECT_WORDS.CONNECTING
                    : HOST_CONNECT_WORDS.CONNECT
                }
                size={BUTTON_SIZE.LARGE}
                wide
                disabled={settled}
                onPress={() => onAnswer(PAIRING_ANSWER.CONNECT)}
              />
              <Button
                label={
                  sending === PAIRING_SENDING.DENY
                    ? HOST_CONNECT_WORDS.DENYING
                    : HOST_CONNECT_WORDS.DENY
                }
                look={BUTTON_LOOK.BORDERED}
                size={BUTTON_SIZE.LARGE}
                destructive
                wide
                disabled={settled}
                onPress={() => onAnswer(PAIRING_ANSWER.DENY)}
              />
            </ButtonsRow>
          </ListSection>
        </SettingsForm>
      </Screen>
    </>
  );
}
