import { MEDIA_READ_WORDS } from "@repo/features/media-read-words";
import { PLAYBACK_KIND } from "@repo/features/playback-health";
import { playheadText } from "@repo/features/time-format";
import { SymbolView } from "expo-symbols";
import { useVideoPlayer, type VideoPlayerStatus } from "expo-video";
import { useEffect, useState } from "react";
import {
  type AccessibilityActionEvent,
  ActivityIndicator,
  Animated,
  Easing,
  StyleSheet,
  View,
} from "react-native";
import { useAccessibilitySize, useReduceMotion, useScaledSize } from "./accessibility.js";
import { GLYPH, glyphSymbol } from "./glyph.js";
import { HeldMenu, useKeptActs } from "./held-menu.js";
import { KEPT_KIND } from "./keep-model.js";
import { MediaFailed } from "./media-failed.js";
import { MEDIA_PLAYERS, useMediaPlayers } from "./media-players.js";
import { NativeText as Text } from "./native-text.js";
import { usePlaybackAudio } from "./playback-audio.js";
import { usePlaybackHealth } from "./playback-health.js";
import { Press } from "./press.js";
import { useColors } from "./tokens/colors.js";
import {
  LAYOUT_SIZE,
  MARK_SIZE,
  RADIUS,
  RADIUS_OFF_GRID,
  SPACE,
  SPACE_OFF_GRID,
} from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";

const CANNOT_PLAY = "This clip can't play here.";

const PLAYBACK_WORD = { PLAY: "Play", PAUSE: "Pause" } as const;

const AUDIO_CLIP_ID = "audio-clip";

const SEEK_STEP_SECONDS = 5;

const TIME_STEP_SECONDS = 0.25;

const SECOND_MS = 1000;

const GLIDE_SECONDS = TIME_STEP_SECONDS * 2;

const styles = StyleSheet.create({
  strip: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE_OFF_GRID.S2_5,
    paddingVertical: SPACE.S2,
    paddingHorizontal: SPACE_OFF_GRID.S2_5,
    borderRadius: RADIUS_OFF_GRID.BLOCK,
  },
  stacked: { flexWrap: "wrap" },
  stackedBar: { flexBasis: "100%" },
  button: { alignItems: "center", justifyContent: "center", borderRadius: RADIUS.PILL },
  barPress: {
    flex: 1,
    minWidth: LAYOUT_SIZE.SCRUB_LEAST_WIDTH,
    height: MARK_SIZE.SCRUB_PRESS,
    justifyContent: "center",
  },
  bar: { height: MARK_SIZE.PROGRESS_BAR, borderRadius: RADIUS.PILL, overflow: "hidden" },
  fill: { width: "100%", height: "100%", transformOrigin: "left" },
  unplayable: { justifyContent: "center", minHeight: SPACE.S12 },
});

interface Playback {
  readonly status: VideoPlayerStatus;
  readonly playing: boolean;
  readonly at: number;
  readonly duration: number;
}

type AudioClipProps = {
  readonly source: string | null | undefined;
  readonly label: string;
  readonly onRetry?: (() => void) | undefined;
};

function useGlide(at: number, duration: number, playing: boolean): Animated.Value {
  const share = duration > 0 ? Math.min(1, at / duration) : 0;
  const [glide] = useState(() => new Animated.Value(share));
  const reduceMotion = useReduceMotion();

  useEffect(() => {
    glide.setValue(share);
    const seconds = Math.min(GLIDE_SECONDS, duration - at);

    if (!playing || reduceMotion || seconds <= 0) return;

    const run = Animated.timing(glide, {
      toValue: share + seconds / duration,
      duration: seconds * SECOND_MS,
      easing: Easing.linear,
      useNativeDriver: true,
    });

    run.start();

    return () => run.stop();
  }, [glide, share, at, duration, playing, reduceMotion]);

  return glide;
}

export function AudioClip(props: AudioClipProps) {
  if (useMediaPlayers() === MEDIA_PLAYERS.STILL) {
    return (
      <MediaFailed
        glyph={GLYPH.TALK}
        line={MEDIA_READ_WORDS.AUDIO_IN_APP}
        heard={`${props.label}. ${MEDIA_READ_WORDS.AUDIO_IN_APP}`}
      />
    );
  }

  return <PlayingClip {...props} />;
}

