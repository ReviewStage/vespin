import {
  Circle,
  Group,
  HStack,
  Image,
  Menu,
  ScrollView,
  Button as SwiftUIButton,
  Toggle,
  VStack,
  ZStack,
} from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityAddTraits,
  accessibilityElement,
  accessibilityHidden,
  accessibilityHint,
  accessibilityLabel,
  accessibilityValue,
  background,
  buttonStyle,
  controlSize,
  disabled,
  fixedSize,
  foregroundStyle,
  frame,
  layoutPriority,
  lineLimit,
  listRowBackground,
  listRowInsets,
  listRowSeparator,
  menuIndicator,
  monospacedDigit,
  offset,
  onAppear,
  onDisappear,
  onTapGesture,
  padding,
  redacted,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import {
  type GitHubPerson,
  type PullRequestLabel,
  type PullRequestState,
  REVIEW_STATE,
  type ReviewState,
} from "@repo/features/agent-wire";
import { BOT_TAG_WORDS, githubLoginName } from "@repo/features/github-login";
import { PENDING_WORD } from "@repo/features/pending-review";
import { pullRequestMarkState, REVIEW_WORDS } from "@repo/features/pull-request-model";
import { agoText } from "@repo/features/time-format";
import { isGithubHost } from "@repo/wire";
import { type ReactElement, useEffect, useMemo, useState } from "react";
import { useAccessibilitySize, useScaledSize } from "./accessibility.js";
import { FieldChip, type FieldMenu, LabelChip } from "./button.js";
import { font } from "./font.js";
import { GLYPH, type Glyph, glyphImage, type MarkLook } from "./glyph.js";
import { menuActContent } from "./glyph-label.js";
import { PULL_REQUEST_LOOK } from "./inbox-line-model.js";
import { useRowInset } from "./layout-margin.js";
import { LineCounts } from "./line-counts.js";
import { RowFrame, RowHead } from "./list-row.js";
import { Avatar, FACE_KIND, type Face, ToneGlyph } from "./marks.js";
import { REVIEW_LOOK } from "./pull-request-look.js";
import { PULL_REQUEST_SKELETON } from "./pull-request-skeleton-words.js";
import { GoesMark, PUSH_ROW_GOES } from "./settings-form.js";
import { Text } from "./text.js";
import { STATUS_TONE, type StatusTone, toneColor, useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, RADIUS, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const BRANCH_ARROW = "←";

export function githubFace(person: GitHubPerson): Face {
  return {
    name: githubLoginName(person),
    picture: person.avatarUrl,
    kind: person.bot ? FACE_KIND.APP : FACE_KIND.PERSON,
    bot: person.bot,
  };
}

function QuietTag({ words }: { readonly words: string }) {
  const colors = useColors();

  return (
    <Text
      modifiers={[
        font({ textStyle: TYPE_ROLE.TIME, weight: "medium" }),
        foregroundStyle(colors.TEXT_MUTED),
        lineLimit(1),
        fixedSize(),
        padding({ horizontal: SPACE.S1 }),
        background(
          colors.FILL_STRONG,
          SwiftModifiers.shapes.roundedRectangle({ cornerRadius: RADIUS.S }),
        ),
      ]}
    >
      {words}
    </Text>
  );
}

export function BotTag() {
  return <QuietTag words={BOT_TAG_WORDS} />;
}

export function PendingTag() {
  return <QuietTag words={PENDING_WORD} />;
}

type Opened = {
  readonly by: Face | undefined;
  readonly at: number;
  readonly mergedAt: number | null;
};

type PullRequestHeadProps = {
  readonly title: string;
  readonly titleEdit?: { readonly heard: string; readonly onPress: () => void } | undefined;
  readonly number?: number | undefined;
  readonly state: PullRequestState;
  readonly queued: boolean;
  readonly stateLabel: string;
  readonly stateMenu?: FieldMenu | undefined;
  readonly stack?: HeadStack | undefined;
  readonly branches?: { readonly base: string; readonly head: string } | undefined;
  readonly sentence?: string | undefined;
  readonly opened?: Opened | undefined;
  readonly labels?: readonly PullRequestLabel[] | undefined;
  readonly reviewers?: readonly HeadReviewer[] | undefined;
  readonly reviewerPicker?: HeadPicker | undefined;
  readonly labelPicker?: HeadPicker | undefined;
  readonly lines?: { readonly additions: number; readonly deletions: number } | undefined;
  readonly reading?: boolean | undefined;
  readonly placeholder?: string | undefined;
};

export type HeadStack = {
  readonly label: string;
  readonly menu: FieldMenu;
};

export type HeadPicker = {
  readonly label: string;
  readonly menu: FieldMenu | undefined;
};

export type HeadReviewer = {
  readonly by: Face;
  readonly state: ReviewState;
};

function BranchName({ name, wraps }: { readonly name: string; readonly wraps: boolean }) {
  const colors = useColors();

  return (
    <Text
      modifiers={[
        font({ textStyle: TYPE_ROLE.ROW_LINE, design: "monospaced" }),
        foregroundStyle(colors.TEXT_BODY),
        ...(wraps ? [] : [lineLimit(1)]),
      ]}
    >
      {name}
    </Text>
  );
}

function OpenedLine({ opened, wraps }: { readonly opened: Opened; readonly wraps: boolean }) {
  const colors = useColors();
  const face = useScaledSize(MARK_SIZE.FACE);
  const by = opened.by;
  const verb = by === undefined ? "Opened" : "opened";
  const now = Date.now();
  const tagged = by?.bot === true;

  const when =
    opened.mergedAt === null
      ? `${verb} ${agoText(opened.at, now)}`
      : `${verb} · merged ${agoText(opened.mergedAt, now)}`;

  return (
    <HStack spacing={GLYPH_GAP.COMPACT}>
      {by === undefined ? null : (
        <Avatar name={by.name} picture={by.picture} kind={by.kind} size={face} />
      )}
      {by === undefined || !tagged ? null : (
        <HStack spacing={SPACE.S1}>
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.ROW_LINE }),
              foregroundStyle(colors.TEXT_BODY),
              lineLimit(1),
            ]}
          >
            {by.name}
          </Text>
          <BotTag />
        </HStack>
      )}
      <Text modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), ...(wraps ? [] : [lineLimit(1)])]}>
        {by === undefined || tagged ? null : (
          <Text modifiers={[foregroundStyle(colors.TEXT_BODY)]}>{`${by.name} `}</Text>
        )}
        <Text modifiers={[foregroundStyle(colors.TEXT_MUTED)]}>{when}</Text>
      </Text>
    </HStack>
  );
}

