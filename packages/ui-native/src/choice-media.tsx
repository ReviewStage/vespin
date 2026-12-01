// choice-media.tsx -- what one option of a decide ask carries, under its row on the choice card: every picture, recording, sound clip, page, and address as an equal tile with its caption, in React Native views SwiftUI hosts.

import { Predicate } from "effect";
import { SymbolView } from "expo-symbols";
import { StyleSheet, View } from "react-native";
import { useAccessibilitySize } from "./accessibility.js";
import { AudioClip } from "./audio-clip.js";
import { GLYPH, type Glyph, glyphSymbol } from "./glyph.js";
import { Picture } from "./markdown.js";
import { NativeText as Text } from "./native-text.js";
import type { PictureRef } from "./picture-source.js";
import { Press } from "./press.js";
import { useColors } from "./tokens/colors.js";
import { MARK_SIZE, RADIUS, SPACE } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";
import { Video } from "./video.js";

/** What a piece of an option's media is drawn as: a picture, a recording in the system's player, a sound clip in its strip, a page the agent showed, or a live address. */
export const CHOICE_MEDIA = {
  PICTURE: "picture",
  VIDEO: "video",
  AUDIO: "audio",
  PAGE: "page",
  LINK: "link",
} as const;

export type ChoiceMediaKind = (typeof CHOICE_MEDIA)[keyof typeof CHOICE_MEDIA];

/** One piece of an option's media: what it is, its caption, the file it is drawn from where it is one, and what opens it where it is a page or an address. */
export type ChoiceMedia = {
  readonly kind: ChoiceMediaKind;
  /** Its caption, a page's title, or an address's words, under its tile. */
  readonly title: string;
  /** The caption its agent gave it, which a picture's viewer stands over its foot; none where it gave none, as `title` then names its kind. */
  readonly caption?: string | undefined;
  /** What a picture, a recording, or a sound clip is drawn from: a file, or a picture or a recording kept by its id that it reads where it is drawn (`PictureByIdProvider`); none while its bytes are on their way, and `null` where they could not be read. */
  readonly source?: PictureRef | null | undefined;
  /** Reads a picture, a recording, or a sound clip whose bytes could not be read again. */
  readonly onRetry?: (() => void) | undefined;
  /** Opens a page or an address, or a recording the system's player cannot read. */
  readonly onOpen?: (() => void) | undefined;
};

/** Every tile's shape, a window's, as the panel's thumbs are: 16 by 10. */
const TILE_ASPECT = 16 / 10;

/** The glyph a page's or an address's tile stands as, the panel's own, since neither has a picture of its own here. */
const TILE_SYMBOL: Partial<Record<ChoiceMediaKind, Glyph>> = {
  [CHOICE_MEDIA.PAGE]: GLYPH.PAGE,
  [CHOICE_MEDIA.LINK]: GLYPH.OPEN_EXTERNALLY,
};

/** What a page's tile is heard to do, since it opens in the app rather than Safari. */
const OPENS_PAGE = "Opens the page";

/** The word a page's and an address's tile is named by, before its caption. */
const TILE_WORD: Partial<Record<ChoiceMediaKind, string>> = {
  [CHOICE_MEDIA.PAGE]: "Page",
  [CHOICE_MEDIA.LINK]: "Link",
};

const styles = StyleSheet.create({
  tiles: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: SPACE.ROW,
    paddingHorizontal: SPACE.EDGE - 2,
    paddingBottom: SPACE.ROW,
  },
  tile: { width: "48%", gap: SPACE.TIGHT },
  // Note that at an accessibility size a tile takes the row's width, one to a row, so its picture and caption stay legible.
  wholeTile: { width: "100%", gap: SPACE.TIGHT },
  symbol: {
    width: "100%",
    aspectRatio: TILE_ASPECT,
    borderRadius: RADIUS.TILE,
    alignItems: "center",
    justifyContent: "center",
  },
});

/** A page's or an address's tile: its symbol on the well, opening it on a press. */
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

/** One piece as its tile: a picture opening full screen, a recording in the system's player, a sound clip in its strip, or a page's or an address's symbol, its caption under it. */
function ChoiceMediaTile({ piece }: { readonly piece: ChoiceMedia }) {
  const colors = useColors();
  const large = useAccessibilitySize();

  return (
    // Note that a sound clip's strip takes the row's width, since half of a phone's leaves its bar no room beside its time.
    <View style={large || piece.kind === CHOICE_MEDIA.AUDIO ? styles.wholeTile : styles.tile}>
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

/**
 * An option's media, one tile each of one size, two to a row, or one at an
 * accessibility size with its whole caption, wrapping under: as the panel draws them, so a choice between designs reads the
 * same on a phone. A picture stands whole in its tile and opens full screen
 * on a press, as a message's does; a recording plays in the system's
 * player, full screen from its controls; a sound clip plays in its strip,
 * which stands no taller than it needs; a page and an address stand as
 * their symbol and open on a press. Each caption is one line, cut short
 * where it runs long, and each tile is heard by its whole caption.
 */
export function ChoiceMediaTiles({ media }: { readonly media: readonly ChoiceMedia[] }) {
  return (
    <View style={styles.tiles}>
      {/* Note that a tile is keyed by its place, because an option may carry the same page or address twice and its list never reorders. */}
      {media.map((piece, index) => (
        <ChoiceMediaTile key={index} piece={piece} />
      ))}
    </View>
  );
}
