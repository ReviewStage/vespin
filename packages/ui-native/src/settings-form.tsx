import {
  Capsule,
  Divider,
  Form,
  HStack,
  Image,
  LabeledContent,
  Menu,
  Overlay,
  ProgressView,
  Section,
  Spacer,
  Stepper,
  Button as SwiftUIButton,
  SwipeActions,
  Toggle,
  VStack,
} from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  Animation,
  accessibilityAddTraits,
  accessibilityElement,
  accessibilityHidden,
  accessibilityHint,
  accessibilityIdentifier,
  accessibilityLabel,
  accessibilityValue,
  alignmentGuide,
  animation,
  aspectRatio,
  background,
  buttonStyle,
  disabled,
  fixedSize,
  foregroundStyle,
  frame,
  lineLimit,
  listRowBackground,
  listRowInsets,
  listRowSeparator,
  listRowSpacing,
  listSectionSpacing,
  menuIndicator,
  menuStyle,
  monospacedDigit,
  offset,
  onGeometryChange,
  overlay,
  padding,
  progressViewStyle,
  resizable,
  scrollContentBackground,
  scrollDismissesKeyboard,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { AUTOMATION_RUN_STANDING } from "@repo/features/automation-list-model";
import type { IntegrationProvider } from "@repo/features/integration-wire";
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import type { ConnectAgent } from "@repo/features/write-via";
import { Array as Arr } from "effect";
import { type ReactElement, type ReactNode, useContext, useState } from "react";
import { useColorScheme } from "react-native";
import { useAccessibilitySize, useReduceMotion, useScaledSize } from "./accessibility.js";
import { addressWords } from "./address-words-model.js";
import { AppIconMark } from "./app-icon-mark.js";
import { BUTTON_LOOK, BUTTON_SIZE, Button } from "./button.js";
import { useCodeRuns } from "./code-runs.js";
import { codePieces } from "./code-runs-model.js";
import { DockEndRoom } from "./dock-end-room.js";
import { TRY_AGAIN_WORDS } from "./empty-state.js";
import { font } from "./font.js";
import { GLYPH, type Glyph, glyphImage } from "./glyph.js";
import { actContent, GlyphImage, LookIcon, menuActContent } from "./glyph-label.js";
import { BUZZ, buzz } from "./haptics.js";
import type { IntegrationMarkAsset } from "./integration-marks.js";
import { keepsPlace, type OpensOn, opensOnRow, softTopEdge } from "./interactions.js";
import { useRowInset } from "./layout-margin.js";
import {
  actionButton,
  choiceContent,
  RailWell,
  rowPlacement,
  useKeptInsetSelection,
} from "./list-row.js";
import { LoadingGrace } from "./loading-grace.js";
import { LongPressMenu } from "./long-press-menu.js";
import {
  Avatar,
  ConnectAppMark,
  FailedMark,
  HarnessMark,
  IntegrationMark,
  MANAGER_FACE_SEAT,
  MachineMark,
  ManagerFace,
  PrivateMark,
  RepositoryPicture,
  WorkingMark,
} from "./marks.js";
import {
  type AutomationRowProps,
  automationLastLine,
  LOADING_ROW_LOOK,
  type LoadingRowLook,
  type MemberRowProps,
  NativeAutomationRow,
  NativeLoadingRow,
  NativeMemberRow,
  NativeNoteRow,
  NativeScriptRow,
  NOTE_REMOVE,
  type NoteRowProps,
  noteRowMenu,
  type ScriptRowProps,
} from "./native-form-rows.js";
import { useServiceReached } from "./offline-read-model.js";
import { PickedCheck } from "./picked-check.js";
import { ProblemLine } from "./problem-line.js";
import { PUSH_ROW_GOES, type PushRowGoes } from "./push-row-goes.js";
import { useReadingColumn } from "./reading-width.js";
import { ListSection } from "./row-list.js";
import { ROW_HEAD_LOOK, useOnHomeColumn } from "./row-look.js";
import { CHOICE_MARK, type ChoiceMark, type MenuPhotoFile, markLook } from "./row-menu-model.js";
import { InRowListContext, RowGroupedContext } from "./row-open.js";
import { FOOTER_TONE } from "./section-look.js";
import { useSheetFit } from "./sheet-fit.js";
import { Text } from "./text.js";
import { type BrandColors, toneColor, useColors } from "./tokens/colors.js";
import {
  GLYPH_GAP,
  LEAD_COLUMN,
  MARK_SIZE,
  PRESS_SIZE,
  ROW_INSET,
  SPACE,
  SPACE_OFF_GRID,
} from "./tokens/space.js";
import { SYSTEM_COLOR, useSystemColors } from "./tokens/swipe-colors.js";
import { SYNTAX_COLORS } from "./tokens/syntax-colors.js";
import { TYPE_ROLE } from "./tokens/type.js";
import { type SwitcherWorkspace, WorkspaceTile } from "./workspace-tile.js";

export const FORM_SPACING = {
  REGULAR: "regular",
  COMPACT: "compact",
  CARDS: "cards",
} as const;

export type FormSpacing = (typeof FORM_SPACING)[keyof typeof FORM_SPACING];

const CARD_GAP = SPACE.S4;

const ACCOUNT_FACE_SIZE = MARK_SIZE.ACCOUNT_FACE;

const ROW_FACE_SIZE = MARK_SIZE.ROW_FACE;

const ACCOUNT_HEAD_FACE_SIZE = MARK_SIZE.HEAD_FACE;

const ROW_MORE_LABEL = "More";

const COPY_HINT = "Copies it";

const ROW_MORE_REACH = SPACE.S3;

const GLYPH_SIZE = MARK_SIZE.SETTINGS_GLYPH;

export const VALUE_INK = { type: "hierarchical", style: "secondary" } as const;
const GOES_INK = { type: "hierarchical", style: "tertiary" } as const;

export function GoesMark({ goes }: { readonly goes: PushRowGoes }) {
  return (
    <Image
      {...glyphImage(goes)}
      modifiers={[
        font({ textStyle: TYPE_ROLE.ROW_LINE, weight: "semibold" }),
        foregroundStyle(GOES_INK),
      ]}
    />
  );
}

function RowMoreMenu({
  acts,
  testId,
}: {
  readonly acts: readonly MenuRowAct[];
  readonly testId: string | undefined;
}) {
  return (
    <Menu
      label={
        <Image
          {...glyphImage(GLYPH.MORE)}
          modifiers={[
            foregroundStyle(VALUE_INK),
            frame({ width: PRESS_SIZE, height: PRESS_SIZE }),
            SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
          ]}
        />
      }
      modifiers={[
        menuStyle("button"),
        buttonStyle("plain"),
        menuIndicator("hidden"),
        padding({ vertical: -ROW_MORE_REACH, trailing: -ROW_MORE_REACH }),
        accessibilityLabel(ROW_MORE_LABEL),
        ...(testId === undefined ? [] : [accessibilityIdentifier(testId)]),
      ]}
    >
      <RowActs acts={acts} />
    </Menu>
  );
}

export function RowLead({ children }: { readonly children: ReactNode }) {
  const width = useScaledSize(MARK_SIZE.SETTINGS_LEAD);

  return <HStack modifiers={[frame({ width })]}>{children}</HStack>;
}

function spokenValue(...parts: readonly (string | undefined)[]) {
  const said = parts.filter((part) => part !== undefined && part.length > 0).join(", ");

  return said.length === 0 ? [] : [accessibilityValue(said)];
}

export function WordsAndEnd({
  words,
  end,
}: {
  readonly words: ReactNode;
  readonly end: ReactNode;
}) {
  const stacked = useAccessibilitySize();

  if (!stacked || end === null) {
    return (
      <>
        {words}
        <Spacer />
        {end}
      </>
    );
  }

  return (
    <>
      <VStack alignment="leading" spacing={SPACE.S1}>
        {words}
        {end}
      </VStack>
      <Spacer />
    </>
  );
}

export function PressedRow({
  label,
  value,
  onPress,
  children,
  testId,
  selected = false,
  disabled: off = false,
  ground = ROW_GROUND.RAISED,
}: {
  readonly ground?: RowGround | undefined;
  readonly label: string;
  readonly value?: readonly (string | undefined)[] | undefined;
  readonly onPress: () => void;
  readonly children: ReactElement;
  readonly testId?: string | undefined;
  readonly selected?: boolean | undefined;
  readonly disabled?: boolean | undefined;
}) {
  const colors = useColors();

  return (
    <SwiftUIButton
      onPress={onPress}
      modifiers={[
        accessibilityLabel(label),
        ...spokenValue(...(value ?? [])),
        ...(selected ? [accessibilityAddTraits(["isSelected"])] : []),
        ...rowGround(ground, colors),
        disabled(off),
        ...(testId === undefined ? [] : [accessibilityIdentifier(testId)]),
      ]}
    >
      {children}
    </SwiftUIButton>
  );
}