const HEAD_FACES = 3;

const REVIEWERS_HEARD = "Reviewers";

const FACE_BADGE_GLYPHS = {
  [REVIEW_STATE.APPROVED]: GLYPH.CHECK,
  [REVIEW_STATE.CHANGES_REQUESTED]: GLYPH.REMOVE,
  [REVIEW_STATE.DISMISSED]: GLYPH.CHECK_SKIPPED,
  [REVIEW_STATE.COMMENTED]: GLYPH.COMMENT,
  [REVIEW_STATE.REQUESTED]: undefined,
} as const satisfies Record<ReviewState, Glyph | undefined>;

const FACE_BADGE_SCALE = 0.62;
const FACE_DOT_SCALE = 0.44;
const FACE_BADGE_GLYPH_SCALE = 0.62;

const FACE_BADGE_OUT = MARK_SIZE.BADGE_OUT;
const FACE_BADGE_RING = MARK_SIZE.BADGE_RING;

function ReviewerFace({
  reviewer,
  size,
}: {
  readonly reviewer: HeadReviewer;
  readonly size: number;
}) {
  const colors = useColors();
  const glyph = FACE_BADGE_GLYPHS[reviewer.state];
  const disc = size * (glyph === undefined ? FACE_DOT_SCALE : FACE_BADGE_SCALE);
  const ring = disc + FACE_BADGE_RING;

  return (
    <ZStack alignment="bottomTrailing" modifiers={[frame({ width: size, height: size })]}>
      <Avatar
        name={reviewer.by.name}
        picture={reviewer.by.picture}
        kind={reviewer.by.kind}
        size={size}
      />
      <ZStack
        modifiers={[
          frame({ width: ring, height: ring }),
          offset({ x: FACE_BADGE_OUT, y: FACE_BADGE_OUT }),
        ]}
      >
        <Circle modifiers={[foregroundStyle(colors.GROUND)]} />
        <Circle
          modifiers={[
            frame({ width: disc, height: disc }),
            foregroundStyle(toneColor(colors, REVIEW_LOOK[reviewer.state].tone)),
          ]}
        />
        {glyph === undefined ? null : (
          <Image
            {...glyphImage(glyph)}
            color={colors.GROUND}
            modifiers={[font({ size: disc * FACE_BADGE_GLYPH_SCALE, weight: "bold" })]}
          />
        )}
      </ZStack>
    </ZStack>
  );
}

