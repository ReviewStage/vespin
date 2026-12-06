import { StyleSheet, View } from "react-native";
import { Picture } from "./markdown.js";
import { MEDIA_BOUNDS, type MediaSize } from "./media-frame.js";
import type { PictureRef } from "./picture-source.js";
import { SPACE } from "./tokens/space.js";

const TILE_GAP = SPACE.TIGHT;

const TILE_SIDE = (MEDIA_BOUNDS.WIDTH - TILE_GAP) / 2;

const styles = StyleSheet.create({
  set: { flexDirection: "row", flexWrap: "wrap", gap: TILE_GAP, maxWidth: MEDIA_BOUNDS.WIDTH },
  tile: { width: TILE_SIDE },
  atEnd: { justifyContent: "flex-end" },
});

export type SetPicture = {
  readonly key: string;
  readonly source: PictureRef | null | undefined;
  readonly alt: string;
  readonly size?: MediaSize | undefined;
  readonly onRetry?: (() => void) | undefined;
};

export function PictureSet({
  pictures,
  atEnd = false,
}: {
  readonly pictures: readonly SetPicture[];
  readonly atEnd?: boolean | undefined;
}) {
  const [only] = pictures;

  if (only === undefined) return null;

  if (pictures.length === 1) {
    return (
      <Picture
        key={only.key}
        source={only.source}
        alt={only.alt}
        size={only.size}
        onRetry={only.onRetry}
      />
    );
  }

  return (
    <View style={[styles.set, atEnd ? styles.atEnd : null]}>
      {pictures.map((picture) => (
        <View key={picture.key} style={styles.tile}>
          <Picture
            source={picture.source}
            alt={picture.alt}
            onRetry={picture.onRetry}
            tileAspect={1}
            fill
          />
        </View>
      ))}
    </View>
  );
}