export function SettingsForm({
  clear = false,
  spacing = FORM_SPACING.REGULAR,
  unfolded = false,
  opensOn,
  children,
}: {
  readonly clear?: boolean | undefined;
  readonly spacing?: FormSpacing;
  readonly unfolded?: boolean | undefined;
  readonly opensOn?: OpensOn | undefined;
  readonly children: ReactNode;
}) {
  const colors = useColors();
  const reduceMotion = useReduceMotion();
  const sheetFit = useSheetFit();
  const reading = useReadingColumn();

  return (
    <Form
      modifiers={[
        ...reading.modifiers,
        ...(spacing === FORM_SPACING.REGULAR ? [] : [listSectionSpacing("compact")]),
        ...(spacing === FORM_SPACING.CARDS ? [listRowSpacing(CARD_GAP)] : []),
        ...(sheetFit === null ? [] : [sheetFit]),
        scrollContentBackground("hidden"),
        scrollDismissesKeyboard("immediately"),
        ...(clear ? [] : [background(colors.GROUPED)]),
        tint(colors.TEXT),
        font({ textStyle: TYPE_ROLE.ROW_TITLE }),
        softTopEdge(),
        keepsPlace(),
        ...(opensOn === undefined ? [] : [opensOnRow(opensOn)]),
        ...(reduceMotion ? [] : [animation(Animation.default, unfolded)]),
      ]}
    >
      {children}
      <DockEndRoom />
    </Form>
  );
}

type HeadRowProps = {
  readonly face: ReactNode;
  readonly name: string;
  readonly line: string;
  readonly shownLine?: string | undefined;
  readonly detail?: string | undefined;
  readonly onPress?: (() => void) | undefined;
  readonly testId?: string | undefined;
};

function HeadRow({ face, name, line, shownLine, detail, onPress, testId }: HeadRowProps) {
  const colors = useColors();

  const drawn = (
    <HStack
      spacing={SPACE.S3}
      modifiers={[
        listRowBackground(colors.RAISED),
        SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
      ]}
    >
      {face}
      <VStack alignment="leading" spacing={SPACE_OFF_GRID.S0_5}>
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.ROW_TITLE, weight: "semibold" }),
            foregroundStyle(colors.TEXT),
            alignmentGuide("listRowSeparatorLeading", 0),
          ]}
        >
          {name}
        </Text>
        <Text
          modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_BODY)]}
        >
          {shownLine ?? line}
        </Text>
        {detail === undefined ? null : (
          <Text
            modifiers={[font({ textStyle: TYPE_ROLE.TIME }), foregroundStyle(colors.TEXT_MUTED)]}
          >
            {detail}
          </Text>
        )}
      </VStack>
      {onPress === undefined ? null : (
        <>
          <Spacer />
          <GoesMark goes={PUSH_ROW_GOES.PAGE} />
        </>
      )}
    </HStack>
  );

  return onPress === undefined ? (
    drawn
  ) : (
    <PressedRow label={name} value={[line, detail]} onPress={onPress} testId={testId}>
      {drawn}
    </PressedRow>
  );
}

type AccountRowProps = {
  readonly name: string;
  readonly email: string;
  readonly picture?: string | undefined;
  readonly detail?: string | undefined;
  readonly onPress?: (() => void) | undefined;
};

export function AccountRow({ name, email, picture, detail, onPress }: AccountRowProps) {
  const faceSize = useScaledSize(ACCOUNT_FACE_SIZE);

  return (
    <HeadRow
      face={<Avatar name={name} picture={picture} size={faceSize} />}
      name={name}
      line={email}
      shownLine={addressWords(email)}
      detail={detail}
      onPress={onPress}
    />
  );
}

export function AccountHead({ name, email, picture, detail }: Omit<AccountRowProps, "onPress">) {
  const colors = useColors();

  return (
    <VStack
      spacing={SPACE.S1}
      modifiers={[
        frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "center" }),
        listRowBackground(colors.GROUPED),
        accessibilityElement("ignore"),
        accessibilityLabel(name),
        ...spokenValue(email, detail),
      ]}
    >
      <Avatar name={name} picture={picture} size={ACCOUNT_HEAD_FACE_SIZE} />
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.PAGE_HEADING, weight: "semibold" }),
          foregroundStyle(colors.TEXT),
        ]}
      >
        {name}
      </Text>
      <Text
        modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_MUTED)]}
      >
        {addressWords(email)}
      </Text>
      {detail === undefined ? null : (
        <Text modifiers={[font({ textStyle: TYPE_ROLE.TIME }), foregroundStyle(colors.TEXT_MUTED)]}>
          {detail}
        </Text>
      )}
    </VStack>
  );
}

export function WorkspaceRow({
  workspace,
  line,
  onPress,
  testId,
}: {
  readonly workspace: SwitcherWorkspace;
  readonly line: string;
  readonly onPress?: (() => void) | undefined;
  readonly testId?: string | undefined;
}) {
  const faceSize = useScaledSize(ACCOUNT_FACE_SIZE);

  return (
    <HeadRow
      face={<WorkspaceTile workspace={workspace} size={faceSize} />}
      name={workspace.name}
      line={line}
      onPress={onPress}
      testId={testId}
    />
  );
}

type PushRowProps = {
  readonly ground?: RowGround | undefined;
  readonly label: string;
  readonly symbol?: Glyph | undefined;
  readonly provider?: IntegrationProvider | undefined;
  readonly detail?: string | undefined;
  readonly goes: PushRowGoes;
  readonly onPress: () => void;
  readonly testId?: string | undefined;
};

export function PushRow({
  ground,
  label,
  symbol,
  provider,
  detail,
  goes,
  onPress,
  testId,
}: PushRowProps) {
  const colors = useColors();
  const leadSize = useScaledSize(LEAD_COLUMN.FORM.mark);

  return (
    <PressedRow ground={ground} label={label} value={[detail]} onPress={onPress} testId={testId}>
      <HStack
        spacing={SPACE_OFF_GRID.S2_5}
        modifiers={[SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle())]}
      >
        {provider !== undefined ? (
          <RowLead>
            <IntegrationMark provider={provider} size={leadSize} ink={colors.TEXT_MUTED} />
          </RowLead>
        ) : symbol === undefined ? null : (
          <RowLead>
            <Image {...glyphImage(symbol)} size={leadSize} color={colors.TEXT_MUTED} />
          </RowLead>
        )}
        <WordsAndEnd
          words={<Text modifiers={[foregroundStyle(colors.TEXT)]}>{label}</Text>}
          end={
            detail === undefined ? null : (
              <Text modifiers={[foregroundStyle(VALUE_INK)]}>{detail}</Text>
            )
          }
        />
        <GoesMark goes={goes} />
      </HStack>
    </PressedRow>
  );
}

const ROW_PICTURE_SIDE = MARK_SIZE.ROW_PICTURE;

export function PictureRow({
  label,
  picture,
  heard,
  detail,
  onPress,
  testId,
  disabled: off = false,
}: {
  readonly label: string;
  readonly disabled?: boolean | undefined;
  readonly picture?: ((side: number) => ReactElement) | undefined;
  readonly heard?: string | undefined;
  readonly detail?: string | undefined;
  readonly onPress: () => void;
  readonly testId?: string | undefined;
}) {
  const colors = useColors();
  const side = useScaledSize(ROW_PICTURE_SIDE);

  return (
    <PressedRow
      label={label}
      value={[heard ?? detail]}
      onPress={onPress}
      testId={testId}
      disabled={off}
    >
      <HStack
        spacing={SPACE_OFF_GRID.S2_5}
        modifiers={[SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle())]}
      >
        <WordsAndEnd
          words={<Text modifiers={[foregroundStyle(colors.TEXT)]}>{label}</Text>}
          end={
            picture === undefined ? (
              detail === undefined ? null : (
                <Text modifiers={[foregroundStyle(VALUE_INK)]}>{detail}</Text>
              )
            ) : (
              picture(side)
            )
          }
        />
        <GoesMark goes={PUSH_ROW_GOES.PAGE} />
      </HStack>
    </PressedRow>
  );
}

