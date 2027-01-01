import { ScrollView, StyleSheet, View } from "react-native";
import type { MediaSize } from "./media-frame.js";
import { tileHeard } from "./media-run-model.js";
import { Picture } from "./picture.js";
import type { PictureRef } from "./picture-source.js";
import { ScrolledRowPress } from "./press.js";
import { useRecycledRow } from "./recycled-row.js";
import { LAYOUT_MARGIN, LAYOUT_SIZE, SPACE } from "./tokens/space.js";
import { Video } from "./video.js";

const UNNAMED = "Picture";

const styles = StyleSheet.create({
  strip: { alignSelf: "stretch", flexGrow: 0 },
  content: { flexGrow: 1 },
  tiles: { flexGrow: 1, flexDirection: "row", gap: SPACE.S2 },
  atEnd: { justifyContent: "flex-end" },
  tile: { width: LAYOUT_SIZE.MEDIA_TILE },
});

export type StripBleed = { readonly start: number; readonly end: number };

export const MESSAGE_BLEED: StripBleed = {
  start: LAYOUT_SIZE.MESSAGE.WORDS_INSET,
  end: LAYOUT_MARGIN.NARROW,
};

const NO_BLEED: StripBleed = { start: 0, end: 0 };

export type SetPicture = {
  readonly key: string;
  readonly source: PictureRef | null | undefined;
  readonly alt: string;
  readonly caption?: string | undefined;
  readonly size?: MediaSize | undefined;
  readonly video?: { readonly onOpenElsewhere?: (() => void) | undefined } | undefined;
  readonly onRetry?: (() => void) | undefined;
};

function nameOf(picture: SetPicture): string {
  return picture.alt === "" ? UNNAMED : picture.alt;
}

function captionOf(picture: SetPicture): string | undefined {
  return picture.caption === "" ? undefined : picture.caption;
}

function SetMedia({
  picture,
  heardAs,
}: {
  readonly picture: SetPicture;
  readonly heardAs?: string | undefined;
}) {
  const tileAspect = heardAs === undefined ? undefined : 1;

  if (picture.video !== undefined) {
    return (
      <Video
        source={picture.source}
        label={picture.alt}
        caption={captionOf(picture)}
        onOpenElsewhere={picture.video.onOpenElsewhere}
        onRetry={picture.onRetry}
        tileAspect={tileAspect}
        heardAs={heardAs}
      />
    );
  }

  return (
    <Picture
      source={picture.source}
      alt={picture.alt}
      caption={picture.caption}
      size={picture.size}
      onRetry={picture.onRetry}
      tileAspect={tileAspect}
      fill={heardAs !== undefined}
      heardAs={heardAs}
    />
  );
}

export function PictureSet({
  pictures,
  atEnd = false,
  bleed = NO_BLEED,
}: {
  readonly pictures: readonly SetPicture[];
  readonly atEnd?: boolean | undefined;
  readonly bleed?: StripBleed | undefined;
}) {
  const row = useRecycledRow();
  const [first] = pictures;

  if (first === undefined) return null;

  if (pictures.length === 1) return <SetMedia key={first.key} picture={first} />;

  return (
    <ScrollView
      key={`${row ?? ""} ${first.key}`}
      horizontal
      alwaysBounceHorizontal={false}
      showsHorizontalScrollIndicator={false}
      style={[styles.strip, { marginStart: -bleed.start, marginEnd: -bleed.end }]}
      contentContainerStyle={styles.content}
      testID="media-strip"
    >
      <ScrolledRowPress
        style={[
          styles.tiles,
          { paddingStart: bleed.start, paddingEnd: bleed.end },
          atEnd ? styles.atEnd : null,
        ]}
      >
        {pictures.map((picture) => (
          <View key={picture.key} style={styles.tile}>
            <SetMedia picture={picture} heardAs={tileHeard(nameOf(picture), captionOf(picture))} />
          </View>
        ))}
      </ScrolledRowPress>
    </ScrollView>
  );
}
