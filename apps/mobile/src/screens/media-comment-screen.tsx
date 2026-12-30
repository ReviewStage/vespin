import { identityLetter } from "@repo/brand/identity";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import {
  agentTitleMark,
  BUTTON_LOOK,
  BUTTON_SIZE,
  Button,
  CommentCountPill,
  CommentCountPress,
  CommentPillDock,
  Composer,
  DICTATION_PHASE,
  ElevatedGround,
  GLYPH,
  GlassDock,
  InlineHost,
  MediaSharePill,
  SCOPE_LOOK,
  ScopePicker,
  Screen,
  SPACE,
  SPACE_OFF_GRID,
  SplitCommentBar,
  type ThreadMessage,
  ThreadPage,
  useColors,
} from "@repo/ui-native";
import { useRouter } from "expo-router";
import { type ReactNode, useEffect, useState } from "react";
import { Animated, Image, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  MediaCommentStage,
  STAGE_MODE,
  type StageAsk,
  type StageMode,
  type StagePicture,
  type StagePin,
  type StagePoint,
} from "../dev/media-comment-stage.js";
import automationsPhone from "../dev/media-comments/automations-phone.png";
import chiefDesktop from "../dev/media-comments/chief-desktop.png";
import inviteSettings from "../dev/media-comments/invite-settings.png";
import taskDesktop from "../dev/media-comments/task-desktop.png";
import taskPage from "../dev/media-comments/task-page.png";
import taskPhoneDark from "../dev/media-comments/task-phone-dark.png";
import usagePhone from "../dev/media-comments/usage-phone.png";
import walkthrough from "../dev/media-comments/walkthrough.mp4";
import {
  launchMediaComments,
  MEDIA_COMMENTS,
  type MediaComments,
} from "../host/launch-arguments.js";
import { useOpenLink } from "../open-link.js";

const WORDS = {
  ADD_COMMENT: "Add a comment",
  REPLY: "Reply",
  RESOLVE: "Resolve",
  REOPEN: "Reopen",
  OPEN: "Open",
  RESOLVED: "Resolved",
  COMMENTS: "Comments",
  PHOTO: "Photo library",
  AGENT: "Invite emails",
} as const;

const PATH = ["Teammate invitations"];

const MINUTE = 60_000;

const OPENED_AT = Date.now();

const PREVIEW_HEIGHT = 150;

const STAGE_TOP_GAP = SPACE.S1;

const SHEET_GAP = SPACE.S3;

const SHEET_RADIUS = 28;

const GRABBER = { WIDTH: 36, HEIGHT: 5 } as const;

const FOOT_ROOM = 48 + SPACE_OFF_GRID.S2_5 + SPACE.S2;

const COMPOSER_ROOM = 92 + SPACE_OFF_GRID.S2_5;

const FADE_MS = 250;

const DEAN = { name: "Dean Stratakos", id: "user-dean", agent: false } as const;

const CHARLES = { name: "Charles Pan", id: "user-charles", agent: false } as const;

const AGENT = {
  name: WORDS.AGENT,
  id: "agent-invite-emails",
  agent: true,
  harness: MODEL_PROVIDER.ANTHROPIC,
} as const;

interface MediaComment {
  readonly id: string;
  readonly writer: ThreadMessage["writer"];
  readonly at: number;
  readonly words: string;
  readonly resolved: boolean;
  readonly pin?: StagePoint | undefined;
}

const COMMENTS: readonly MediaComment[] = [
  {
    id: "media-comment-1",
    writer: CHARLES,
    at: OPENED_AT - 26 * MINUTE,
    words: "Sub-task names fade out before the date. Can they wrap to two lines here?",
    resolved: false,
    pin: { x: 0.64, y: 0.62 },
  },
  {
    id: "media-comment-2",
    writer: AGENT,
    at: OPENED_AT - 9 * MINUTE,
    words: "Yes. Names wrap to two lines on a phone now, and the date stays on the first line.",
    resolved: false,
  },
  {
    id: "media-comment-3",
    writer: CHARLES,
    at: OPENED_AT - 64 * MINUTE,
    words: "The title is cut off on a small phone.",
    resolved: true,
  },
];