type ToggleRowProps = {
  readonly label: string;
  readonly symbol?: Glyph | undefined;
  readonly mark?: IntegrationMarkAsset | undefined;
  readonly detail?: string | undefined;
  readonly on: boolean;
  readonly disabled?: boolean | undefined;
  readonly onChange: (on: boolean) => void;
  readonly testId?: string | undefined;
  readonly link?: ToggleRowLink | undefined;
};

interface ToggleRowLink {
  readonly label: string;
  readonly onPress: () => void;
}

export function ToggleRow({
  label,
  symbol,
  mark,
  detail,
  on,
  disabled: off = false,
  onChange,
  testId,
  link,
}: ToggleRowProps) {
  const colors = useColors();
  const ground = listRowBackground(colors.RAISED);
  const leadSize = useScaledSize(LEAD_COLUMN.FORM.mark);
  const words = <Text modifiers={[foregroundStyle(colors.TEXT)]}>{label}</Text>;

  const named =
    symbol === undefined ? (
      words
    ) : (
      <HStack spacing={SPACE_OFF_GRID.S2_5}>
        <RowLead>
          <Image
            {...glyphImage(symbol)}
            size={leadSize}
            color={colors.TEXT_MUTED}
            modifiers={[accessibilityHidden()]}
          />
        </RowLead>
        {words}
      </HStack>
    );

  const toggle = (
    <Toggle
      isOn={on}
      onIsOnChange={onChange}
      modifiers={[
        tint(colors.ACCENT),
        disabled(off),
        ...(link === undefined ? [ground] : []),
        ...(testId === undefined ? [] : [accessibilityIdentifier(testId)]),
      ]}
    >
      {mark === undefined ? (
        named
      ) : (
        <ConnectionBody
          lead={<ConnectionMark mark={mark} />}
          name={label}
          lines={detail === undefined ? [] : [{ text: detail }]}
          end={null}
        />
      )}
      {mark !== undefined || detail === undefined ? null : (
        <Text
          modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_MUTED)]}
        >
          {detail}
        </Text>
      )}
    </Toggle>
  );

  if (link === undefined) return toggle;

  return (
    <VStack alignment="leading" spacing={SPACE_OFF_GRID.S2_5} modifiers={[ground]}>
      {toggle}
      <SwiftUIButton onPress={link.onPress} modifiers={[buttonStyle("plain")]}>
        <Text modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT)]}>
          {link.label}
        </Text>
      </SwiftUIButton>
    </VStack>
  );
}

export function StepperRow({
  label,
  value,
  step,
  min,
  max,
  disabled: off = false,
  onChange,
}: {
  readonly label: string;
  readonly value: number;
  readonly step: number;
  readonly min: number;
  readonly max: number;
  readonly disabled?: boolean | undefined;
  readonly onChange: (value: number) => void;
}) {
  const colors = useColors();

  return (
    <Stepper
      label={label}
      value={value}
      step={step}
      min={min}
      max={max}
      onValueChange={onChange}
      modifiers={[
        listRowBackground(colors.RAISED),
        foregroundStyle(colors.TEXT),
        monospacedDigit(),
        disabled(off),
      ]}
    />
  );
}

interface LoadingRowProps {
  readonly words: string;
  readonly look?: LoadingRowLook | undefined;
  readonly ground?: RowGround | undefined;
}

function LoadingRowMark({ words, look = LOADING_ROW_LOOK.BARE, ground }: LoadingRowProps) {
  const colors = useColors();
  const listed = useContext(InRowListContext);

  if (listed) return <NativeLoadingRow words={words} look={look} carded={ground !== undefined} />;

  if (look === LOADING_ROW_LOOK.BARE) {
    return (
      <ProgressView
        modifiers={[
          frame({ maxWidth: Number.POSITIVE_INFINITY }),
          tint(colors.TEXT_MUTED),
          accessibilityLabel(words),
          ...(ground === undefined
            ? [listRowBackground("clear"), listRowSeparator("hidden")]
            : rowGround(ground, colors)),
        ]}
      />
    );
  }

  return (
    <HStack spacing={SPACE_OFF_GRID.S2_5} modifiers={[listRowBackground(colors.RAISED)]}>
      <ProgressView modifiers={[tint(colors.TEXT_MUTED)]} />
      <Text modifiers={[foregroundStyle(colors.TEXT_MUTED)]}>{words}</Text>
    </HStack>
  );
}

export function LoadingRow(props: LoadingRowProps) {
  return (
    <LoadingGrace>
      <LoadingRowMark {...props} />
    </LoadingGrace>
  );
}

export function ValueRow({
  ground = ROW_GROUND.RAISED,
  label,
  value,
}: {
  readonly ground?: RowGround | undefined;
  readonly label: string;
  readonly value: string;
}) {
  const colors = useColors();

  return (
    <LabeledContent label={label} modifiers={rowGround(ground, colors)}>
      <Text modifiers={[foregroundStyle(VALUE_INK)]}>{value}</Text>
    </LabeledContent>
  );
}

const METER_MARK = { WIDTH: SPACE_OFF_GRID.S0_5, HEIGHT: SPACE_OFF_GRID.S2_5 } as const;

function MeterMark({ share, room }: { readonly share: number; readonly room: number }) {
  const colors = useColors();
  const furthest = room - METER_MARK.WIDTH;

  return (
    <Capsule
      modifiers={[
        foregroundStyle(colors.TEXT_MUTED),
        frame({ width: METER_MARK.WIDTH, height: METER_MARK.HEIGHT }),
        offset({ x: Math.min(share * room, furthest) }),
      ]}
    />
  );
}

export function MeterRow({
  ground = ROW_GROUND.RAISED,
  label,
  value,
  share,
  full,
  mark,
  line,
}: {
  readonly ground?: RowGround | undefined;
  readonly label: string;
  readonly value: string;
  readonly share: number;
  readonly full: boolean;
  readonly mark?: { readonly share: number; readonly heard: string } | undefined;
  readonly line?: string | undefined;
}) {
  const colors = useColors();
  const [room, setRoom] = useState<number | undefined>(undefined);

  return (
    <VStack
      alignment="leading"
      spacing={SPACE_OFF_GRID.S1_5}
      modifiers={[
        ...rowGround(ground, colors),
        accessibilityElement("ignore"),
        accessibilityLabel(label),
        ...spokenValue(value, line, mark?.heard),
      ]}
    >
      <HStack>
        <Text modifiers={[foregroundStyle(colors.TEXT)]}>{label}</Text>
        <Spacer />
        <Text modifiers={[foregroundStyle(VALUE_INK), monospacedDigit()]}>{value}</Text>
      </HStack>
      <Overlay alignment="leading">
        <ProgressView
          value={Math.min(share, 1)}
          modifiers={[
            progressViewStyle("linear"),
            tint(full ? colors.ATTENTION : colors.WORKING),
            onGeometryChange(({ width }) => setRoom(width)),
          ]}
        />
        <Overlay.Content>
          {mark === undefined || room === undefined ? null : (
            <MeterMark share={mark.share} room={room} />
          )}
        </Overlay.Content>
      </Overlay>
      {line === undefined ? null : (
        <Text
          modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_MUTED)]}
        >
          {line}
        </Text>
      )}
    </VStack>
  );
}

export function CodeRow({
  code,
  spelled = true,
  testId,
}: {
  readonly code: string;
  readonly spelled?: boolean | undefined;
  readonly testId?: string;
}) {
  const colors = useColors();
  const letters = [...code].filter((letter) => letter !== "-").join(" ");

  return (
    <Text
      modifiers={[
        font({ textStyle: TYPE_ROLE.PAGE_HEADING, design: "monospaced", weight: "semibold" }),
        foregroundStyle(colors.TEXT),
        listRowBackground(colors.RAISED),
        accessibilityLabel(spelled ? letters : code),
        ...(testId === undefined ? [] : [accessibilityIdentifier(testId)]),
      ]}
    >
      {code}
    </Text>
  );
}

type CopyRowProps = {
  readonly step?: number | undefined;
  readonly label: string;
  readonly code: string;
  readonly line?: string | undefined;
  readonly onCopy: () => void;
  readonly testId?: string | undefined;
};