function HeadReviewers({ reviewers }: { readonly reviewers: readonly HeadReviewer[] }) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.FACE);
  const drawn = reviewers.slice(0, HEAD_FACES);
  const rest = reviewers.length - drawn.length;
  const heard = reviewers.map(({ by, state }) => `${by.name}, ${REVIEW_WORDS[state]}`).join("; ");

  const faces = (
    <HStack spacing={GLYPH_GAP.COMPACT}>
      {drawn.map((reviewer) => (
        <ReviewerFace key={reviewer.by.name} reviewer={reviewer} size={size} />
      ))}
      {rest === 0 ? null : (
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.ROW_LINE }),
            monospacedDigit(),
            foregroundStyle(colors.TEXT_MUTED),
          ]}
        >
          {`+${rest}`}
        </Text>
      )}
    </HStack>
  );

  return (
    <Menu
      label={faces}
      modifiers={[
        buttonStyle("plain"),
        menuIndicator("hidden"),
        accessibilityLabel(REVIEWERS_HEARD),
        accessibilityValue(heard),
      ]}
    >
      {reviewers.map(({ by, state }) => (
        <SwiftUIButton
          key={by.name}
          {...menuActContent(
            by.name,
            REVIEW_LOOK[state].symbol,
            REVIEW_WORDS[state],
            toneColor(colors, REVIEW_LOOK[state].tone),
          )}
          onPress={() => undefined}
        />
      ))}
    </Menu>
  );
}

