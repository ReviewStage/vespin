import { MEDIA_READ_WORDS } from "@repo/features/media-read-words";
import { playheadText } from "@repo/features/time-format";
import { VERB } from "@repo/features/words";
import { Predicate } from "effect";
import { useEvent } from "expo";
import { SymbolView } from "expo-symbols";
import { useVideoPlayer, type VideoPlayer, type VideoSource, VideoView } from "expo-video";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { useAccessibilitySize } from "./accessibility.js";
import { GLYPH, glyphSymbol } from "./glyph.js";
import { HeldMenu, useKeptActs } from "./held-menu.js";
import { KEPT_KIND } from "./keep-model.js";
import { MediaBox } from "./media-box.js";
import { MediaFailed } from "./media-failed.js";
import { mediaFrame } from "./media-frame.js";
import { NativeText as Text } from "./native-text.js";
import {
  type PictureRef,
  type PictureSource,
  usePictureEvents,
  usePictureRef,
} from "./picture-source.js";
import { Press } from "./press.js";
import { BRAND_COLOR } from "./tokens/brand-colors.js";
import { useColors } from "./tokens/colors.js";
import { LAYOUT_SIZE, MARK_SIZE, RADIUS_OFF_GRID, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";

const CANNOT_PLAY = "This video can't play here.";

const VIDEO_PLAYER_ID = "video-player";

const OPENS_IN_BROWSER = "Opens the video in the browser";

const OPENS_FULL_SCREEN = "Opens the video full screen";

const styles = StyleSheet.create({
  frame: { width: "100%", borderRadius: RADIUS_OFF_GRID.BLOCK, overflow: "hidden" },
  unplayable: {
    alignItems: "center",
    justifyContent: "center",
    padding: SPACE_OFF_GRID.S2_5,
    gap: SPACE.S1,
  },
  playMark: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  grown: { aspectRatio: undefined, minHeight: LAYOUT_SIZE.MEDIA_LEAST_HEIGHT, overflow: "visible" },
});

function useVideoLength(player: VideoPlayer): number | undefined {
  const duration = useEvent(player, "sourceLoad")?.duration ?? player.duration;

  return duration > 0 ? duration : undefined;
}

function playerSource(source: PictureSource | null | undefined): VideoSource {
  if (source == null) return null;

  if (Predicate.isString(source)) return source;

  return { uri: source.uri, headers: { ...source.headers }, useCaching: true };
}

function useRefusedOnce(source: PictureSource | null | undefined, failed: boolean): void {
  const events = usePictureEvents();
  const told = useRef<string | undefined>(undefined);
  const address = source == null || Predicate.isString(source) ? undefined : source.uri;

  useEffect(() => {
    if (!failed || address === undefined || told.current === address) return;
    told.current = address;
    events?.failed(address);
  }, [address, events, failed]);
}

type VideoProps = {
  readonly source: PictureRef | null | undefined;
  readonly label: string;
  readonly onOpenElsewhere?: (() => void) | undefined;
  readonly tileAspect?: number | undefined;
  readonly onRetry?: (() => void) | undefined;
};

export function Video({ source: ref, label, onOpenElsewhere, tileAspect, onRetry }: VideoProps) {
  const colors = useColors();
  const large = useAccessibilitySize();
  const source = usePictureRef(ref);
  const player = useVideoPlayer(playerSource(source));
  const view = useRef<VideoView>(null);
  const [full, setFull] = useState(false);
  const floating = useRef(false);
  const { status } = useEvent(player, "statusChange", { status: player.status });
  const { videoTrack } = useEvent(player, "videoTrackChange", { videoTrack: player.videoTrack });
  const natural = videoTrack?.size;
  const failed = status === "error";
  useRefusedOnce(source, failed);
  const length = useVideoLength(player);

  const frame = tileAspect === undefined ? mediaFrame(natural) : undefined;
  const tiled = { aspectRatio: tileAspect ?? frame?.aspectRatio };

  const acts = useKeptActs(
    source == null
      ? undefined
      : { kind: KEPT_KIND.VIDEO, source, name: label, plays: status === "readyToPlay" },
  );

  if (source === null) {
    return (
      <MediaBox frame={frame}>
        <MediaFailed
          line={MEDIA_READ_WORDS.VIDEO_FAILED}
          heard={`${label} ${MEDIA_READ_WORDS.COULD_NOT_READ}`}
          onRetry={onRetry}
          elsewhere={
            onOpenElsewhere === undefined
              ? undefined
              : { label: VERB.OPEN_IN_BROWSER, onPress: onOpenElsewhere }
          }
          style={[styles.frame, tiled]}
        />
      </MediaBox>
    );
  }

  if (source === undefined || failed) {
    const offers = failed && onOpenElsewhere !== undefined;

    return (
      <MediaBox frame={frame}>
        <HeldMenu acts={acts}>
          <View
            style={[
              styles.frame,
              tiled,
              styles.unplayable,
              failed && large ? styles.grown : null,
              { backgroundColor: colors.WELL },
            ]}
            accessible={!offers}
            accessibilityLabel={offers ? undefined : failed ? `${label}. ${CANNOT_PLAY}` : label}
          >
            {failed ? null : <ActivityIndicator color={colors.TEXT_MUTED} />}
            {failed ? (
              <Text
                style={{ fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT_MUTED }}
                accessibilityLabel={`${label}. ${CANNOT_PLAY}`}
              >
                {CANNOT_PLAY}
              </Text>
            ) : null}
            {offers ? (
              <Press
                onPress={onOpenElsewhere}
                accessibilityRole="link"
                accessibilityHint={OPENS_IN_BROWSER}
                hitSlop={SPACE_OFF_GRID.S2_5}
              >
                <Text
                  style={{
                    fontSize: ROLE_SIZE.ROW_LINE,
                    fontWeight: "600",
                    color: colors.TEXT_BODY,
                  }}
                >
                  {VERB.OPEN_IN_BROWSER}
                </Text>
              </Press>
            ) : null}
          </View>
        </HeldMenu>
      </MediaBox>
    );
  }

  const runs = length === undefined ? undefined : playheadText(length * 1000);
  const open = () => void view.current?.enterFullscreen();

  const closeFullScreen = () => {
    if (!floating.current) player.pause();
    setFull(false);
  };

  const startFloating = () => {
    floating.current = true;
    player.play();
  };

  return (
    <MediaBox frame={frame}>
      <HeldMenu acts={acts}>
        <Press onPress={open} accessible={false}>
          <View
            style={[styles.frame, tiled]}
            accessible
            accessibilityLabel={runs === undefined ? label : `${label}, ${runs}`}
            accessibilityHint={OPENS_FULL_SCREEN}
            onAccessibilityTap={open}
            testID={status === "readyToPlay" ? VIDEO_PLAYER_ID : undefined}
          >
            <VideoView
              ref={view}
              player={player}
              nativeControls={full}
              onFullscreenEnter={() => setFull(true)}
              onFullscreenExit={closeFullScreen}
              onPictureInPictureStart={startFloating}
              onPictureInPictureStop={() => {
                floating.current = false;
              }}
              contentFit="contain"
              fullscreenOptions={{ enable: true }}
              allowsPictureInPicture
              style={[StyleSheet.absoluteFill, { backgroundColor: colors.WELL }]}
            />
            <View style={styles.playMark} pointerEvents="none">
              <SymbolView
                name={glyphSymbol(GLYPH.VIDEO_PLAY)}
                size={MARK_SIZE.VIDEO_PLAY}
                tintColor={BRAND_COLOR.LIGHT.ON_ACCENT}
              />
            </View>
          </View>
        </Press>
      </HeldMenu>
    </MediaBox>
  );
}