export function CopyRow({ step, label, code, line, onCopy, testId }: CopyRowProps) {
  const colors = useColors();
  const copySize = useScaledSize(GLYPH_SIZE);

  return (
    <SwiftUIButton
      onPress={onCopy}
      modifiers={[
        accessibilityLabel(label),
        ...spokenValue(code, line),
        accessibilityHint(COPY_HINT),
        listRowBackground(colors.RAISED),
        ...(testId === undefined ? [] : [accessibilityIdentifier(testId)]),
      ]}
    >
      <HStack
        spacing={SPACE_OFF_GRID.S2_5}
        alignment="firstTextBaseline"
        modifiers={[SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle())]}
      >
        {step === undefined ? null : (
          <RowLead>
            <Text modifiers={[foregroundStyle(colors.TEXT_MUTED)]}>{String(step)}</Text>
          </RowLead>
        )}
        <VStack alignment="leading" spacing={SPACE.S1}>
          <Text
            modifiers={[foregroundStyle(colors.TEXT), alignmentGuide("listRowSeparatorLeading", 0)]}
          >
            {label}
          </Text>
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.ROW_LINE, design: "monospaced" }),
              foregroundStyle(colors.TEXT_BODY),
            ]}
          >
            {code}
          </Text>
          {line === undefined ? null : (
            <Text
              modifiers={[
                font({ textStyle: TYPE_ROLE.ROW_LINE }),
                foregroundStyle(colors.TEXT_MUTED),
              ]}
            >
              {line}
            </Text>
          )}
        </VStack>
        <Spacer />
        <Image {...glyphImage(GLYPH.COPY)} size={copySize} color={colors.TEXT_MUTED} />
      </HStack>
    </SwiftUIButton>
  );
}

export function ScriptRow(props: ScriptRowProps) {
  return useContext(InRowListContext) ? (
    <NativeScriptRow {...props} />
  ) : (
    <SwiftScriptRow {...props} />
  );
}

function SwiftScriptRow({ name, script, language }: ScriptRowProps) {
  const colors = useColors();
  const syntax = useColorScheme() === "dark" ? SYNTAX_COLORS.DARK : SYNTAX_COLORS.LIGHT;
  const runs = useCodeRuns(script, language);

  return (
    <VStack
      alignment="leading"
      spacing={SPACE.S1}
      modifiers={[listRowBackground(colors.RAISED), accessibilityElement("combine")]}
    >
      {name === undefined ? null : <Text modifiers={[foregroundStyle(colors.TEXT)]}>{name}</Text>}
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.ROW_LINE, design: "monospaced" }),
          foregroundStyle(colors.TEXT_BODY),
        ]}
      >
        {runs.length === 0
          ? script
          : codePieces(script, runs).map(({ start, text, style }) => {
              const ink = style === undefined ? undefined : syntax[style];

              return (
                <Text key={start} modifiers={ink === undefined ? [] : [foregroundStyle(ink)]}>
                  {text}
                </Text>
              );
            })}
      </Text>
    </VStack>
  );
}

export const ROW_GROUND = {
  RAISED: "raised",
  SYSTEM: "system",
} as const;

export type RowGround = (typeof ROW_GROUND)[keyof typeof ROW_GROUND];

function rowGround(ground: RowGround, colors: BrandColors) {
  return ground === ROW_GROUND.SYSTEM ? [] : [listRowBackground(colors.RAISED)];
}

type ActionRowProps = {
  readonly ground?: RowGround | undefined;
  readonly label: string;
  readonly symbol?: Glyph | undefined;
  readonly destructive?: boolean | undefined;
  readonly disabled?: boolean | undefined;
  readonly heard?: string | undefined;
  readonly detail?: string | undefined;
  readonly centered?: boolean | undefined;
  readonly fills?: boolean | undefined;
  readonly onPress: () => void;
  readonly testId?: string | undefined;
};

function ActionFace({
  label,
  symbol,
  detail,
}: {
  readonly label: string;
  readonly symbol: Glyph | undefined;
  readonly detail?: string | undefined;
}) {
  const colors = useColors();

  return (
    <HStack spacing={SPACE_OFF_GRID.S2_5} alignment="firstTextBaseline">
      {symbol === undefined ? null : (
        <RowLead>
          <GlyphImage glyph={symbol} />
        </RowLead>
      )}
      <VStack alignment="leading" spacing={0}>
        <Text modifiers={[alignmentGuide("listRowSeparatorLeading", 0)]}>{label}</Text>
        {detail === undefined ? null : (
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.ROW_LINE }),
              foregroundStyle(colors.TEXT_MUTED),
            ]}
          >
            {detail}
          </Text>
        )}
      </VStack>
    </HStack>
  );
}

function FilledFace({ children }: { readonly children: ReactElement }) {
  return (
    <HStack
      modifiers={[
        frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
        SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
      ]}
    >
      {children}
    </HStack>
  );
}

export function ActionRow({
  label,
  symbol,
  destructive = false,
  disabled: off = false,
  heard = label,
  detail,
  centered = false,
  fills = false,
  ground = ROW_GROUND.RAISED,
  onPress,
  testId,
}: ActionRowProps) {
  const colors = useColors();
  const role = destructive ? "destructive" : "default";

  const modifiers = [
    ...rowGround(ground, colors),
    disabled(off),
    accessibilityLabel(heard),
    ...(detail === undefined ? [] : [accessibilityValue(detail)]),
    ...(testId === undefined ? [] : [accessibilityIdentifier(testId)]),
  ];

  if (centered) {
    return (
      <SwiftUIButton role={role} onPress={onPress} modifiers={modifiers}>
        <Text modifiers={[frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "center" })]}>
          {label}
        </Text>
      </SwiftUIButton>
    );
  }

  if (fills) {
    return (
      <SwiftUIButton role={role} onPress={onPress} modifiers={modifiers}>
        <FilledFace>
          <ActionFace label={label} symbol={symbol} detail={detail} />
        </FilledFace>
      </SwiftUIButton>
    );
  }

  if (symbol === undefined && detail === undefined) {
    return <SwiftUIButton label={label} role={role} onPress={onPress} modifiers={modifiers} />;
  }

  return (
    <SwiftUIButton role={role} onPress={onPress} modifiers={modifiers}>
      <ActionFace label={label} symbol={symbol} detail={detail} />
    </SwiftUIButton>
  );
}

export function ButtonsRow({ children }: { readonly children: ReactNode }) {
  return (
    <VStack
      spacing={SPACE_OFF_GRID.S2_5}
      modifiers={[
        listRowBackground("clear"),
        listRowSeparator("hidden"),
        listRowInsets({ leading: 0, trailing: 0, top: 0, bottom: 0 }),
      ]}
    >
      {children}
    </VStack>
  );
}

export function ReadFailedSection({
  title,
  words,
  onRetry,
}: {
  readonly title?: string | undefined;
  readonly words: string;
  readonly onRetry: () => void;
}) {
  const reached = useServiceReached();

  return (
    <ListSection title={title} footer={words} footerTone={FOOTER_TONE.READ_FAILED}>
      {reached ? <ActionRow label={TRY_AGAIN_WORDS} onPress={onRetry} /> : null}
    </ListSection>
  );
}

export type PickOption = {
  readonly id: string;
  readonly label: string;
  readonly hint?: string | undefined;
  readonly lock?: string | undefined;
  readonly symbol?: Glyph | undefined;
  readonly mark?: ReactNode | undefined;
  readonly lead?: ChoiceMark | undefined;
  readonly act?: string | undefined;
  readonly disabled?: boolean | undefined;
};

type PickRowsProps = {
  readonly options: readonly PickOption[];
  readonly picked: string | readonly string[] | undefined;
  readonly onPick: (id: string) => void;
};

function LeadMark({ lead }: { readonly lead: ChoiceMark }) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.GLYPH);

  switch (lead.kind) {
    case CHOICE_MARK.REPOSITORY:
      return <RepositoryPicture repository={lead.repository} size={size} />;
    case CHOICE_MARK.APP:
      return <ConnectAppMark agent={lead.agent} size={size} />;
    case CHOICE_MARK.HARNESS:
      return <HarnessMark provider={lead.provider} size={size} />;
    default:
      return <LookIcon look={markLook(lead)} toneInk={(tone) => toneColor(colors, tone)} />;
  }
}