export function PullRequestHead({
  title,
  titleEdit,
  state,
  queued,
  stateLabel,
  stateMenu,
  stack,
  branches,
  sentence,
  opened,
  labels = [],
  reviewers = [],
  reviewerPicker,
  labelPicker,
  lines,
  reading = false,
  placeholder,
}: PullRequestHeadProps) {
  const colors = useColors();
  const inset = useRowInset();
  const large = useAccessibilitySize();
  const look = PULL_REQUEST_LOOK[pullRequestMarkState({ state, queued })];

  const branchGlyph = (
    <ToneGlyph
      glyph={GLYPH.BRANCH}
      tone={STATUS_TONE.NEUTRAL}
      textStyle={TYPE_ROLE.ROW_LINE}
      hidden
    />
  );

  const arrow = (
    <Text modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_MUTED)]}>
      {BRANCH_ARROW}
    </Text>
  );

  const labelChips = labels.map((label) => (
    <LabelChip key={label.name} name={label.name} color={label.color} />
  ));

  const reviewerChip =
    reviewerPicker === undefined ? null : (
      <FieldChip label={reviewerPicker.label} symbol={GLYPH.ADD} menu={reviewerPicker.menu} />
    );

  const labelChip =
    labelPicker === undefined ? null : (
      <FieldChip label={labelPicker.label} symbol={GLYPH.ADD} menu={labelPicker.menu} />
    );

  const chips = (
    <>
      <FieldChip
        label={stateLabel}
        mark={{ glyph: look.symbol, tone: look.tone }}
        menu={stateMenu}
      />
      {stack === undefined ? null : (
        <FieldChip label={stack.label} symbol={GLYPH.STACK} menu={stack.menu} />
      )}
    </>
  );

  const hasPeopleRight = reviewers.length > 0 || reviewerChip !== null;
  const hasLabelsRow = labels.length > 0 || labelChip !== null;

  return (
    <VStack
      alignment="leading"
      spacing={SPACE_OFF_GRID.S2_5}
      modifiers={[
        listRowBackground("clear"),
        listRowSeparator("hidden"),
        listRowInsets({
          leading: inset.lead,
          trailing: inset.margin,
          top: SPACE.S1,
          bottom: SPACE.S1,
        }),
        ...(placeholder === undefined
          ? []
          : [redacted(), accessibilityElement("ignore"), accessibilityLabel(placeholder)]),
      ]}
    >
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.PAGE_HEADING, weight: "semibold" }),
          foregroundStyle(colors.TEXT),
          accessibilityAddTraits(titleEdit === undefined ? ["isHeader"] : ["isHeader", "isButton"]),
          ...(titleEdit === undefined
            ? []
            : [onTapGesture(titleEdit.onPress), accessibilityHint(titleEdit.heard)]),
        ]}
      >
        {title}
      </Text>
      {large ? (
        <VStack alignment="leading" spacing={SPACE.S2}>
          {chips}
        </VStack>
      ) : (
        <HStack spacing={SPACE.S2}>{chips}</HStack>
      )}
      {!hasPeopleRight ? (
        opened === undefined ? null : (
          <OpenedLine opened={opened} wraps={large} />
        )
      ) : large || opened === undefined ? (
        <>
          {opened === undefined ? null : <OpenedLine opened={opened} wraps />}
          {large ? (
            <VStack alignment="leading" spacing={SPACE.S2}>
              {reviewers.length === 0 ? null : <HeadReviewers reviewers={reviewers} />}
              {reviewerChip}
            </VStack>
          ) : (
            <HStack spacing={SPACE.S2}>
              {reviewers.length === 0 ? null : <HeadReviewers reviewers={reviewers} />}
              {reviewerChip}
            </HStack>
          )}
        </>
      ) : (
        <HStack spacing={SPACE.S2}>
          <HStack modifiers={[layoutPriority(-1)]}>
            <OpenedLine opened={opened} wraps={false} />
          </HStack>
          {reviewers.length === 0 ? null : <HeadReviewers reviewers={reviewers} />}
          {reviewerChip}
        </HStack>
      )}
      {!hasLabelsRow ? null : large ? (
        <VStack alignment="leading" spacing={SPACE_OFF_GRID.S1_5}>
          {labelChips}
          {labelChip}
        </VStack>
      ) : labels.length === 0 ? (
        labelChip
      ) : (
        <HStack spacing={SPACE_OFF_GRID.S1_5}>
          <ScrollView axes="horizontal" showsIndicators={false}>
            <HStack spacing={SPACE_OFF_GRID.S1_5}>{labelChips}</HStack>
          </ScrollView>
          {labelChip}
        </HStack>
      )}
      {branches === undefined && reading ? (
        <HStack spacing={GLYPH_GAP.COMPACT} modifiers={[redacted(), accessibilityHidden()]}>
          {branchGlyph}
          <BranchName name={PULL_REQUEST_SKELETON.BRANCHES.base} wraps={false} />
          {arrow}
          <BranchName name={PULL_REQUEST_SKELETON.BRANCHES.head} wraps={false} />
        </HStack>
      ) : null}
      {branches === undefined ? null : large ? (
        <VStack alignment="leading" spacing={SPACE.S1}>
          <HStack spacing={GLYPH_GAP.COMPACT}>
            {branchGlyph}
            <BranchName name={branches.base} wraps />
          </HStack>
          <HStack spacing={GLYPH_GAP.COMPACT}>
            {arrow}
            <BranchName name={branches.head} wraps />
          </HStack>
          {lines === undefined ? null : (
            <LineCounts {...lines} textStyle={TYPE_ROLE.ROW_LINE} heard />
          )}
        </VStack>
      ) : (
        <HStack spacing={SPACE.S2}>
          <HStack spacing={GLYPH_GAP.COMPACT}>
            {branchGlyph}
            <BranchName name={branches.base} wraps={false} />
            {arrow}
            <BranchName name={branches.head} wraps={false} />
          </HStack>
          {lines === undefined ? null : (
            <LineCounts {...lines} textStyle={TYPE_ROLE.ROW_LINE} heard />
          )}
        </HStack>
      )}
      {sentence === undefined && !reading ? null : (
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.ROW_LINE }),
            foregroundStyle(colors.TEXT_MUTED),
            ...(sentence === undefined ? [redacted(), accessibilityHidden()] : []),
          ]}
        >
          {sentence ?? PULL_REQUEST_SKELETON.SENTENCE}
        </Text>
      )}
    </VStack>
  );
}

