import { useEffect, useMemo, useState } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { AskActs, OpenAskCard } from "./ask-card.js";
import { AppIconAskProvider, ChipMarkProvider } from "./chip-mark.js";
import { ChipNamesProvider } from "./chip-names.js";
import { ChipPullRequestsProvider } from "./chip-pull-requests.js";
import { GLYPH } from "./glyph.js";
import { LinkStandingsProvider } from "./link-standings.js";
import { PictureByIdProvider, PictureEventsProvider } from "./picture-source.js";
import { RowHost } from "./row-host.js";
import { type RowDrawing, TRANSCRIPT_LOOK, TranscriptRow } from "./transcript.js";
import { WARM_ASK_ROW, WARM_FACE, warmupItems } from "./transcript-warmup-model.js";

const FRAMES_DRAWN = 2;

const styles = StyleSheet.create({
  away: { position: "absolute", top: 0, right: "100%", opacity: 0 },
});

const nothing = () => undefined;

const NO_PICTURE_EVENTS = { shown: nothing, failed: nothing };

const WARM_ACTS = [
  { label: "Merge", symbol: GLYPH.CHECK },
  { label: "Not yet", symbol: GLYPH.CLOSE, quiet: true },
] as const;

function warmAsk(messageId: string) {
  if (messageId !== WARM_ASK_ROW) return undefined;

  return (
    <RowHost>
      <OpenAskCard glyph={GLYPH.DECIDE} title="Merge it now?" onOpen={nothing} note={undefined}>
        <AskActs acts={WARM_ACTS} />
      </OpenAskCard>
    </RowHost>
  );
}

function warmDrawing(column: number): RowDrawing {
  return {
    repository: null,
    column,
    onOpenLink: nothing,
    onToggle: nothing,
    onOpenPage: nothing,
    mediaSource: nothing,
    onOpenAddress: nothing,
    look: TRANSCRIPT_LOOK.CHANNEL,
    channel: { manager: WARM_FACE, picture: undefined },
    chatAsk: warmAsk,
  };
}

export function TranscriptWarmup({ onDone }: { readonly onDone: () => void }) {
  const { width } = useWindowDimensions();
  const items = useMemo(warmupItems, []);
  const drawing = useMemo(() => warmDrawing(width), [width]);
  const [laid, setLaid] = useState(false);

  useEffect(() => {
    if (!laid) return undefined;
    let left = FRAMES_DRAWN;
    let frame = 0;

    const next = () => {
      left -= 1;

      if (left <= 0) {
        onDone();

        return;
      }

      frame = requestAnimationFrame(next);
    };

    frame = requestAnimationFrame(next);

    return () => cancelAnimationFrame(frame);
  }, [laid, onDone]);

  return (
    <View
      style={[styles.away, { width }]}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      onLayout={() => setLaid(true)}
    >
      <ChipMarkProvider markOf={nothing}>
        <ChipNamesProvider useNames={() => ({ names: undefined, foundTaskId: undefined })}>
          <AppIconAskProvider useAsked={nothing}>
            <LinkStandingsProvider useStandings={() => nothing}>
              <ChipPullRequestsProvider pullRequestOf={nothing}>
                <PictureByIdProvider use={nothing}>
                  <PictureEventsProvider events={NO_PICTURE_EVENTS}>
                    {items.map((item, index) => (
                      <TranscriptRow key={index} item={item} drawing={drawing} />
                    ))}
                  </PictureEventsProvider>
                </PictureByIdProvider>
              </ChipPullRequestsProvider>
            </LinkStandingsProvider>
          </AppIconAskProvider>
        </ChipNamesProvider>
      </ChipMarkProvider>
    </View>
  );
}