export function PickRows({ options, picked, onPick }: PickRowsProps) {
  const colors = useColors();
  const pickedIds: readonly (string | undefined)[] = [picked].flat();

  return (
    <>
      {options.map((option) => (
        <SwiftUIButton
          key={option.id}
          onPress={() => {
            if (Arr.isArray(picked) || option.id !== picked) buzz(BUZZ.SELECTION);
            onPick(option.id);
          }}
          modifiers={[
            accessibilityLabel(option.label),
            ...spokenValue(option.lock, option.hint),
            ...(pickedIds.includes(option.id) ? [accessibilityAddTraits(["isSelected"])] : []),
            disabled(option.disabled === true),
            listRowBackground(colors.RAISED),
          ]}
        >
          <HStack
            spacing={SPACE_OFF_GRID.S2_5}
            modifiers={[SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle())]}
          >
            {option.mark ??
              (option.lead === undefined ? null : <LeadMark lead={option.lead} />) ??
              (option.symbol === undefined ? null : (
                <Image {...glyphImage(option.symbol)} color={colors.TEXT_MUTED} />
              ))}
            <HStack spacing={GLYPH_GAP.REGULAR}>
              <VStack alignment="leading" spacing={SPACE_OFF_GRID.S0_5}>
                <Text
                  modifiers={[
                    foregroundStyle(option.disabled === true ? colors.TEXT_MUTED : colors.TEXT),
                  ]}
                >
                  {option.label}
                </Text>
                {option.hint === undefined ? null : (
                  <Text
                    modifiers={[
                      font({ textStyle: TYPE_ROLE.ROW_LINE }),
                      foregroundStyle(colors.TEXT_MUTED),
                    ]}
                  >
                    {option.hint}
                  </Text>
                )}
              </VStack>
              {option.lock === undefined ? null : <PrivateMark />}
            </HStack>
            <Spacer />
            {pickedIds.includes(option.id) ? <PickedCheck /> : null}
          </HStack>
        </SwiftUIButton>
      ))}
    </>
  );
}

export type WorkspacePickOption = {
  readonly workspace: SwitcherWorkspace;
  readonly line: string | undefined;
  readonly disabled: boolean;
};

type WorkspacePickRowsProps = {
  readonly options: readonly WorkspacePickOption[];
  readonly picked: string | undefined;
  readonly onPick: (id: string) => void;
};

export function WorkspacePickRows({ options, picked, onPick }: WorkspacePickRowsProps) {
  const colors = useColors();
  const faceSize = useScaledSize(ROW_FACE_SIZE);

  return (
    <>
      {options.map(({ workspace, line, disabled: off }) => (
        <SwiftUIButton
          key={workspace.id}
          onPress={() => {
            if (workspace.id !== picked) buzz(BUZZ.SELECTION);
            onPick(workspace.id);
          }}
          modifiers={[
            accessibilityLabel(workspace.name),
            ...(line === undefined ? [] : [accessibilityValue(line)]),
            ...(workspace.id === picked ? [accessibilityAddTraits(["isSelected"])] : []),
            disabled(off),
            listRowBackground(colors.RAISED),
          ]}
        >
          <HStack
            spacing={SPACE_OFF_GRID.S2_5}
            modifiers={[SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle())]}
          >
            <WorkspaceTile workspace={workspace} size={faceSize} />
            <VStack alignment="leading" spacing={0}>
              <Text modifiers={[foregroundStyle(off ? colors.TEXT_MUTED : colors.TEXT)]}>
                {workspace.name}
              </Text>
              {line === undefined ? null : (
                <Text
                  modifiers={[
                    font({ textStyle: TYPE_ROLE.ROW_LINE }),
                    foregroundStyle(colors.TEXT_MUTED),
                  ]}
                >
                  {line}
                </Text>
              )}
            </VStack>
            <Spacer />
            {workspace.id === picked ? <PickedCheck /> : null}
          </HStack>
        </SwiftUIButton>
      ))}
    </>
  );
}

export type PersonPickOption = {
  readonly id: string;
  readonly name: string;
  readonly picture?: string | undefined;
  readonly workspace?: SwitcherWorkspace | undefined;
  readonly line: string | undefined;
  readonly disabled: boolean;
};

type PersonPickRowsProps = {
  readonly options: readonly PersonPickOption[];
  readonly onPick: (id: string) => void;
};

export function PersonPickRows({ options, onPick }: PersonPickRowsProps) {
  const colors = useColors();
  const faceSize = useScaledSize(ROW_FACE_SIZE);

  return (
    <>
      {options.map(({ id, name, picture, workspace, line, disabled: off }) => (
        <SwiftUIButton
          key={id}
          onPress={() => {
            buzz(BUZZ.SELECTION);
            onPick(id);
          }}
          modifiers={[
            accessibilityLabel(name),
            ...(line === undefined ? [] : [accessibilityValue(line)]),
            disabled(off),
            listRowBackground(colors.RAISED),
          ]}
        >
          <HStack
            spacing={SPACE_OFF_GRID.S2_5}
            modifiers={[SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle())]}
          >
            {workspace === undefined ? (
              <Avatar name={name} id={id} picture={picture} size={faceSize} />
            ) : (
              <WorkspaceTile workspace={workspace} size={faceSize} />
            )}
            <VStack alignment="leading" spacing={0}>
              <Text modifiers={[foregroundStyle(off ? colors.TEXT_MUTED : colors.TEXT)]}>
                {name}
              </Text>
              {line === undefined ? null : (
                <Text
                  modifiers={[
                    font({ textStyle: TYPE_ROLE.ROW_LINE }),
                    foregroundStyle(colors.TEXT_MUTED),
                  ]}
                >
                  {addressWords(line)}
                </Text>
              )}
            </VStack>
            <Spacer />
          </HStack>
        </SwiftUIButton>
      ))}
    </>
  );
}

export interface MenuRowAct {
  readonly label: string;
  readonly mark?: ChoiceMark | undefined;
  readonly detail?: string | undefined;
  readonly symbol?: Glyph | undefined;
  readonly destructive?: boolean | undefined;
  readonly onPress: () => void;
}

export type MemberRowAct = MenuRowAct;

export function MemberRow(props: MemberRowProps) {
  return useContext(InRowListContext) ? (
    <NativeMemberRow {...props} />
  ) : (
    <SwiftMemberRow {...props} />
  );
}

function SwiftMemberRow({ id, name, line, picture, role, onOpen }: MemberRowProps) {
  const colors = useColors();
  const inset = useRowInset();
  const grouped = useContext(RowGroupedContext);
  const home = useOnHomeColumn();
  const placed = grouped || home;

  const faceSize = useScaledSize(
    grouped ? MARK_SIZE.ROW_RAIL : home ? ROW_HEAD_LOOK.AGENTS.mark : ROW_FACE_SIZE,
  );

  const selection = useKeptInsetSelection(id);

  const content = (
    <HStack
      spacing={home ? ROW_HEAD_LOOK.AGENTS.gap : SPACE_OFF_GRID.S2_5}
      modifiers={[
        SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
        ...(placed ? [] : selection.fill),
      ]}
    >
      <Avatar name={name} picture={picture} size={faceSize} />
      <WordsAndEnd
        words={
          <VStack alignment="leading" spacing={0}>
            <Text
              modifiers={[
                foregroundStyle(colors.TEXT),
                ...(placed ? [] : [alignmentGuide("listRowSeparatorLeading", 0)]),
              ]}
            >
              {name}
            </Text>
            <Text
              modifiers={[
                font({ textStyle: TYPE_ROLE.ROW_LINE }),
                foregroundStyle(colors.TEXT_MUTED),
              ]}
            >
              {addressWords(line)}
            </Text>
          </VStack>
        }
        end={
          role === undefined ? null : <Text modifiers={[foregroundStyle(VALUE_INK)]}>{role}</Text>
        }
      />
      {!placed ? <GoesMark goes={PUSH_ROW_GOES.PAGE} /> : null}
    </HStack>
  );

  if (placed) {
    return (
      <SwiftUIButton
        onPress={onOpen}
        modifiers={[
          ...rowPlacement(colors, inset, {
            dot: false,
            selected: selection.selected,
            grouped,
            column: ROW_HEAD_LOOK.AGENTS.column,
            vertical: home ? ROW_HEAD_LOOK.AGENTS.vertical : ROW_INSET.VERTICAL,
            rule: !home,
          }),
          buttonStyle("borderless"),
          accessibilityLabel(name),
          ...spokenValue(line, role),
          ...(selection.selected ? [accessibilityAddTraits(["isSelected"])] : []),
        ]}
      >
        {content}
      </SwiftUIButton>
    );
  }

  return (
    <PressedRow label={name} value={[line, role]} onPress={onOpen} selected={selection.selected}>
      {content}
    </PressedRow>
  );
}