type MarkRowProps = {
  readonly id: string;
  readonly mark: MarkLook;
  readonly title: string;
  readonly detail?: string | undefined;
  readonly standing?: string | undefined;
  readonly face?: Face | undefined;
  readonly opens?: string | undefined;
  readonly pushes?: boolean | undefined;
  readonly count?: RowCount | undefined;
  readonly reading?: boolean | undefined;
  readonly onShown?: (() => void) | undefined;
};

function ShownRow({
  onShown,
  children,
}: {
  readonly onShown: () => void;
  readonly children: ReactElement;
}) {
  const [shown, show] = useState(false);

  useEffect(() => {
    if (shown) onShown();
  });

  const modifiers = useMemo(() => [onAppear(() => show(true)), onDisappear(() => show(false))], []);

  return <Group modifiers={modifiers}>{children}</Group>;
}

export type RowCount = {
  readonly words: string;
  readonly tone: StatusTone;
  readonly glyph?: Glyph | undefined;
  readonly heard: string;
};

function CountWords({ count }: { readonly count: RowCount }) {
  const colors = useColors();
  const ink = toneColor(colors, count.tone);

  return (
    <HStack spacing={GLYPH_GAP.COMPACT}>
      {count.glyph === undefined ? null : (
        <ToneGlyph glyph={count.glyph} tone={count.tone} textStyle={TYPE_ROLE.TIME} hidden />
      )}
      {count.words === "" ? null : (
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.TIME }),
            monospacedDigit(),
            foregroundStyle(ink),
            lineLimit(1),
          ]}
        >
          {count.words}
        </Text>
      )}
    </HStack>
  );
}

const OPENS_HEARD = {
  GITHUB: "Opens on GitHub",
  WEB: "Opens on the web",
} as const;

function opensHeard(address: string): string {
  const host = URL.canParse(address) ? new URL(address).hostname : "";

  return isGithubHost(host) ? OPENS_HEARD.GITHUB : OPENS_HEARD.WEB;
}

