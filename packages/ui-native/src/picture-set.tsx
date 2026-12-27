import { type ComponentRef, useRef } from "react";
import { StyleSheet, View } from "react-native";
import { type ThumbnailRef, useMediaView, usePictureView } from "./held-menu.js";
import { MEDIA_BOUNDS, type MediaSize } from "./media-frame.js";
import { gridRows, mediaGrid, tileHeard } from "./media-grid-model.js";
import type { GridTile } from "./more-veil.js";
import { Picture } from "./picture.js";
import { type PictureRef, pictureUri, usePictureRef } from "./picture-source.js";
import { SPACE } from "./tokens/space.js";
import { useViewedVideo, Video } from "./video.js";

const TILE_GAP = SPACE.S1;

const TILE_SIDE = (MEDIA_BOUNDS.WIDTH - TILE_GAP) / 2;

const UNNAMED = "Picture";

const styles = StyleSheet.create({
  set: { maxWidth: MEDIA_BOUNDS.WIDTH, gap: TILE_GAP },
  row: { flexDirection: "row", gap: TILE_GAP },
  tile: { flexBasis: TILE_SIDE, flexGrow: 0, flexShrink: 1 },
});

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
  tile,
}: {
  readonly picture: SetPicture;
  readonly tile?: GridTile | undefined;
}) {
  const tileAspect = tile === undefined ? undefined : 1;

  if (picture.video !== undefined) {
    return (
      <Video
        source={picture.source}
        label={picture.alt}
        caption={captionOf(picture)}
        onOpenElsewhere={picture.video.onOpenElsewhere}
        onRetry={picture.onRetry}
        tileAspect={tileAspect}
        tile={tile}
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
      fill={tile !== undefined}
      tile={tile}
    />
  );
}

type BehindProps = {
  readonly picture: SetPicture;
  readonly under: ThumbnailRef;
  readonly behind: number;
};

function PictureBehind({ picture, under, behind }: BehindProps) {
  const source = usePictureRef(picture.source);
  const uri = source == null ? source : pictureUri(source);
  usePictureView(uri, nameOf(picture), under, captionOf(picture), behind);

  return null;
}

function VideoBehind({ picture, under, behind }: BehindProps) {
  const viewed = useViewedVideo(usePictureRef(picture.source));
  useMediaView(viewed, picture.alt, under, captionOf(picture), behind);

  return null;
}

export function PictureSet({
  pictures,
  atEnd = false,
}: {
  readonly pictures: readonly SetPicture[];
  readonly atEnd?: boolean | undefined;
}) {
  const last = useRef<ComponentRef<typeof View>>(null);
  const [only] = pictures;

  if (only === undefined) return null;

  if (pictures.length === 1) return <SetMedia key={only.key} picture={only} />;

  const { tiles, behind } = mediaGrid(pictures);

  return (
    <View style={styles.set}>
      {gridRows(tiles).map((row) => {
        const spare = row.length === 1 ? <View style={styles.tile} /> : null;

        return (
          <View key={row[0]?.key} style={styles.row}>
            {atEnd ? spare : null}
            {row.map((picture) => {
              const ends = picture === tiles.at(-1);
              const more = ends ? behind.length : 0;

              return (
                <View
                  key={picture.key}
                  ref={ends ? last : undefined}
                  collapsable={false}
                  style={styles.tile}
                >
                  <SetMedia
                    picture={picture}
                    tile={{ heard: tileHeard(nameOf(picture), captionOf(picture), more), more }}
                  />
                </View>
              );
            })}
            {atEnd ? null : spare}
          </View>
        );
      })}
      {behind.map((picture, index) => {
        const Behind = picture.video === undefined ? PictureBehind : VideoBehind;

        return <Behind key={picture.key} picture={picture} under={last} behind={index + 1} />;
      })}
    </View>
  );
}