type FollowerRowProps = {
  readonly name: string;
  readonly id: string;
  readonly picture?: string | undefined;
  readonly role?: string | undefined;
  readonly machines: boolean;
  readonly heard: string;
};

export function FollowerRow({ name, id, picture, role, machines, heard }: FollowerRowProps) {
  const colors = useColors();
  const faceSize = useScaledSize(ROW_FACE_SIZE);

  return (
    <HStack
      spacing={SPACE_OFF_GRID.S2_5}
      modifiers={[
        listRowBackground(colors.RAISED),
        accessibilityElement("ignore"),
        accessibilityLabel(name),
        ...spokenValue(role, heard),
      ]}
    >
      <Avatar name={name} id={id} picture={picture} size={faceSize} />
      <Text modifiers={[foregroundStyle(colors.TEXT)]}>{name}</Text>
      {role === undefined ? null : (
        <Text modifiers={[foregroundStyle(colors.TEXT_MUTED)]}>{role}</Text>
      )}
      <Spacer />
      {machines ? <Image {...glyphImage(GLYPH.MAC)} color={colors.TEXT_MUTED} /> : null}
    </HStack>
  );
}

function RowActs({ acts }: { readonly acts: readonly MenuRowAct[] }) {
  const colors = useColors();

  return acts.map((act) => (
    <SwiftUIButton
      key={`${act.label} ${act.detail ?? ""}`}
      {...(act.mark === undefined
        ? menuActContent(act.label, act.symbol, act.detail)
        : choiceContent({ label: act.label, mark: act.mark, detail: act.detail }, colors))}
      role={act.destructive === true ? "destructive" : "default"}
      onPress={act.onPress}
    />
  ));
}

type MenuRowProps = {
  readonly label: string;
  readonly symbol?: Glyph | undefined;
  readonly lead?: ChoiceMark | undefined;
  readonly person?: { readonly id: string; readonly picture: string | undefined } | undefined;
  readonly workspace?: SwitcherWorkspace | undefined;
  readonly detail?: string | undefined;
  readonly value?: string | undefined;
  readonly acts: readonly MenuRowAct[];
};

export function MenuRow({
  label,
  symbol,
  lead,
  person,
  workspace,
  detail,
  value,
  acts,
}: MenuRowProps) {
  const colors = useColors();
  const glyphSize = useScaledSize(GLYPH_SIZE);
  const personSize = useScaledSize(ACCOUNT_FACE_SIZE);

  const faced = person !== undefined || workspace !== undefined;

  const face = (
    <HStack spacing={SPACE_OFF_GRID.S2_5}>
      {person !== undefined ? (
        <Avatar name={label} id={person.id} picture={person.picture} size={personSize} />
      ) : workspace !== undefined ? (
        <WorkspaceTile workspace={workspace} size={personSize} />
      ) : lead !== undefined ? (
        <RowLead>
          <LeadMark lead={lead} />
        </RowLead>
      ) : symbol !== undefined ? (
        <RowLead>
          <Image {...glyphImage(symbol)} size={glyphSize} color={colors.TEXT_MUTED} />
        </RowLead>
      ) : null}
      <WordsAndEnd
        words={
          <VStack alignment="leading" spacing={faced ? SPACE.S1 : 0}>
            <Text
              modifiers={[
                foregroundStyle(colors.TEXT),
                ...(faced ? [alignmentGuide("listRowSeparatorLeading", 0)] : []),
              ]}
            >
              {label}
            </Text>
            {detail === undefined ? null : (
              <Text
                modifiers={[
                  font({ textStyle: TYPE_ROLE.ROW_LINE }),
                  foregroundStyle(colors.TEXT_MUTED),
                ]}
              >
                {person === undefined ? detail : addressWords(detail)}
              </Text>
            )}
          </VStack>
        }
        end={
          value === undefined ? null : <Text modifiers={[foregroundStyle(VALUE_INK)]}>{value}</Text>
        }
      />
      {!faced || acts.length === 0 ? null : (
        <Image
          {...glyphImage(GLYPH.MORE)}
          modifiers={[foregroundStyle(VALUE_INK), accessibilityHidden()]}
        />
      )}
    </HStack>
  );

  const heard = [accessibilityLabel(label), ...spokenValue(detail, value)];

  if (acts.length === 0) {
    return <VStack modifiers={[listRowBackground(colors.RAISED), ...heard]}>{face}</VStack>;
  }

  return (
    <Menu label={face} modifiers={[listRowBackground(colors.RAISED), ...heard]}>
      <RowActs acts={acts} />
    </Menu>
  );
}

export function ActionMenuRow({
  label,
  symbol,
  acts,
  ground = ROW_GROUND.RAISED,
  testId,
}: {
  readonly label: string;
  readonly symbol: Glyph;
  readonly acts: readonly MenuRowAct[];
  readonly ground?: RowGround;
  readonly testId: string;
}) {
  const colors = useColors();

  return (
    <Menu
      label={
        <FilledFace>
          <ActionFace label={label} symbol={symbol} />
        </FilledFace>
      }
      modifiers={[
        ...rowGround(ground, colors),
        accessibilityLabel(label),
        accessibilityIdentifier(testId),
      ]}
    >
      <RowActs acts={acts} />
    </Menu>
  );
}

type SwiftNoteRowProps = NoteRowProps & { readonly ground?: RowGround | undefined };

const NO_NOTE_ACTS: NonNullable<NoteRowProps["acts"]> = [];

export function NoteRow({ ground, ...props }: SwiftNoteRowProps) {
  return useContext(InRowListContext) ? (
    <NativeNoteRow {...props} />
  ) : (
    <SwiftNoteRow {...props} ground={ground} />
  );
}

function SwiftNoteRow({
  code = false,
  symbol,
  status,
  harness,
  mark,
  words,
  detail,
  line,
  onPress,
  edit,
  remove,
  ground = ROW_GROUND.RAISED,
  acts = NO_NOTE_ACTS,
}: SwiftNoteRowProps) {
  const colors = useColors();
  const leadSize = useScaledSize(LEAD_COLUMN.FORM.mark);

  const lead =
    harness !== undefined ? (
      <HarnessMark provider={harness} size={leadSize} />
    ) : mark !== undefined ? (
      <ProviderLead mark={mark} size={leadSize} />
    ) : symbol === undefined ? null : status === undefined ? (
      <Image {...glyphImage(symbol)} size={leadSize} color={colors.TEXT_MUTED} />
    ) : (
      <MachineMark glyph={symbol} tone={status.tone} size={leadSize} />
    );

  const lines = (
    <VStack alignment="leading" spacing={SPACE.S1}>
      <Text
        modifiers={[
          foregroundStyle(colors.TEXT),
          ...(code
            ? [
                font({ textStyle: TYPE_ROLE.ROW_LINE, design: "monospaced", weight: "medium" }),
                alignmentGuide("listRowSeparatorLeading", 0),
              ]
            : []),
        ]}
      >
        {words}
      </Text>
      {detail === undefined ? null : (
        <Text
          modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_BODY)]}
        >
          {detail}
        </Text>
      )}
      {line === undefined ? null : (
        <Text
          modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_MUTED)]}
        >
          {line}
        </Text>
      )}
    </VStack>
  );

  const pressed = onPress ?? edit?.onPress;

  const content = (
    <HStack
      spacing={SPACE_OFF_GRID.S2_5}
      modifiers={[SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle())]}
    >
      {lead === null ? null : <RowLead>{lead}</RowLead>}
      {lines}
      <Spacer />
      {pressed === undefined ? null : <GoesMark goes={PUSH_ROW_GOES.PAGE} />}
    </HStack>
  );

  const drawn =
    pressed === undefined ? content : <SwiftUIButton onPress={pressed}>{content}</SwiftUIButton>;

  const placed = [
    ...rowGround(ground, colors),
    accessibilityElement("combine"),
    accessibilityLabel(words),
    accessibilityValue(
      [detail, line ?? status?.words].filter((part) => part !== undefined).join(", "),
    ),
  ];

  if (edit === undefined && remove === undefined && acts.length === 0) {
    return <HStack modifiers={placed}>{drawn}</HStack>;
  }

  const menu = <LongPressMenu groups={noteRowMenu({ edit, remove, acts })}>{drawn}</LongPressMenu>;

  if (remove === undefined) return <HStack modifiers={placed}>{menu}</HStack>;

  return (
    <SwipeActions modifiers={placed}>
      {menu}
      <SwipeActions.Actions edge="trailing" allowsFullSwipe={false}>
        <SwipeRemove
          label={remove.label}
          symbol={NOTE_REMOVE.SYMBOL}
          onPress={remove.onPress}
          colors={colors}
        />
      </SwipeActions.Actions>
    </SwipeActions>
  );
}