const PIN_FILL = { PERSON: "#4a7a5c", AGENT: "#c96442" } as const;

function stagePicture(
  asset: number,
  caption: string | undefined,
  kind: StagePicture["kind"] = "picture",
): StagePicture {
  const mark = agentTitleMark({ harness: MODEL_PROVIDER.ANTHROPIC });

  return {
    kind,
    uri: Image.resolveAssetSource(asset)?.uri ?? "",
    title: WORDS.AGENT,
    subtitle: "10:12 AM",
    ...(caption === undefined ? undefined : { caption }),
    ...(mark === undefined ? undefined : { markAsset: mark.asset }),
  };
}

const SHOTS = [
  {
    asset: taskPage,
    caption: "The task page on a phone. Long sub-task names fade out before the date.",
  },
  { asset: taskDesktop, caption: "The same task on desktop" },
  { asset: inviteSettings, caption: "Invite settings" },
  { asset: chiefDesktop, caption: "The Inbox on desktop" },
] as const;

const PICTURES = SHOTS.map(({ asset }) => stagePicture(asset, undefined));

const CAPTIONED = SHOTS.map(({ asset, caption }) => stagePicture(asset, caption));

const MORE = [
  { asset: taskPhoneDark, caption: "The task page in dark mode" },
  { asset: usagePhone, caption: "Usage on a phone" },
  { asset: automationsPhone, caption: "Automations on a phone" },
] as const;

const LONG = [...SHOTS, ...MORE, ...SHOTS, ...MORE].map(({ asset, caption }) =>
  stagePicture(asset, caption),
);

const RECORDING = stagePicture(walkthrough, "Opening the task from the Inbox", "video");

const PICTURES_OF: Partial<Record<MediaComments, readonly StagePicture[]>> = {
  [MEDIA_COMMENTS.CORNER_LONG]: LONG,
  [MEDIA_COMMENTS.CORNER_VIDEO]: [RECORDING, ...CAPTIONED],
  [MEDIA_COMMENTS.CORNER_ONE_VIDEO]: [RECORDING],
  [MEDIA_COMMENTS.TOOLBAR_LONG]: LONG,
  [MEDIA_COMMENTS.TOOLBAR_ONE_VIDEO]: [RECORDING],
  [MEDIA_COMMENTS.TOOLBAR_VIDEO]: [RECORDING, ...CAPTIONED],
};

const STRIP_CLEAR = 81;

const STRIP_FADE = 24;

const STRIP_FADES = {
  LEFT: "linear-gradient(to left, #00000000, #000000)",
  RIGHT: "linear-gradient(to right, #00000000, #000000)",
} as const;

const SCRUBBER_ROW = 48;

const PRESS_SIZE = 44;

const COUNT_SEAT: Partial<Record<MediaComments, "top" | "corner" | "center">> = {
  [MEDIA_COMMENTS.COUNT_TOP]: "top",
  [MEDIA_COMMENTS.COUNT_CORNER]: "corner",
  [MEDIA_COMMENTS.COUNT_CENTER]: "center",
  [MEDIA_COMMENTS.CORNER_EMPTY]: "corner",
  [MEDIA_COMMENTS.CORNER_LONG]: "corner",
  [MEDIA_COMMENTS.CORNER_VIDEO]: "corner",
  [MEDIA_COMMENTS.CORNER_ONE_VIDEO]: "corner",
  [MEDIA_COMMENTS.TOOLBAR]: "corner",
  [MEDIA_COMMENTS.TOOLBAR_EMPTY]: "corner",
  [MEDIA_COMMENTS.TOOLBAR_LONG]: "corner",
  [MEDIA_COMMENTS.TOOLBAR_ONE_VIDEO]: "corner",
  [MEDIA_COMMENTS.TOOLBAR_VIDEO]: "corner",
};

const EMPTY: ReadonlySet<MediaComments> = new Set([
  MEDIA_COMMENTS.CORNER_EMPTY,
  MEDIA_COMMENTS.TOOLBAR_EMPTY,
]);