export function MarkRow({
  id,
  mark,
  title,
  detail,
  standing,
  face,
  opens,
  pushes,
  count,
  reading = false,
  onShown,
}: MarkRowProps) {
  const colors = useColors();
  const faceSize = useScaledSize(MARK_SIZE.FACE);
  const glyph = <ToneGlyph glyph={mark.symbol} tone={mark.tone} textStyle={TYPE_ROLE.ROW_TITLE} />;

  const avatar =
    face === undefined ? null : (
      <Avatar name={face.name} picture={face.picture} kind={face.kind} size={faceSize} />
    );

  const words =
    detail === undefined && !reading ? null : (
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.TIME }),
          monospacedDigit(),
          foregroundStyle(colors.TEXT_MUTED),
          lineLimit(1),
          ...(detail === undefined ? [redacted(), accessibilityHidden()] : []),
        ]}
      >
        {detail ?? PULL_REQUEST_SKELETON.COUNT}
      </Text>
    );

  const row: ReactElement = (
    <RowHead
      unread={false}
      faded={false}
      lead={glyph}
      beside={avatar}
      title={title}
      after={face?.bot === true ? <BotTag /> : undefined}
      ink={colors.TEXT_BODY}
      end={count === undefined ? words : <CountWords count={count} />}
      trail={
        opens !== undefined ? (
          <GoesMark goes={PUSH_ROW_GOES.OUT} />
        ) : pushes === true ? (
          <GoesMark goes={PUSH_ROW_GOES.PAGE} />
        ) : null
      }
    />
  );

  const framed = (
    <RowFrame
      id={id}
      row={row}
      heard={{
        label: title,
        value: [
          face?.bot === true && BOT_TAG_WORDS,
          standing !== detail && standing,
          detail,
          count?.heard,
          opens !== undefined && opensHeard(opens),
        ],
      }}
    />
  );

  return onShown === undefined ? framed : <ShownRow onShown={onShown}>{framed}</ShownRow>;
}

export function WriteNoteRow({
  words,
  said,
}: {
  readonly words: string;
  readonly said?: string | undefined;
}) {
  const colors = useColors();
  const inset = useRowInset();

  return (
    <HStack
      alignment="top"
      spacing={SPACE_OFF_GRID.S2_5}
      modifiers={[
        listRowBackground("clear"),
        listRowSeparator("hidden"),
        listRowInsets({
          leading: inset.lead,
          trailing: inset.margin,
          top: SPACE.S1,
          bottom: SPACE.S1,
        }),
      ]}
    >
      <ToneGlyph
        glyph={GLYPH.FAILED}
        tone={STATUS_TONE.ATTENTION}
        textStyle={TYPE_ROLE.ROW_LINE}
        hidden
      />
      <VStack alignment="leading" spacing={SPACE_OFF_GRID.S0_5}>
        <Text
          modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_BODY)]}
        >
          {words}
        </Text>
        {said === undefined ? null : (
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.ROW_LINE }),
              foregroundStyle(colors.TEXT_MUTED),
            ]}
          >
            {said}
          </Text>
        )}
      </VStack>
    </HStack>
  );
}

export interface MergeMethodChoice {
  readonly label: string;
  readonly on: boolean;
  readonly onPress: () => void;
}

export function MergeActRow({
  label,
  prominent,
  disabled: dimmed,
  methods = [],
  onPress,
}: {
  readonly label: string;
  readonly prominent: boolean;
  readonly disabled: boolean;
  readonly methods?: readonly MergeMethodChoice[];
  readonly onPress: () => void;
}) {
  const colors = useColors();
  const inset = useRowInset();

  const words = (
    <Text
      modifiers={[
        font({ textStyle: TYPE_ROLE.ROW_TITLE, weight: "semibold" }),
        foregroundStyle(prominent ? colors.ON_ACCENT : colors.TEXT),
        frame({ maxWidth: Number.POSITIVE_INFINITY }),
      ]}
    >
      {label}
    </Text>
  );

  const look = [
    buttonStyle(prominent ? "borderedProminent" : "bordered"),
    controlSize("regular"),
    tint(prominent ? colors.ACCENT : colors.TEXT),
    disabled(dimmed),
    listRowBackground("clear"),
    listRowSeparator("hidden"),
    listRowInsets({
      leading: inset.lead,
      trailing: inset.margin,
      top: SPACE.S1,
      bottom: SPACE.S2,
    }),
  ];

  const chooses = methods.length > 1;

  return (
    <Menu
      label={words}
      onPrimaryAction={onPress}
      modifiers={[...look, menuIndicator(chooses ? "visible" : "hidden")]}
    >
      {(chooses ? methods : []).map((method) => (
        <Toggle
          key={method.label}
          label={method.label}
          isOn={method.on}
          onIsOnChange={() => method.onPress()}
        />
      ))}
    </Menu>
  );
}