function SwipeRemove({
  label,
  symbol,
  onPress,
  colors,
}: {
  readonly label: string;
  readonly symbol?: Glyph | undefined;
  readonly onPress: () => void;
  readonly colors: BrandColors;
}) {
  return (
    <SwiftUIButton
      {...(symbol === undefined ? { label } : actContent(label, symbol))}
      onPress={onPress}
      modifiers={[tint(colors.DANGER_FILL)]}
    />
  );
}

const CONNECTION_MARK_SIZE = MARK_SIZE.CONNECTION;

export interface ConnectionLine {
  readonly text: string;
  readonly problem?: boolean | undefined;
}

type ConnectionAct = {
  readonly label: string;
  readonly disabled?: boolean | undefined;
  readonly testId?: string | undefined;
} & (
  | { readonly onPress: () => void; readonly groups?: undefined }
  | { readonly groups: readonly (readonly MenuRowAct[])[]; readonly onPress?: undefined }
);

export function CardPart({
  underWords = false,
  children,
}: {
  readonly underWords?: boolean | undefined;
  readonly children: ReactNode;
}) {
  const colors = useColors();
  const lead = useScaledSize(MARK_SIZE.SETTINGS_LEAD) + SPACE_OFF_GRID.S2_5;

  return (
    <>
      <Divider
        modifiers={[
          overlay({ color: colors.CHIP_EDGE }),
          padding({ leading: underWords ? lead : 0 }),
          accessibilityHidden(true),
        ]}
      />
      {children}
    </>
  );
}

type ConnectionRowProps = {
  readonly name: string;
  readonly mark?: IntegrationMarkAsset | undefined;
  readonly symbol?: Glyph | undefined;
  readonly app?: ConnectAgent | undefined;
  readonly harness?: ModelProvider | undefined;
  readonly face?: ManagerFaceValue | undefined;
  readonly step?: number | undefined;
  readonly ground?: RowGround | undefined;
  readonly macApp?: { readonly icon: MenuPhotoFile | undefined } | undefined;
  readonly lines: readonly ConnectionLine[];
  readonly act?: ConnectionAct | undefined;
  readonly menu?: readonly MemberRowAct[] | undefined;
  readonly menuTestId?: string | undefined;
  readonly swipeSymbols?: boolean | undefined;
  readonly warning?: string | undefined;
  readonly onOpen?: (() => void) | undefined;
  readonly goes?: PushRowGoes | undefined;
  readonly children?: ReactNode;
};

function ConnectionMark({ mark }: { readonly mark: IntegrationMarkAsset }) {
  const colors = useColors();
  const markSize = useScaledSize(CONNECTION_MARK_SIZE);

  return (
    <Image
      assetName={mark}
      modifiers={[
        resizable(),
        aspectRatio({ contentMode: "fit" }),
        frame({ width: markSize, height: markSize }),
        foregroundStyle(colors.TEXT),
        accessibilityHidden(),
      ]}
    />
  );
}

function ConnectionSymbol({ symbol }: { readonly symbol: Glyph }) {
  const colors = useColors();
  const markSize = useScaledSize(CONNECTION_MARK_SIZE);

  return (
    <HStack modifiers={[frame({ width: markSize, height: markSize }), accessibilityHidden()]}>
      <GlyphImage glyph={symbol} color={colors.TEXT_MUTED} />
    </HStack>
  );
}

function ConnectionBody({
  lead,
  name,
  lines,
  end,
  fillsWords = false,
}: {
  readonly lead: ReactNode;
  readonly name?: string | undefined;
  readonly lines: readonly ConnectionLine[];
  readonly end: ReactNode;
  readonly fillsWords?: boolean | undefined;
}) {
  const colors = useColors();

  const words = (
    <VStack
      alignment="leading"
      spacing={SPACE.S1}
      modifiers={
        fillsWords ? [frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" })] : []
      }
    >
      {name === undefined ? null : <Text modifiers={[foregroundStyle(colors.TEXT)]}>{name}</Text>}
      {lines.map((line) =>
        line.problem === true ? (
          <ProblemLine key={line.text} text={line.text} />
        ) : (
          <Text
            key={line.text}
            modifiers={[
              font({ textStyle: TYPE_ROLE.ROW_LINE }),
              foregroundStyle(colors.TEXT_MUTED),
            ]}
          >
            {line.text}
          </Text>
        ),
      )}
    </VStack>
  );

  return (
    <HStack
      spacing={SPACE_OFF_GRID.S2_5}
      modifiers={[SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle())]}
    >
      {lead}
      {fillsWords ? (
        <>
          {words}
          {end}
        </>
      ) : (
        <WordsAndEnd words={words} end={end} />
      )}
    </HStack>
  );
}

export function AppPurposeRow({
  mark,
  purpose,
}: {
  readonly mark: IntegrationMarkAsset;
  readonly purpose: string;
}) {
  const colors = useColors();

  return (
    <HStack modifiers={rowGround(ROW_GROUND.RAISED, colors)}>
      <ConnectionBody
        lead={<ConnectionMark mark={mark} />}
        lines={[{ text: purpose }]}
        end={null}
      />
    </HStack>
  );
}

function ConnectionActButton({ act }: { readonly act: ConnectionAct }) {
  const colors = useColors();

  if (act.groups === undefined) {
    return (
      <Button
        label={act.label}
        look={BUTTON_LOOK.BORDERED}
        size={BUTTON_SIZE.SMALL}
        disabled={act.disabled}
        testId={act.testId}
        onPress={act.onPress}
      />
    );
  }

  return (
    <Menu
      label={act.label}
      modifiers={[
        menuStyle("button"),
        menuIndicator("hidden"),
        buttonStyle(BUTTON_LOOK.BORDERED),
        tint(colors.TEXT),
        SwiftModifiers.controlSize(BUTTON_SIZE.SMALL),
        SwiftModifiers.buttonBorderShape("capsule"),
        disabled(act.disabled === true),
        ...(act.testId === undefined ? [] : [accessibilityIdentifier(act.testId)]),
      ]}
    >
      {act.groups.map((acts, at) => (
        <Section key={at}>
          <RowActs acts={acts} />
        </Section>
      ))}
    </Menu>
  );
}

export function ConnectionRow({
  name,
  mark,
  symbol,
  app,
  harness,
  face,
  step,
  ground = ROW_GROUND.RAISED,
  macApp,
  lines,
  act,
  menu = [],
  menuTestId,
  swipeSymbols = false,
  warning,
  onOpen,
  goes = PUSH_ROW_GOES.PAGE,
  children,
}: ConnectionRowProps) {
  const colors = useColors();
  const leadSize = useScaledSize(LEAD_COLUMN.FORM.mark);
  const large = useAccessibilitySize();
  const connectionSize = useScaledSize(CONNECTION_MARK_SIZE);

  const said = [
    ...lines.map((line) => line.text),
    ...(warning === undefined ? [] : [warning]),
  ].join(", ");

  const more = menu.length > 0 ? <RowMoreMenu acts={menu} testId={menuTestId} /> : null;

  const drawn = (
    <ConnectionBody
      lead={
        app !== undefined ? (
          <RowLead>
            <ConnectAppMark agent={app} size={leadSize} />
          </RowLead>
        ) : harness !== undefined ? (
          <RowLead>
            <HarnessMark provider={harness} size={leadSize} />
          </RowLead>
        ) : macApp !== undefined ? (
          <AppIconMark icon={macApp.icon} size={connectionSize} />
        ) : face !== undefined ? (
          <ManagerFace face={face} size={connectionSize} />
        ) : step !== undefined ? (
          <RowLead>
            <Text modifiers={[foregroundStyle(colors.TEXT_MUTED)]}>{String(step)}</Text>
          </RowLead>
        ) : mark !== undefined ? (
          <ConnectionMark mark={mark} />
        ) : symbol === undefined ? null : (
          <ConnectionSymbol symbol={symbol} />
        )
      }
      name={name}
      lines={lines}
      fillsWords={act !== undefined && !large}
      end={
        onOpen !== undefined ? (
          <HStack spacing={SPACE_OFF_GRID.S2_5}>
            {warning === undefined ? null : (
              <GlyphImage
                glyph={GLYPH.FAILED}
                textStyle={TYPE_ROLE.ROW_LINE}
                color={colors.ATTENTION}
              />
            )}
            <GoesMark goes={goes} />
          </HStack>
        ) : act === undefined ? (
          more
        ) : (
          <HStack
            spacing={SPACE_OFF_GRID.S2_5}
            modifiers={large ? [] : [fixedSize({ horizontal: true, vertical: false })]}
          >
            <ConnectionActButton act={act} />
            {more}
          </HStack>
        )
      }
    />
  );

  if (onOpen !== undefined) {
    return (
      <PressedRow label={name} value={[said]} onPress={onOpen}>
        {drawn}
      </PressedRow>
    );
  }

  const swiped = menu.filter((each) => each.destructive === true);

  const card =
    children === undefined ? (
      drawn
    ) : (
      <VStack alignment="leading" spacing={SPACE.S3} modifiers={[buttonStyle("borderless")]}>
        <HStack modifiers={spokenValue(said)}>{drawn}</HStack>
        {children}
      </VStack>
    );

  const placed = [
    ...rowGround(ground, colors),
    ...(children === undefined ? spokenValue(said) : []),
  ];

  if (swiped.length === 0) return <HStack modifiers={placed}>{card}</HStack>;

  return (
    <SwipeActions modifiers={placed}>
      {card}
      <SwipeActions.Actions edge="trailing" allowsFullSwipe={false}>
        {swiped.map((each) => (
          <SwipeRemove
            key={each.label}
            label={each.label}
            symbol={swipeSymbols ? each.symbol : undefined}
            onPress={each.onPress}
            colors={colors}
          />
        ))}
      </SwipeActions.Actions>
    </SwipeActions>
  );
}

