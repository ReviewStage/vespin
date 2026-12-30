// PROTOTYPE ONLY: per-manager chat backgrounds. Not for merge.
import { useReduceTransparency, WALLPAPER_MUTED_INK } from "@repo/ui-native";
import { Image } from "expo-image";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import PHOTO from "./photo-soft.jpg";
import {
  AURORA_BLOBS,
  AURORA_GROUND,
  type Blob,
  FIXTURE_PHOTO,
  scrimFor,
  WALLPAPER,
  type Wallpaper,
  washBlobs,
} from "./wallpaper-model.js";

const READABLE = 4.5;

const styles = StyleSheet.create({
  fill: { ...StyleSheet.absoluteFill, overflow: "hidden" },
  whole: { ...StyleSheet.absoluteFill },
});

function Blobs({ blobs }: { readonly blobs: readonly Blob[] }) {
  const { width, height } = useWindowDimensions();

  return blobs.map((blob, at) => (
    <View
      key={`${at}`}
      style={{
        position: "absolute",
        left: blob.left * width,
        top: blob.top * height,
        width: blob.width * width,
        height: blob.height * height,
        transform: [{ rotate: `${blob.turn}deg` }],
        backgroundImage: blob.image,
      }}
    />
  ));
}

export function ChatWallpaper({
  wallpaper,
  fill,
}: {
  readonly wallpaper: Wallpaper;
  readonly fill: string;
}) {
  const opaque = useReduceTransparency();

  if (opaque) return null;

  return (
    <View style={styles.fill} pointerEvents="none" accessibilityElementsHidden>
      {wallpaper === WALLPAPER.WASH ? <Blobs blobs={washBlobs(fill)} /> : null}
      {wallpaper === WALLPAPER.AURORA ? (
        <View style={[styles.whole, { backgroundImage: AURORA_GROUND }]}>
          <Blobs blobs={AURORA_BLOBS} />
        </View>
      ) : null}
      {wallpaper === WALLPAPER.PHOTO ? (
        <>
          <Image source={PHOTO} style={styles.whole} contentFit="cover" />
          <View
            style={[
              styles.whole,
              {
                backgroundColor: "#000000",
                opacity: scrimFor(FIXTURE_PHOTO, WALLPAPER_MUTED_INK, READABLE),
              },
            ]}
          />
        </>
      ) : null}
    </View>
  );
}