const TOOLBARS: ReadonlySet<MediaComments> = new Set([
  MEDIA_COMMENTS.TOOLBAR,
  MEDIA_COMMENTS.TOOLBAR_EMPTY,
  MEDIA_COMMENTS.TOOLBAR_LONG,
  MEDIA_COMMENTS.TOOLBAR_ONE_VIDEO,
  MEDIA_COMMENTS.TOOLBAR_VIDEO,
]);

const HEADING = "Task page on a phone";

const nothing = () => undefined;

const ADD_MENU = {
  actions: [{ label: WORDS.PHOTO, symbol: GLYPH.IMAGE, onPress: nothing }],
};

const DICTATION = {
  phase: DICTATION_PHASE.IDLE,
  onStart: nothing,
  onCancel: nothing,
  onFinish: nothing,
  readPower: nothing,
};

const styles = StyleSheet.create({
  ground: { flex: 1, backgroundColor: "#000000" },
  sheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: -SPACE.S6,
    overflow: "hidden",
    borderTopLeftRadius: SHEET_RADIUS,
    borderTopRightRadius: SHEET_RADIUS,
    borderCurve: "continuous",
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  grabberRow: { height: SPACE.S5, alignItems: "center", paddingTop: SPACE_OFF_GRID.S1_5 },
  grabber: {
    width: GRABBER.WIDTH,
    height: GRABBER.HEIGHT,
    borderRadius: GRABBER.HEIGHT / 2,
  },
  page: { flex: 1 },
  seat: { position: "absolute" },
  strip: { flexDirection: "row", justifyContent: "space-between", height: SCRUBBER_ROW },
  clear: { width: STRIP_CLEAR, backgroundColor: "#000000" },
  stripEnd: { flexDirection: "row" },
  fade: { width: STRIP_FADE },
  shareCover: {
    right: SPACE.S2,
    width: SPACE.S4 + PRESS_SIZE,
    height: SPACE.S12,
    backgroundColor: "#000000",
  },
  center: { left: 0, right: 0, alignItems: "center" },
  acts: { flexDirection: "row", gap: SPACE.S2, paddingTop: SPACE.S1 },
});

function Act({ label, onPress }: { readonly label: string; readonly onPress: () => void }) {
  return (
    <InlineHost matchContents>
      <Button
        label={label}
        look={BUTTON_LOOK.BORDERED}
        size={BUTTON_SIZE.SMALL}
        onPress={onPress}
      />
    </InlineHost>
  );
}

function CommentSheet({ children }: { readonly children: ReactNode }) {
  const { top } = useSafeAreaInsets();
  const colors = useColors();

  return (
    <View
      collapsable={false}
      testID="media-comment-sheet"
      style={[
        styles.sheet,
        {
          top: top + STAGE_TOP_GAP + PREVIEW_HEIGHT + SHEET_GAP,
          backgroundColor: colors.GROUND,
          borderColor: colors.CHIP_EDGE,
        },
      ]}
    >
      <View style={styles.grabberRow}>
        <View style={[styles.grabber, { backgroundColor: colors.CHIP_EDGE_STRONG }]} />
      </View>
      <View style={styles.page}>{children}</View>
    </View>
  );
}

function FadingBar({
  hidden,
  children,
}: {
  readonly hidden: boolean;
  readonly children: ReactNode;
}) {
  const [opacity] = useState(() => new Animated.Value(hidden ? 0 : 1));

  useEffect(() => {
    Animated.timing(opacity, {
      toValue: hidden ? 0 : 1,
      duration: FADE_MS,
      useNativeDriver: true,
    }).start();
  }, [hidden, opacity]);

  return (
    <Animated.View style={{ opacity }} pointerEvents={hidden ? "none" : "auto"}>
      {children}
    </Animated.View>
  );
}