export const AUTOMATION_ROW_LOOK = {
  FORM: "form",
  LIST: "list",
} as const;

type AutomationRowLook = (typeof AUTOMATION_ROW_LOOK)[keyof typeof AUTOMATION_ROW_LOOK];

function ProviderLead({
  mark,
  size,
}: {
  readonly mark: IntegrationMarkAsset;
  readonly size: number;
}) {
  const colors = useColors();

  return (
    <Image
      assetName={mark}
      modifiers={[
        resizable(),
        aspectRatio({ contentMode: "fit" }),
        frame({ width: size, height: size }),
        foregroundStyle(colors.TEXT),
        accessibilityHidden(),
      ]}
    />
  );
}

type SwiftAutomationRowProps = AutomationRowProps & {
  readonly look?: AutomationRowLook | undefined;
};

export function AutomationRow({ look, ...props }: SwiftAutomationRowProps) {
  return useContext(InRowListContext) ? (
    <NativeAutomationRow {...props} />
  ) : (
    <SwiftAutomationRow {...props} look={look} />
  );
}

function SwiftAutomationRow({
  look = AUTOMATION_ROW_LOOK.FORM,
  id,
  title,
  line,
  standing,
  standingWords,
  manager,
  symbol,
  mark,
  when,
  faded = false,
  onPress,
  acts = [],
  more = [],
  remove,
  testId,
}: SwiftAutomationRowProps) {
  const colors = useColors();
  const inset = useRowInset();
  const grouped = useContext(RowGroupedContext);
  const fills = useSystemColors();
  const leadSize = useScaledSize(LEAD_COLUMN.FORM.mark);
  const home = useOnHomeColumn();
  const placedRow = grouped || home;
  const stacked = useAccessibilitySize();

  const leadWidth = useScaledSize(
    grouped
      ? MARK_SIZE.ROW_RAIL
      : home
        ? ROW_HEAD_LOOK.AGENTS.column.width
        : LEAD_COLUMN.FORM.width,
  );

  const faceSize = useScaledSize(MARK_SIZE.FACE);
  const selection = useKeptInsetSelection(id);
  const ink = faded ? colors.TEXT_MUTED : colors.TEXT;
  const showChevron = onPress !== undefined && !placedRow;
  const wordLines = home && !stacked ? 1 : 2;

  const lastLine = automationLastLine({ manager, standingWords });
  const failed = standing === AUTOMATION_RUN_STANDING.FAILED;

  const lead =
    standing === AUTOMATION_RUN_STANDING.WORKING ? (
      <WorkingMark />
    ) : mark !== undefined ? (
      <ProviderLead mark={mark} size={leadSize} />
    ) : (
      <Image {...glyphImage(symbol)} size={leadSize} color={colors.TEXT_MUTED} />
    );

  const content = (
    <HStack
      spacing={home ? ROW_HEAD_LOOK.AGENTS.gap : SPACE_OFF_GRID.S2_5}
      modifiers={[
        SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
        ...(placedRow ? [] : selection.fill),
      ]}
    >
      {grouped ? (
        <RailWell size={leadWidth} fill={colors.CHIP_HOVER}>
          {lead}
        </RailWell>
      ) : (
        <HStack modifiers={[frame({ width: leadWidth })]}>{lead}</HStack>
      )}
      <WordsAndEnd
        words={
          <VStack alignment="leading" spacing={home ? SPACE_OFF_GRID.S0_5 : SPACE.S1}>
            <Text modifiers={[foregroundStyle(ink), lineLimit(wordLines)]}>{title}</Text>
            <Text
              modifiers={[
                font({ textStyle: TYPE_ROLE.ROW_LINE }),
                foregroundStyle(colors.TEXT_MUTED),
                lineLimit(wordLines),
              ]}
            >
              {line}
            </Text>
            {lastLine === undefined ? null : (
              <HStack spacing={GLYPH_GAP.COMPACT}>
                {manager?.face === undefined ? null : (
                  <ManagerFace face={manager.face} size={faceSize} seat={MANAGER_FACE_SEAT.WORDS} />
                )}
                <Text
                  modifiers={[
                    font({ textStyle: TYPE_ROLE.ROW_LINE }),
                    foregroundStyle(colors.TEXT_MUTED),
                    lineLimit(wordLines),
                  ]}
                >
                  {lastLine}
                </Text>
              </HStack>
            )}
          </VStack>
        }
        end={
          !failed && when === undefined ? null : (
            <HStack spacing={GLYPH_GAP.COMPACT}>
              {failed ? <FailedMark /> : null}
              {when === undefined ? null : (
                <Text modifiers={[font({ textStyle: TYPE_ROLE.TIME }), foregroundStyle(VALUE_INK)]}>
                  {when}
                </Text>
              )}
            </HStack>
          )
        }
      />
      {showChevron ? <GoesMark goes={PUSH_ROW_GOES.PAGE} /> : null}
    </HStack>
  );

  const placed = [
    ...(placedRow
      ? rowPlacement(colors, inset, {
          dot: false,
          selected: selection.selected,
          vertical: home ? ROW_HEAD_LOOK.AGENTS.vertical : ROW_INSET.CARD_VERTICAL,
          grouped,
          column: ROW_HEAD_LOOK.AGENTS.column,
          rule: !home,
        })
      : [listRowBackground(look === AUTOMATION_ROW_LOOK.LIST ? "clear" : colors.RAISED)]),
    accessibilityElement("combine"),
    accessibilityLabel(title),
    ...selection.heard,
    ...spokenValue(line, lastLine, when),
    ...(testId === undefined ? [] : [accessibilityIdentifier(testId)]),
  ];

  const drawn =
    onPress === undefined ? (
      content
    ) : (
      <SwiftUIButton onPress={onPress} modifiers={placedRow ? [buttonStyle("borderless")] : []}>
        {content}
      </SwiftUIButton>
    );

  const groups = [acts, ...more, ...(remove === undefined ? [] : [[remove]])];

  if (groups.every((group) => group.length === 0)) {
    return <HStack modifiers={placed}>{drawn}</HStack>;
  }

  const gray = fills[SYSTEM_COLOR.GRAY];

  return (
    <SwipeActions modifiers={placed}>
      <LongPressMenu groups={groups}>{drawn}</LongPressMenu>
      <SwipeActions.Actions edge="leading" allowsFullSwipe>
        {acts.map((act) => actionButton(act, colors, gray, false))}
      </SwipeActions.Actions>
      {remove === undefined ? null : (
        <SwipeActions.Actions edge="trailing" allowsFullSwipe={false}>
          <SwipeRemove
            label={remove.label}
            symbol={remove.symbol}
            onPress={remove.onPress}
            colors={colors}
          />
        </SwipeActions.Actions>
      )}
    </SwipeActions>
  );
}
