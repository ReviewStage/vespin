import { MEDIA_READ_WORDS } from "@repo/features/media-read-words";
import { type ComponentRef, useRef } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { HeldMenu, useKeptActs, useLeadActs, usePictureView } from "./held-menu.js";
import { KEPT_KIND, type Kept } from "./keep-model.js";
import { MediaBox } from "./media-box.js";
import { MediaFailed } from "./media-failed.js";
import { type MediaBounds, type MediaSize, mediaFrame } from "./media-frame.js";
import { type GridTile, MoreVeil } from "./more-veil.js";
import {
  LoaderImage,
  PICTURE_FIT,
  type PictureRef,
  pictureUri,
  usePictureRef,
} from "./picture-source.js";
import { Press } from "./press.js";
import { useRecycledRowState } from "./recycled-row.js";
import { useColors } from "./tokens/colors.js";
import { RADIUS_OFF_GRID } from "./tokens/space.js";

const styles = StyleSheet.create({
  picture: { width: "100%", borderRadius: RADIUS_OFF_GRID.BLOCK },
  pending: { alignItems: "center", justifyContent: "center" },
});

export function unreadWords(alt: string): string {
  return MEDIA_READ_WORDS.UNLOADED(alt.trim() === "" ? "this picture" : alt);
}

type PictureProps = {
  readonly source: PictureRef | null | undefined;
  readonly alt: string;
  readonly caption?: string | undefined;
  readonly tileAspect?: number | undefined;
  readonly onRetry?: (() => void) | undefined;
  readonly fill?: boolean | undefined;
  readonly size?: MediaSize | undefined;
  readonly bounds?: MediaBounds | undefined;
  readonly tile?: GridTile | undefined;
};

export function Picture({
  source: ref,
  alt,
  caption,
  tileAspect,
  onRetry,
  fill = false,
  size,
  bounds,
  tile,
}: PictureProps) {
  const colors = useColors();
  const source = usePictureRef(ref);
  const heard = alt === "" ? "Picture" : alt;

  const uri = source == null ? source : pictureUri(source);

  const [natural, setNatural] = useRecycledRowState<MediaSize | undefined>(undefined, [uri]);

  const kept: Kept | undefined =
    uri == null ? undefined : { kind: KEPT_KIND.PICTURE, source: uri, name: heard };

  const acts = useKeptActs(kept);
  const lead = useLeadActs();
  const drawn = useRef<ComponentRef<typeof View>>(null);
  const show = usePictureView(uri, heard, drawn, caption === "" ? undefined : caption);

  const known = source === null ? undefined : (size ?? natural);
  const frame = tileAspect === undefined ? mediaFrame(known, bounds) : undefined;

  const well = [
    styles.picture,
    { aspectRatio: tileAspect ?? frame?.aspectRatio, backgroundColor: colors.WELL },
  ];

  if (source === undefined) {
    return (
      <MediaBox frame={frame}>
        <View style={[well, styles.pending]} accessible accessibilityLabel={tile?.heard ?? heard}>
          <ActivityIndicator color={colors.TEXT_MUTED} />
          <MoreVeil more={tile?.more} />
        </View>
      </MediaBox>
    );
  }

  if (source === null) {
    return (
      <MediaBox frame={frame}>
        <HeldMenu acts={lead}>
          <MediaFailed
            line={MEDIA_READ_WORDS.PICTURE_FAILED}
            heard={unreadWords(alt)}
            onRetry={onRetry}
            style={well}
          />
        </HeldMenu>
      </MediaBox>
    );
  }

  return (
    <MediaBox frame={frame}>
      <HeldMenu acts={acts}>
        <Press
          onPress={show}
          disabled={source == null}
          accessibilityRole="imagebutton"
          accessibilityLabel={tile?.heard ?? heard}
          accessibilityHint="Opens full screen"
          testID="markdown-picture"
        >
          <LoaderImage
            drawn={drawn}
            source={source}
            fit={fill ? PICTURE_FIT.COVER : PICTURE_FIT.CONTAIN}
            onSize={(width, height) => {
              if (width > 0 && height > 0) setNatural({ width, height });
            }}
            style={well}
          />
          <MoreVeil more={tile?.more} />
        </Press>
      </HeldMenu>
    </MediaBox>
  );
}
