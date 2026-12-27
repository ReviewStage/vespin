import { MEDIA_READ_WORDS } from "@repo/features/media-read-words";
import {
  activeStepIndex,
  groupRecordingMarks,
  recordingSteps,
} from "@repo/features/recording-marks";
import type { RecordingMark } from "@repo/features/recording-wire";
import { playheadText } from "@repo/features/time-format";
import { VERB } from "@repo/features/words";
import { Predicate } from "effect";
import { useEvent } from "expo";
import { SymbolView } from "expo-symbols";
import { useVideoPlayer, type VideoPlayer, type VideoSource, VideoView } from "expo-video";
import { type ComponentRef, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { useAccessibilitySize } from "./accessibility.js";
import { GLYPH, glyphSymbol } from "./glyph.js";
import {
  HeldMenu,
  useKeptActs,
  useMediaView,
  VIEWED_KIND,
  type ViewedSource,
} from "./held-menu.js";
import { KEPT_KIND } from "./keep-model.js";
import { MediaBox } from "./media-box.js";
import { MediaFailed } from "./media-failed.js";
import { mediaFrame } from "./media-frame.js";
import { MEDIA_PLAYERS, useMediaPlayers } from "./media-players.js";
import { type GridTile, MoreVeil } from "./more-veil.js";
import { NativeText as Text } from "./native-text.js";
import {
  type PictureRef,
  type PictureSource,
  usePictureEvents,
  usePictureRef,
} from "./picture-source.js";
import { Press } from "./press.js";
import { ReplayPrivate } from "./replay-private.js";
import { BRAND_COLOR } from "./tokens/brand-colors.js";
import { useColors } from "./tokens/colors.js";
import {
  CARD_SIZE,
  LAYOUT_SIZE,
  MARK_SIZE,
  RADIUS,
  RADIUS_OFF_GRID,
  SPACE,
  SPACE_OFF_GRID,
} from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";

const CANNOT_PLAY = "This video can't play here.";

const VIDEO_PLAYER_ID = "video-player";

const OPENS_IN_BROWSER = "Opens the video in the browser";

const OPENS_FULL_SCREEN = "Opens the video full screen";

const MS_PER_SECOND = 1_000;

const TIME_UPDATE_INTERVAL_S = 0.25;

const styles = StyleSheet.create({
  stack: { width: "100%", gap: SPACE.S2 },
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
  stepList: {
    width: "100%",
    borderRadius: CARD_SIZE.RADIUS,
    borderWidth: CARD_SIZE.EDGE,
    paddingVertical: SPACE.S1,
    paddingHorizontal: SPACE.S2,
    gap: SPACE.S1,
  },
  chapterRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: SPACE.S1,
    paddingHorizontal: SPACE.S1,
  },
  stepRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: RADIUS.S,
    paddingVertical: SPACE_OFF_GRID.S1_5,
    paddingHorizontal: SPACE.S2,
    gap: SPACE.S2,
  },
  stepRowStacked: {
    flexDirection: "column",
    alignItems: "flex-start",
    gap: SPACE.S1,
  },
  stepWords: { flex: 1, gap: SPACE_OFF_GRID.S0_5 },
  stepTime: { fontVariant: ["tabular-nums"] },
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

export function standsAlone(
  marks: readonly RecordingMark[] | undefined,
): marks is readonly RecordingMark[] {
  return marks !== undefined && marks.length > 0;
}

export function useViewedVideo(source: PictureSource | null | undefined): ViewedSource | undefined {
  const uri = source == null ? undefined : Predicate.isString(source) ? source : source.uri;
  const headers = source == null || Predicate.isString(source) ? undefined : source.headers;

  return useMemo(
    () => (uri === undefined ? undefined : { kind: VIEWED_KIND.VIDEO, source: uri, headers }),
    [uri, headers],
  );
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
  readonly caption: string | undefined;
  readonly marks?: readonly RecordingMark[] | undefined;
  readonly onOpenElsewhere?: (() => void) | undefined;
  readonly tileAspect?: number | undefined;
  readonly tile?: GridTile | undefined;
  readonly onRetry?: (() => void) | undefined;
};

function VideoStepList({
  marks,
  currentTimeMs,
  ready,
  onSeek,
}: {
  readonly marks: readonly RecordingMark[];
  readonly currentTimeMs: number;
  readonly ready: boolean;
  readonly onSeek: (timeMs: number) => void;
}) {
  const colors = useColors();
  const large = useAccessibilitySize();
  const steps = useMemo(() => recordingSteps(marks), [marks]);
  const groups = useMemo(() => groupRecordingMarks(marks), [marks]);
  const active = activeStepIndex(steps, currentTimeMs);
  const [closedChapters, setClosedChapters] = useState<ReadonlySet<string>>(() => new Set());

  const toggleChapter = (key: string) => {
    setClosedChapters((was) => {
      const next = new Set(was);

      if (next.has(key)) next.delete(key);
      else next.add(key);

      return next;
    });
  };

  return (
    <View
      style={[styles.stepList, { backgroundColor: colors.SURFACE, borderColor: colors.CHIP_EDGE }]}
    >
      {groups.map((group) => {
        const { chapter } = group;
        const hasSteps = group.steps.length > 0;
        const collapsed = chapter !== undefined && hasSteps && closedChapters.has(group.key);

        return (
          <View key={group.key}>
            {chapter === undefined ? null : hasSteps ? (
              <Press
                onPress={() => toggleChapter(group.key)}
                accessibilityRole="button"
                accessibilityState={{ expanded: !collapsed }}
              >
                <View style={styles.chapterRow}>
                  <Text
                    style={{
                      fontSize: ROLE_SIZE.TIME,
                      fontWeight: "600",
                      color: colors.TEXT_MUTED,
                    }}
                  >
                    {chapter.text}
                  </Text>
                </View>
              </Press>
            ) : (
              <Press
                disabled={!ready}
                onPress={() => onSeek(chapter.timeMs)}
                accessibilityRole="button"
                accessibilityLabel={`${chapter.text}, ${playheadText(chapter.timeMs)}`}
                accessibilityState={{ disabled: !ready }}
              >
                <View style={styles.chapterRow}>
                  <Text
                    style={{
                      fontSize: ROLE_SIZE.TIME,
                      fontWeight: "600",
                      color: colors.TEXT_BODY,
                    }}
                  >
                    {chapter.text}
                  </Text>
                  <Text
                    style={[
                      styles.stepTime,
                      {
                        fontSize: ROLE_SIZE.TIME,
                        color: colors.TEXT_MUTED,
                      },
                    ]}
                  >
                    {playheadText(chapter.timeMs)}
                  </Text>
                </View>
              </Press>
            )}
            {collapsed
              ? null
              : group.steps.map(({ index, step }) => {
                  const current = index === active;
                  const time = playheadText(step.timeMs);
                  const hasNote = step.note !== undefined && step.note !== "";

                  return (
                    <Press
                      key={`${String(index)}-${String(step.timeMs)}-${step.text}`}
                      disabled={!ready}
                      onPress={() => onSeek(step.timeMs)}
                      accessibilityRole="button"
                      accessibilityLabel={
                        hasNote ? `${step.text}, ${step.note}, ${time}` : `${step.text}, ${time}`
                      }
                      accessibilityState={{ selected: current, disabled: !ready }}
                    >
                      <View
                        style={[
                          styles.stepRow,
                          large ? styles.stepRowStacked : undefined,
                          current ? { backgroundColor: colors.WELL } : undefined,
                        ]}
                      >
                        <View style={styles.stepWords}>
                          <Text
                            style={{
                              fontSize: ROLE_SIZE.ROW_LINE,
                              fontWeight: current ? "600" : "400",
                              color: colors.TEXT_BODY,
                            }}
                          >
                            {step.text}
                          </Text>
                          {step.note === undefined || step.note === "" ? null : (
                            <Text
                              style={{
                                fontSize: ROLE_SIZE.TIME,
                                color: colors.TEXT_MUTED,
                              }}
                            >
                              {step.note}
                            </Text>
                          )}
                        </View>
                        <Text
                          style={[
                            styles.stepTime,
                            {
                              fontSize: ROLE_SIZE.TIME,
                              color: colors.TEXT_MUTED,
                            },
                          ]}
                        >
                          {time}
                        </Text>
                      </View>
                    </Press>
                  );
                })}
          </View>
        );
      })}
    </View>
  );
}

export function Video(props: VideoProps) {
  if (useMediaPlayers() === MEDIA_PLAYERS.STILL) {
    return (
      <MediaFailed
        glyph={GLYPH.VIDEO_PLAY}
        line={MEDIA_READ_WORDS.VIDEO_IN_APP}
        heard={`${props.label}. ${MEDIA_READ_WORDS.VIDEO_IN_APP}`}
        style={styles.frame}
      />
    );
  }

  return <PlayingVideo {...props} />;
}

function PlayingVideo({
  source: ref,
  label,
  caption,
  marks,
  onOpenElsewhere,
  tileAspect,
  tile,
  onRetry,
}: VideoProps) {
  const colors = useColors();
  const large = useAccessibilitySize();
  const source = usePictureRef(ref);
  const hasMarks = standsAlone(marks);

  const player = useVideoPlayer(playerSource(source), (made) => {
    if (hasMarks) made.timeUpdateEventInterval = TIME_UPDATE_INTERVAL_S;
  });

  const view = useRef<VideoView>(null);
  const drawn = useRef<ComponentRef<typeof View>>(null);
  const [full, setFull] = useState(false);
  const floating = useRef(false);
  const { status } = useEvent(player, "statusChange", { status: player.status });
  const { videoTrack } = useEvent(player, "videoTrackChange", { videoTrack: player.videoTrack });

  const { currentTime } = useEvent(player, "timeUpdate", {
    currentTime: player.currentTime,
    currentLiveTimestamp: null,
    currentOffsetFromLive: null,
    bufferedPosition: 0,
  });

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

  const viewAmong = useMediaView(useViewedVideo(failed ? null : source), label, drawn, caption);

  if (source === null) {
    return (
      <MediaBox frame={frame}>
        <MediaFailed
          line={MEDIA_READ_WORDS.VIDEO_FAILED}
          heard={MEDIA_READ_WORDS.UNLOADED(label)}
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
            accessibilityLabel={
              offers ? undefined : failed ? `${label}. ${CANNOT_PLAY}` : (tile?.heard ?? label)
            }
          >
            {failed ? null : <ActivityIndicator color={colors.TEXT_MUTED} />}
            {failed ? null : <MoreVeil more={tile?.more} />}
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

  const open =
    viewAmong === undefined
      ? () => void view.current?.enterFullscreen()
      : () => {
          player.pause();
          viewAmong();
        };

  const closeFullScreen = () => {
    if (!floating.current) player.pause();
    setFull(false);
  };

  const startFloating = () => {
    floating.current = true;
    player.play();
  };

  const ready = status === "readyToPlay";

  const seekTo = (timeMs: number) => {
    if (!ready) return;
    player.currentTime = timeMs / MS_PER_SECOND;
    player.play();
    void view.current?.enterFullscreen();
  };

  const heard = tile?.heard ?? label;

  const playerBlock = (
    <HeldMenu acts={acts}>
      <Press onPress={open} accessible={false}>
        <View
          ref={drawn}
          style={[styles.frame, tiled]}
          accessible
          accessibilityLabel={runs === undefined ? heard : `${heard}, ${runs}`}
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
            contentFit={tile === undefined ? "contain" : "cover"}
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
          <MoreVeil more={tile?.more} />
        </View>
      </Press>
    </HeldMenu>
  );

  return (
    <MediaBox frame={frame}>
      <ReplayPrivate style={styles.stack}>
        {playerBlock}
        {standsAlone(marks) ? (
          <VideoStepList
            marks={marks}
            currentTimeMs={currentTime * MS_PER_SECOND}
            ready={ready}
            onSeek={seekTo}
          />
        ) : null}
      </ReplayPrivate>
    </MediaBox>
  );
}
