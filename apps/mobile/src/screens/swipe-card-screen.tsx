import {
  BUTTON_LOOK,
  BUTTON_SIZE,
  Button,
  ChoiceList,
  GLYPH,
  InlineHost,
  Markdown,
  RADIUS_OFF_GRID,
  SPACE,
  SWIPE_SIDE,
  SwipeCard,
  type SwipeCardHandle,
  type SwipeSide,
  type SwipeWay,
  useColors,
} from "@repo/ui-native";
import { useRef, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useOpenLink } from "../open-link.js";

const SPEAKERS = ["**Dean Stratakos**", "**Release manager**", "**Build teammate invitations**"];

const LINES = [
  "Get the invitations work ready to ship this week.",
  "Invites and the digest are merged and CI is green on `main`.",
  "The rounding fix is still in review; it touches the ledger export.",
  "The description says only admins can withdraw, but the API lets the inviter too.",
  "I ran the migration against a copy of staging and it took 41 seconds.",
];

const TABLE = [
  "| Amount | Half up | Half even | Bank | Invoice line | Ledger total |",
  "| --- | --- | --- | --- | --- | --- |",
  "| 0.125 | 0.13 | 0.12 | 0.12 | 0.13 | 0.12 |",
  "| 2.675 | 2.68 | 2.68 | 2.68 | 2.68 | 2.68 |",
].join("\n");

const THREAD_LENGTH = 40;

const OPTIONS = [
  { label: "Cut it now", detail: "Ship what is merged today." },
  { label: "Wait for the fix", detail: "Hold until the rounding fix lands." },
] as const;

const RECOMMENDED = [OPTIONS[0].label];

const THREAD = Array.from(
  { length: THREAD_LENGTH },
  (_, index) =>
    `${SPEAKERS[index % SPEAKERS.length]} · ${index + 1}\n\n${LINES[index % LINES.length]}`,
);

const WORDS = {
  SEND: "Send",
  SEND_DETAIL: "Cut it now",
  SKIP: "Skip",
  SKIP_DETAIL: "for now",
  BLOCKED: "Pick an",
  BLOCKED_DETAIL: "answer first",
  UNDO: "Undo",
  BLOCK: "Block Send",
  UNBLOCK: "Allow Send",
  ASK: "Cut the release?",
  RESTING: "Swipe the card",
  PICKED: "Picked",
  UNPICKED: "Picked none",
} as const;

const styles = StyleSheet.create({
  page: { flex: 1, paddingHorizontal: SPACE.S3, gap: SPACE.S3 },
  card: { flex: 1 },
  body: { flex: 1, borderRadius: RADIUS_OFF_GRID.CARD, overflow: "hidden" },
  thread: { padding: SPACE.S4, gap: SPACE.S4 },
  options: { padding: SPACE.S2 },
  acts: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.S2, justifyContent: "center" },
});

function told(event: string, side: SwipeSide, detail: string): string {
  return `${event} ${side} ${detail}`;
}

export function SwipeCardScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const openLink = useOpenLink();
  const card = useRef<SwipeCardHandle>(null);
  const [blocked, setBlocked] = useState(false);
  const [status, setStatus] = useState<string>(WORDS.RESTING);
  const [picked, setPicked] = useState<readonly string[]>([]);

  const committed = (side: SwipeSide, by: SwipeWay) => setStatus(told("Committed", side, by));

  const canceled = (side: SwipeSide, wasBlocked: boolean) =>
    setStatus(told("Canceled", side, wasBlocked ? "blocked" : "short"));

  const gone = (side: SwipeSide) => setStatus(told("Gone", side, "off"));

  const undo = async () =>
    setStatus((await card.current?.bringBack()) ? "Back" : "Nothing to undo");

  const press = async (side: SwipeSide) => {
    if (!(await card.current?.commit(side))) setStatus(told("Refused", side, "press"));
  };

  return (
    <View
      style={[
        styles.page,
        { backgroundColor: colors.GROUND, paddingTop: insets.top, paddingBottom: insets.bottom },
      ]}
    >
      <Text style={{ color: colors.TEXT_MUTED, textAlign: "center" }} testID="swipe-card-status">
        {status}
      </Text>
      <Text style={{ color: colors.TEXT_MUTED, textAlign: "center" }} testID="swipe-card-picked">
        {picked.length === 0 ? WORDS.UNPICKED : `${WORDS.PICKED} ${picked.join(", ")}`}
      </Text>
      <SwipeCard
        ref={card}
        label={WORDS.ASK}
        right={{ title: WORDS.SEND, detail: WORDS.SEND_DETAIL, glyph: GLYPH.CHECK }}
        left={{ title: WORDS.SKIP, detail: WORDS.SKIP_DETAIL, glyph: GLYPH.SKIP }}
        rightBlocked={blocked ? { title: WORDS.BLOCKED, detail: WORDS.BLOCKED_DETAIL } : undefined}
        onCommit={committed}
        onCancel={canceled}
        onGone={gone}
        style={styles.card}
        testID="swipe-card"
      >
        <View style={[styles.body, { backgroundColor: colors.CARD }]}>
          <ScrollView contentContainerStyle={styles.thread} testID="swipe-card-thread">
            <Markdown words={TABLE} onOpenLink={openLink} />
            {THREAD.map((message) => (
              <Markdown key={message} words={message} onOpenLink={openLink} />
            ))}
            <Markdown words={`**${WORDS.ASK}**`} onOpenLink={openLink} />
          </ScrollView>
          <View style={styles.options}>
            <ChoiceList
              choices={OPTIONS}
              recommended={RECOMMENDED}
              picked={picked}
              onChange={setPicked}
              repository={null}
              onOpenLink={openLink}
            />
          </View>
        </View>
      </SwipeCard>
      <View style={styles.acts}>
        <InlineHost matchContents>
          <Button
            label={WORDS.SKIP}
            look={BUTTON_LOOK.BORDERED}
            size={BUTTON_SIZE.SMALL}
            onPress={() => void press(SWIPE_SIDE.LEFT)}
          />
        </InlineHost>
        <InlineHost matchContents>
          <Button
            label={WORDS.UNDO}
            look={BUTTON_LOOK.BORDERED}
            size={BUTTON_SIZE.SMALL}
            onPress={() => void undo()}
          />
        </InlineHost>
        <InlineHost matchContents>
          <Button
            label={blocked ? WORDS.UNBLOCK : WORDS.BLOCK}
            look={BUTTON_LOOK.BORDERED}
            size={BUTTON_SIZE.SMALL}
            onPress={() => setBlocked(!blocked)}
          />
        </InlineHost>
        <InlineHost matchContents>
          <Button
            label={WORDS.SEND}
            look={BUTTON_LOOK.BORDERED}
            size={BUTTON_SIZE.SMALL}
            onPress={() => void press(SWIPE_SIDE.RIGHT)}
          />
        </InlineHost>
      </View>
    </View>
  );
}