export function MediaCommentScreen() {
  const variant = launchMediaComments() ?? MEDIA_COMMENTS.COMPOSER;
  const router = useRouter();
  const openLink = useOpenLink();
  const [mode, setMode] = useState<StageMode>(STAGE_MODE.REST);
  const [ask, setAsk] = useState<StageAsk>({ mode: STAGE_MODE.REST, serial: 0 });
  const [barsHidden, setBarsHidden] = useState(false);
  const [comments, setComments] = useState(EMPTY.has(variant) ? [] : COMMENTS);
  const [words, setWords] = useState("");
  const [draft, setDraft] = useState<StagePoint | undefined>(undefined);
  const [composing, setComposing] = useState(false);
  const [replying, setReplying] = useState(false);
  const [focusAsk, setFocusAsk] = useState(0);
  const [showsResolved, setShowsResolved] = useState(false);

  const open = comments.filter((comment) => !comment.resolved);
  const tabbed = variant === MEDIA_COMMENTS.DOCK;
  const pinned = variant === MEDIA_COMMENTS.PINS;
  const shown = tabbed ? comments.filter((each) => each.resolved === showsResolved) : open;
  const resting = mode === STAGE_MODE.REST;
  const seat = COUNT_SEAT[variant];
  const toolbar = TOOLBARS.has(variant);
  const pictures = PICTURES_OF[variant] ?? (seat === undefined ? PICTURES : CAPTIONED);
  const { top, bottom } = useSafeAreaInsets();

  const askFor = (next: StageMode) => setAsk((was) => ({ mode: next, serial: was.serial + 1 }));

  const moved = (next: StageMode) => {
    setMode(next);

    if (next !== STAGE_MODE.REST) return;
    setComposing(false);
    setReplying(false);
    setDraft(undefined);
  };

  const settle = (id: string, resolved: boolean) =>
    setComments((was) => was.map((each) => (each.id === id ? { ...each, resolved } : each)));

  const reply = () => {
    setReplying(true);
    setComposing(true);
    setFocusAsk((was) => was + 1);
  };

  const send = (typed: string): boolean => {
    if (typed.trim() === "") return false;

    setComments((was) => [
      ...was,
      {
        id: `media-comment-sent-${was.length}`,
        writer: DEAN,
        at: Date.now(),
        words: typed.trim(),
        resolved: false,
        pin: draft,
      },
    ]);
    setWords("");
    setDraft(undefined);
    setShowsResolved(false);

    if (mode === STAGE_MODE.PIN) askFor(STAGE_MODE.REST);

    return true;
  };

  const messages = shown.map(
    (comment): ThreadMessage => ({
      id: comment.id,
      writer: comment.writer,
      at: comment.at,
      words: comment.words,
      typed: !comment.writer.agent,
      media: [],
      held: tabbed ? (
        <View style={styles.acts}>
          {comment.resolved ? null : <Act label={WORDS.REPLY} onPress={reply} />}
          <Act
            label={comment.resolved ? WORDS.REOPEN : WORDS.RESOLVE}
            onPress={() => settle(comment.id, !comment.resolved)}
          />
        </View>
      ) : undefined,
    }),
  );

  const pins = pinned
    ? open.flatMap((comment): readonly StagePin[] =>
        comment.pin === undefined
          ? []
          : [
              {
                ...comment.pin,
                letter: identityLetter(comment.writer.name),
                fill: comment.writer.agent ? PIN_FILL.AGENT : PIN_FILL.PERSON,
                label: comment.writer.name,
              },
            ],
      )
    : [];

  const openSheet = () => {
    askFor(STAGE_MODE.SHEET);

    if (seat !== undefined && open.length === 0) setFocusAsk((was) => was + 1);
  };

  const composer = (
    <Composer
      placeholder={replying ? WORDS.REPLY : WORDS.ADD_COMMENT}
      words={words}
      onWords={setWords}
      onSend={send}
      addMenu={ADD_MENU}
      dictation={DICTATION}
      autoFocus={tabbed}
      focusAsk={focusAsk}
      trailing={
        variant === MEDIA_COMMENTS.COMPOSER && resting ? (
          <CommentCountPress count={open.length} onPress={openSheet} />
        ) : undefined
      }
    />
  );

  const bar = pinned ? (
    <SplitCommentBar count={open.length} onPress={openSheet}>
      {composer}
    </SplitCommentBar>
  ) : tabbed && !composing ? (
    <CommentPillDock
      count={open.length}
      onPress={openSheet}
      onComment={() => {
        setComposing(true);
        askFor(STAGE_MODE.SHEET);
      }}
    />
  ) : (
    composer
  );

  const thread = (
    <ThreadPage
      quoted
      path={PATH}
      title={HEADING}
      messages={messages}
      repository={null}
      onOpenLink={openLink}
    />
  );

  const footRoom =
    seat === undefined
      ? FOOT_ROOM
      : seat === "center" || pictures.length === 1
        ? PRESS_SIZE + SPACE.S2
        : 0;

  const seated = {
    top: { top, right: SPACE.S4 + PRESS_SIZE + SPACE.S2 },
    corner: { bottom: bottom + (SCRUBBER_ROW - PRESS_SIZE) / 2, right: SPACE.S4 },
    center: { ...StyleSheet.flatten(styles.center), bottom },
  };

  return (
    <View style={styles.ground}>
      <GlassDock
        bar={<FadingBar hidden={barsHidden || (seat !== undefined && resting)}>{bar}</FadingBar>}
      >
        <MediaCommentStage
          pictures={pictures}
          footRoom={footRoom}
          composerRoom={COMPOSER_ROOM}
          keyboardMode={pinned ? STAGE_MODE.PIN : STAGE_MODE.SHEET}
          ask={ask}
          pins={pins}
          onClose={() => {
            if (router.canGoBack()) router.back();
          }}
          onMode={(event) => moved(event.nativeEvent.mode)}
          onBars={(event) => setBarsHidden(event.nativeEvent.hidden)}
          onPin={(event) => setDraft({ x: event.nativeEvent.x, y: event.nativeEvent.y })}
          style={StyleSheet.absoluteFill}
        >
          <ElevatedGround>
            <CommentSheet>
              <Screen>
                {tabbed ? (
                  <ScopePicker
                    label={WORDS.COMMENTS}
                    look={SCOPE_LOOK.SEGMENTED}
                    scopes={[
                      {
                        label: WORDS.OPEN,
                        selected: !showsResolved,
                        onPress: () => setShowsResolved(false),
                      },
                      {
                        label: WORDS.RESOLVED,
                        selected: showsResolved,
                        onPress: () => setShowsResolved(true),
                      },
                    ]}
                  >
                    {thread}
                  </ScopePicker>
                ) : (
                  thread
                )}
              </Screen>
            </CommentSheet>
          </ElevatedGround>
        </MediaCommentStage>
      </GlassDock>
      {variant === MEDIA_COMMENTS.CORNER_LONG || (toolbar && pictures.length > 1) ? (
        <View style={[styles.seat, { left: 0, right: 0, bottom }]} pointerEvents="none">
          <FadingBar hidden={barsHidden || !resting}>
            <View style={styles.strip}>
              <View style={styles.stripEnd}>
                <View style={styles.clear} />
                <View style={[styles.fade, { backgroundImage: STRIP_FADES.LEFT }]} />
              </View>
              <View style={styles.stripEnd}>
                <View style={[styles.fade, { backgroundImage: STRIP_FADES.RIGHT }]} />
                <View style={styles.clear} />
              </View>
            </View>
          </FadingBar>
        </View>
      ) : null}
      {toolbar ? (
        <>
          <View style={[styles.seat, styles.shareCover, { top }]} />
          <View style={[styles.seat, { ...seated.corner, right: undefined, left: SPACE.S4 }]}>
            <FadingBar hidden={barsHidden || !resting}>
              <MediaSharePill onPress={nothing} />
            </FadingBar>
          </View>
        </>
      ) : null}
      {seat === undefined ? null : (
        <View style={[styles.seat, seated[seat]]} pointerEvents="box-none">
          <FadingBar hidden={barsHidden || !resting}>
            <CommentCountPill count={open.length} onPress={openSheet} compact={seat === "top"} />
          </FadingBar>
        </View>
      )}
    </View>
  );
}