function PlayingClip({ source, label, onRetry }: AudioClipProps) {
  const colors = useColors();
  const large = useAccessibilitySize();
  const buttonSize = useScaledSize(MARK_SIZE.ROUND_BUTTON);
  const glyphSize = useScaledSize(MARK_SIZE.GLYPH);
  const [barWidth, setBarWidth] = useState(0);

  const player = useVideoPlayer(source ?? null, (made) => {
    made.timeUpdateEventInterval = TIME_STEP_SECONDS;
  });

  usePlaybackAudio(player);
  const sought = usePlaybackHealth(player, source ?? undefined, PLAYBACK_KIND.AUDIO_CLIP);

  const [playback, setPlayback] = useState<Playback>({
    status: player.status,
    playing: player.playing,
    at: 0,
    duration: 0,
  });

  useEffect(() => {
    setPlayback({ status: player.status, playing: player.playing, at: 0, duration: 0 });
    const step = (next: Partial<Playback>) => setPlayback((held) => ({ ...held, ...next }));

    const listening = [
      player.addListener("statusChange", ({ status }) => step({ status })),
      player.addListener("sourceLoad", ({ duration }) => step({ duration })),
      player.addListener("playingChange", ({ isPlaying }) => step({ playing: isPlaying })),
      player.addListener("timeUpdate", ({ currentTime }) => step({ at: currentTime })),
      player.addListener("playToEnd", () => {
        player.currentTime = 0;
        step({ at: 0 });
      }),
    ];

    return () => {
      for (const each of listening) each.remove();
    };
  }, [player]);

  const acts = useKeptActs(
    source == null ? undefined : { kind: KEPT_KIND.SOUND, source, name: label },
  );

  const failed = playback.status === "error";
  const ready = source != null && playback.status === "readyToPlay";
  const duration = playback.duration > 0 ? playback.duration : player.duration;
  const glide = useGlide(playback.at, duration, playback.playing);
  const time = `${playheadText(playback.at * SECOND_MS)} / ${playheadText(duration * SECOND_MS)}`;
  const playWord = playback.playing ? PLAYBACK_WORD.PAUSE : PLAYBACK_WORD.PLAY;

  const toggle = () => {
    if (!ready) return;

    if (playback.playing) player.pause();
    else player.play();
  };

  const seekTo = (seconds: number) => {
    if (!ready || duration <= 0) return;
    const at = Math.max(0, Math.min(seconds, duration));
    sought();
    player.currentTime = at;
    setPlayback((held) => ({ ...held, at }));
  };

  const seekAt = (x: number) => {
    if (barWidth > 0) seekTo((Math.max(0, Math.min(x, barWidth)) / barWidth) * duration);
  };

  const heard = (event: AccessibilityActionEvent) => {
    const { actionName } = event.nativeEvent;

    if (actionName === playWord) toggle();
    else if (actionName === "increment") seekTo(playback.at + SEEK_STEP_SECONDS);
    else if (actionName === "decrement") seekTo(playback.at - SEEK_STEP_SECONDS);
  };

  if (source === null) {
    return (
      <MediaFailed
        line={MEDIA_READ_WORDS.AUDIO_FAILED}
        heard={MEDIA_READ_WORDS.UNLOADED(label)}
        onRetry={onRetry}
        style={styles.strip}
      />
    );
  }

  if (failed) {
    return (
      <HeldMenu acts={acts}>
        <View
          style={[styles.strip, styles.unplayable, { backgroundColor: colors.WELL }]}
          accessible
          accessibilityLabel={`${label}. ${CANNOT_PLAY}`}
        >
          <Text style={{ flexShrink: 1, fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT_MUTED }}>
            {CANNOT_PLAY}
          </Text>
        </View>
      </HeldMenu>
    );
  }

  return (
    <HeldMenu acts={acts}>
      <View
        style={[styles.strip, large ? styles.stacked : null, { backgroundColor: colors.WELL }]}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ text: ready ? time : undefined }}
        accessibilityState={{ busy: !ready }}
        accessibilityActions={ready ? [{ name: playWord, label: playWord }] : []}
        onAccessibilityAction={heard}
        onAccessibilityTap={toggle}
        onMagicTap={toggle}
        testID={ready ? AUDIO_CLIP_ID : undefined}
      >
        <View style={[styles.button, { width: buttonSize, height: buttonSize }]}>
          {ready ? (
            <Press
              onPress={toggle}
              hitSlop={SPACE.S1}
              style={[
                styles.button,
                { width: buttonSize, height: buttonSize, backgroundColor: colors.SURFACE },
              ]}
            >
              <SymbolView
                name={glyphSymbol(playback.playing ? GLYPH.PAUSE : GLYPH.PLAY)}
                size={glyphSize}
                tintColor={colors.TEXT}
              />
            </Press>
          ) : (
            <ActivityIndicator color={colors.TEXT_MUTED} />
          )}
        </View>
        <Text
          style={{
            fontSize: ROLE_SIZE.TIME,
            color: colors.TEXT_MUTED,
            fontVariant: ["tabular-nums"],
          }}
        >
          {time}
        </Text>
        <Press
          onPress={(event) => seekAt(event.nativeEvent.locationX)}
          onLayout={(event) => setBarWidth(event.nativeEvent.layout.width)}
          style={[styles.barPress, large ? styles.stackedBar : null]}
        >
          <View style={[styles.bar, { backgroundColor: colors.CHIP_EDGE }]}>
            <Animated.View
              style={[
                styles.fill,
                { backgroundColor: colors.TEXT, transform: [{ scaleX: glide }] },
              ]}
            />
          </View>
        </Press>
      </View>
    </HeldMenu>
  );
}
