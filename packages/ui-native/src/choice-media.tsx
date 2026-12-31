import type { RecordingMark } from "@repo/features/recording-wire";
import { Predicate } from "effect";
import { SymbolView } from "expo-symbols";
import { StyleSheet, View } from "react-native";
import { useAccessibilitySize } from "./accessibility.js";
import { AudioClip } from "./audio-clip.js";
import { GLYPH, type Glyph, glyphSymbol } from "./glyph.js";
import { PictureOriginProvider, usePictureOrigin } from "./held-menu.js";
import { NativeText as Text } from "./native-text.js";
import { Picture } from "./picture.js";
import type { PictureRef } from "./picture-source.js";
import { OwnPresses, Press } from "./press.js";
import { useColors } from "./tokens/colors.js";
import { MARK_SIZE, RADIUS_OFF_GRID, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";
import { Video } from "./video.js";

export const CHOICE_MEDIA = {
  PICTURE: "picture",
  VIDEO: "video",
  AUDIO: "audio",
  PAGE: "page",
  LINK: "link",
} as const;

export type ChoiceMediaKind = (typeof CHOICE_MEDIA)[keyof typeof CHOICE_MEDIA];

export type ChoiceMedia = {
  readonly kind: ChoiceMediaKind;
  readonly title: string;
  readonly caption?: string | undefined;
  readonly source?: PictureRef | null | undefined;
  readonly marks?: readonly RecordingMark[] | undefined;
  readonly onRetry?: (() => void) | undefined;
  readonly onOpen?: (() => void) | undefined;
};

const TILE_ASPECT = 16 / 10;

const TILE_SYMBOL: Partial<Record<ChoiceMediaKind, Glyph>> = {
  [CHOICE_MEDIA.PAGE]: GLYPH.PAGE,
  [CHOICE_MEDIA.LINK]: GLYPH.OPEN_EXTERNALLY,
};

const OPENS_PAGE = "Opens the page";

const TILE_WORD: Partial<Record<ChoiceMediaKind, string>> = {
  [CHOICE_MEDIA.PAGE]: "Page",
  [CHOICE_MEDIA.LINK]: "Link",
};

const styles = StyleSheet.create({
  tiles: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: SPACE_OFF_GRID.S2_5,
    paddingHorizontal: SPACE_OFF_GRID.S3_5,
    paddingBottom: SPACE_OFF_GRID.S2_5,
  },
  tile: { width: "48%", gap: SPACE.S1 },
  wholeTile: { width: "100%", gap: SPACE.S1 },
  symbol: {
    width: "100%",
    aspectRatio: TILE_ASPECT,
    borderRadius: RADIUS_OFF_GRID.TILE,
    alignItems: "center",
    justifyContent: "center",
  },
});

function SymbolTile({ piece }: { readonly piece: ChoiceMedia }) {
  const colors = useColors();
  const symbol = TILE_SYMBOL[piece.kind];

  if (symbol === undefined) return null;

  return (
    <Press
      onPress={() => piece.onOpen?.()}
      accessibilityRole={piece.kind === CHOICE_MEDIA.PAGE ? "button" : "link"}
      accessibilityLabel={`${TILE_WORD[piece.kind] ?? ""}: ${piece.title}`}
      {...(piece.kind === CHOICE_MEDIA.PAGE ? { accessibilityHint: OPENS_PAGE } : {})}
      style={[styles.symbol, { backgroundColor: colors.WELL }]}
    >
      <SymbolView name={glyphSymbol(symbol)} size={MARK_SIZE.LEAD} tintColor={colors.TEXT_MUTED} />
    </Press>
  );
}

function ChoiceMediaTile({ piece }: { readonly piece: ChoiceMedia }) {
  const colors = useColors();
  const large = useAccessibilitySize();

  return (
    <View style={large || piece.kind === CHOICE_MEDIA.AUDIO ? styles.wholeTile : styles.tile}>
      <OwnPresses>
        {piece.kind === CHOICE_MEDIA.PICTURE ? (
          <Picture
            source={piece.source}
            alt={piece.title}
            caption={piece.caption}
            tileAspect={TILE_ASPECT}
            onRetry={piece.onRetry}
          />
        ) : piece.kind === CHOICE_MEDIA.VIDEO ? (
          <Video
            source={piece.source}
            label={piece.title}
            caption={piece.caption}
            marks={piece.marks}
            onOpenElsewhere={piece.onOpen}
            tileAspect={TILE_ASPECT}
            onRetry={piece.onRetry}
          />
        ) : piece.kind === CHOICE_MEDIA.AUDIO ? (
          <AudioClip
            source={piece.source == null || Predicate.isString(piece.source) ? piece.source : null}
            label={piece.title}
            onRetry={piece.onRetry}
          />
        ) : (
          <SymbolTile piece={piece} />
        )}
      </OwnPresses>
      <Text
        numberOfLines={large ? undefined : 1}
        style={{ fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT_MUTED }}
        accessibilityElementsHidden
      >
        {piece.title}
      </Text>
    </View>
  );
}

export function ChoiceMediaTiles({
  option,
  media,
}: {
  readonly option: string;
  readonly media: readonly ChoiceMedia[];
}) {
  const outer = usePictureOrigin();

  return (
    <PictureOriginProvider origin={{ ...outer, by: option }}>
      <View style={styles.tiles} testID="choice-media">
        {media.map((piece, index) => (
          <ChoiceMediaTile key={index} piece={piece} />
        ))}
      </View>
    </PictureOriginProvider>
  );
}
