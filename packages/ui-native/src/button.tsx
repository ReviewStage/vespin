import {
  Host,
  HStack,
  Image,
  Label,
  Menu,
  Picker,
  ScrollView,
  Button as SwiftUIButton,
  Toggle,
  useNativeState,
  VStack,
} from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityAddTraits,
  accessibilityElement,
  accessibilityHidden,
  accessibilityHint,
  accessibilityIdentifier,
  accessibilityLabel,
  accessibilityValue,
  background,
  buttonStyle,
  contentTransition,
  controlSize,
  disabled as disabledModifier,
  fixedSize,
  foregroundStyle,
  frame,
  id,
  labelStyle,
  labelsHidden,
  lineLimit,
  type ModifierConfig,
  menuIndicator,
  menuStyle,
  monospacedDigit,
  padding,
  pickerStyle,
  scrollPosition,
  scrollTargetLayout,
  strokeBorder,
  tag,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { RECOMMENDED } from "@repo/features/inbox-list-model";
import { labelFill } from "@repo/features/label-fill";
import { TASK_PRIORITY_WORDS, TASK_STATUS_WORDS } from "@repo/features/task-standing-words";
import type { TaskPriority, TaskStatus } from "@repo/features/task-wire";
import { type ReactElement, type ReactNode, useEffect } from "react";
import { useColorScheme } from "react-native";
import { useAccessibilitySize, useScaledSize } from "./accessibility.js";
import { RECOMMENDED_TAG_LOOK, RecommendedTag } from "./ask-recommended-tag.js";
import { FadingScroll } from "./fading-scroll.js";
import { font } from "./font.js";
import { GLYPH, type Glyph, glyphImage } from "./glyph.js";
import { actContent } from "./glyph-label.js";
import { BUZZ, buzz } from "./haptics.js";
import { useHeldSelection } from "./held-selection.js";
import { choiceContent, LongPressMenu, type MenuChoice } from "./list-row.js";
import {
  Avatar,
  type Face,
  TaskPriorityMark,
  TaskStatusMark,
  ToneGlyph,
  UnassignedMark,
} from "./marks.js";
import { ROW_ACTION_TONE } from "./row-menu-model.js";
import { Text } from "./text.js";
import { type BrandColors, clearOf, type StatusTone, useColors } from "./tokens/colors.js";
import {
  CARD_SIZE,
  GLYPH_GAP,
  LAYOUT_SIZE,
  MARK_SIZE,
  PRESS_SIZE,
  SPACE,
  SPACE_OFF_GRID,
} from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

export const BUTTON_LOOK = {
  PROMINENT: "borderedProminent",
  BORDERED: "bordered",
  OUTLINED: "outlined",
  PLAIN: "borderless",
  GLASS: "glass",
  GLASS_PROMINENT: "glassProminent",
} as const;

export type ButtonLook = (typeof BUTTON_LOOK)[keyof typeof BUTTON_LOOK];

export const BAR_PRESS_LOOK = {
  PLAIN: "plain",
  PROMINENT: "prominent",
} as const;

export type BarPressLook = (typeof BAR_PRESS_LOOK)[keyof typeof BAR_PRESS_LOOK];

export type BarPress = {
  readonly variant: BarPressLook;
  readonly tintColor?: string;
};

export function barPress(look: BarPressLook, colors: BrandColors): BarPress {
  return look === BAR_PRESS_LOOK.PROMINENT
    ? { variant: look, tintColor: colors.SELECTION_FILL }
    : { variant: look };
}

export const BUTTON_SIZE = {
  SMALL: "small",
  REGULAR: "regular",
  LARGE: "large",
} as const;

export type ButtonSize = (typeof BUTTON_SIZE)[keyof typeof BUTTON_SIZE];

const HAIRLINE = 0.5;

const CAPSULE_PADDING = { horizontal: SPACE.S3, vertical: SPACE_OFF_GRID.S1_5 } as const;

type ButtonAccent = {
  readonly fill: string;
  readonly ink: string;
};

type ButtonProps = {
  readonly label: string;
  readonly symbol?: Glyph | undefined;
  readonly look?: ButtonLook | undefined;
  readonly size?: ButtonSize | undefined;
  readonly wide?: boolean | undefined;
  readonly destructive?: boolean | undefined;
  readonly disabled?: boolean | undefined;
  readonly selected?: boolean | undefined;
  readonly accent?: ButtonAccent | undefined;
  readonly instantLabel?: boolean | undefined;
  readonly modifiers?: readonly ModifierConfig[] | undefined;
  readonly onPress?: (() => void) | undefined;
};

const FILLED_LOOKS: ReadonlySet<ButtonLook> = new Set([
  BUTTON_LOOK.PROMINENT,
  BUTTON_LOOK.GLASS_PROMINENT,
]);

function outlinedModifiers(colors: BrandColors, accent: boolean) {
  return [
    buttonStyle(BUTTON_LOOK.BORDERED),
    SwiftModifiers.buttonBorderShape("capsule"),
    tint(clearOf(colors.SURFACE)),
    foregroundStyle(accent ? colors.TEXT : colors.DANGER_TEXT),
    background(colors.SURFACE, SwiftModifiers.shapes.capsule()),
    strokeBorder({
      content: colors.CHIP_EDGE_STRONG,
      // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- @expo/ui names this parameter `shape`.
      shape: "capsule",
      style: { lineWidth: CARD_SIZE.EDGE },
    }),
  ];
}

function lookModifiers(
  look: ButtonLook,
  colors: BrandColors,
  accent: boolean,
  filled: boolean,
  custom?: ButtonAccent,
) {
  if (look === BUTTON_LOOK.OUTLINED) return outlinedModifiers(colors, accent);

  return [
    buttonStyle(look),
    ...(accent ? [tint(filled ? (custom?.fill ?? colors.ACCENT) : colors.TEXT)] : []),
    ...(filled ? [foregroundStyle(custom?.ink ?? colors.ON_ACCENT)] : []),
  ];
}

export function Button(props: ButtonProps) {
  const { label, symbol, look = BUTTON_LOOK.PROMINENT, size = BUTTON_SIZE.REGULAR } = props;
  const colors = useColors();
  const large = useAccessibilitySize();
  const accent = props.destructive !== true;
  const filled = accent && FILLED_LOOKS.has(look);

  return (
    <SwiftUIButton
      {...(props.wide === true
        ? {
            children: (
              <HStack
                spacing={GLYPH_GAP.REGULAR}
                modifiers={[frame({ maxWidth: Number.POSITIVE_INFINITY })]}
              >
                {symbol === undefined ? null : (
                  <Image
                    {...glyphImage(symbol)}
                    size={MARK_SIZE.INLINE_GLYPH}
                    modifiers={[accessibilityHidden(true)]}
                  />
                )}
                <Text
                  modifiers={[
                    ...(large ? [] : [lineLimit(1)]),
                    ...(props.instantLabel === true ? [contentTransition("identity")] : []),
                  ]}
                >
                  {label}
                </Text>
              </HStack>
            ),
          }
        : actContent(label, symbol))}
      role={props.destructive === true ? "destructive" : "default"}
      {...(props.onPress === undefined ? {} : { onPress: props.onPress })}
      modifiers={[
        ...lookModifiers(look, colors, accent, filled, props.accent),
        ...(symbol === undefined ? [] : [labelStyle("titleAndIcon")]),
        controlSize(size),
        ...(size === BUTTON_SIZE.SMALL ? [SwiftModifiers.buttonBorderShape("capsule")] : []),
        disabledModifier(props.disabled === true),
        ...(props.selected === true ? [accessibilityAddTraits(["isSelected"])] : []),
        ...(props.modifiers ?? []),
      ]}
    />
  );
}

function capsuleModifiers(colors: BrandColors, filled: boolean, edge: string = colors.CHIP_EDGE) {
  return [
    padding(CAPSULE_PADDING),
    background(filled ? colors.TEXT : colors.SURFACE, SwiftModifiers.shapes.capsule()),
    ...(filled
      ? []
      : [
          strokeBorder({
            content: edge,
            // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- @expo/ui names this parameter `shape`.
            shape: "capsule",
            style: { lineWidth: HAIRLINE },
          }),
        ]),
  ];
}

function CapsuleWords({
  label,
  count,
  ink,
  countInk,
}: {
  readonly label: string;
  readonly count?: number | undefined;
  readonly ink: string;
  readonly countInk: string;
}) {
  const large = useAccessibilitySize();

  const modifiers = [
    font({ textStyle: TYPE_ROLE.ROW_LINE, weight: "medium" }),
    foregroundStyle(ink),
    monospacedDigit(),
    ...(large ? [] : [lineLimit(1)]),
  ];

  if (count === undefined) return <Text modifiers={modifiers}>{label}</Text>;

  return (
    <Text modifiers={modifiers}>
      <Text>{label}</Text>
      <Text modifiers={[foregroundStyle(countInk)]}>{` ${count}`}</Text>
    </Text>
  );
}

export const CHIP_LOOK = {
  BORDERED: "bordered",
  OPTION: "option",
  RECOMMENDED: "recommended",
  PICKED: "picked",
  QUIET: "quiet",
  SEND: "send",
} as const;

export type ChipLook = (typeof CHIP_LOOK)[keyof typeof CHIP_LOOK];

export const CHIP_SIZE = {
  SMALL: "small",
  REGULAR: "regular",
  BUTTON: "button",
} as const;

export type ChipSize = (typeof CHIP_SIZE)[keyof typeof CHIP_SIZE];

const SMALL_CHIP_PADDING = { horizontal: SPACE.S3, vertical: SPACE.S1 } as const;

const LABEL_PADDING = { horizontal: SPACE.S2, vertical: SPACE.S1 } as const;

const OPTION_LOOKS: ReadonlySet<ChipLook> = new Set([
  CHIP_LOOK.OPTION,
  CHIP_LOOK.RECOMMENDED,
  CHIP_LOOK.PICKED,
  CHIP_LOOK.QUIET,
  CHIP_LOOK.SEND,
]);

type ChipProps = {
  readonly label: string;
  readonly symbol?: Glyph | undefined;
  readonly mark?: ReactElement | undefined;
  readonly onPress: () => void;
  readonly look?: ChipLook | undefined;
  readonly size?: ChipSize | undefined;
};

function smallChipInk(look: ChipLook | undefined, colors: BrandColors): string {
  switch (look) {
    case CHIP_LOOK.PICKED:
      return colors.ON_ACCENT;
    case CHIP_LOOK.RECOMMENDED:
    case CHIP_LOOK.SEND:
      return colors.ACCENT_TEXT;
    case CHIP_LOOK.QUIET:
      return colors.TEXT_MUTED;
    default:
      return colors.TEXT;
  }
}

function smallChipCapsule(look: ChipLook | undefined, colors: BrandColors) {
  if (look === CHIP_LOOK.QUIET || look === CHIP_LOOK.SEND) return [];

  if (look === CHIP_LOOK.PICKED)
    return [
      padding(SMALL_CHIP_PADDING),
      background(colors.ACCENT, SwiftModifiers.shapes.capsule()),
    ];

  return [
    padding(SMALL_CHIP_PADDING),
    background(colors.SURFACE, SwiftModifiers.shapes.capsule()),
    strokeBorder({
      content: look === CHIP_LOOK.RECOMMENDED ? colors.ACCENT : colors.CHIP_EDGE,
      // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- @expo/ui names this parameter `shape`.
      shape: "capsule",
      style: { lineWidth: HAIRLINE },
    }),
  ];
}

function SmallOptionChip({ label, onPress, look }: ChipProps) {
  const colors = useColors();
  const recommended = look === CHIP_LOOK.RECOMMENDED;

  return (
    <SwiftUIButton
      onPress={onPress}
      modifiers={[
        buttonStyle("plain"),
        accessibilityLabel(label),
        ...(recommended ? [accessibilityValue(RECOMMENDED)] : []),
        ...(look === CHIP_LOOK.PICKED ? [accessibilityAddTraits(["isSelected"])] : []),
      ]}
    >
      <HStack
        modifiers={[
          frame({ minWidth: PRESS_SIZE, minHeight: PRESS_SIZE }),
          SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
        ]}
      >
        <Text
          modifiers={[
            font({
              textStyle: TYPE_ROLE.ROW_LINE,
              weight: look === CHIP_LOOK.SEND ? "semibold" : "regular",
            }),
            foregroundStyle(smallChipInk(look, colors)),
            lineLimit(1),
            fixedSize(),
            ...smallChipCapsule(look, colors),
          ]}
        >
          {label}
        </Text>
      </HStack>
    </SwiftUIButton>
  );
}

type ChoiceButtonState = {
  readonly picked: boolean;
  readonly recommended: boolean;
};

function ButtonOptionFace({
  label,
  picked,
  recommended,
}: ChoiceButtonState & { readonly label: string }) {
  const colors = useColors();
  const corner = LAYOUT_SIZE.OUTLINED_BUTTON.RADIUS;

  return (
    <HStack
      spacing={GLYPH_GAP.ROW}
      modifiers={[
        frame({ minHeight: LAYOUT_SIZE.OUTLINED_BUTTON.HEIGHT }),
        padding({ horizontal: SPACE.S3 }),
        background(
          picked ? colors.ACCENT_WASH : colors.SURFACE,
          SwiftModifiers.shapes.roundedRectangle({ cornerRadius: corner }),
        ),
        strokeBorder({
          content: picked ? colors.ACCENT : colors.CHIP_EDGE_STRONG,
          // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- @expo/ui names this parameter `shape`.
          shape: "roundedRectangle",
          cornerRadius: corner,
          style: { lineWidth: CARD_SIZE.EDGE },
        }),
      ]}
    >
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.ROW_LINE, weight: "semibold" }),
          foregroundStyle(picked ? colors.ACCENT_TEXT : colors.TEXT),
        ]}
      >
        {label}
      </Text>
      {recommended ? <RecommendedTag look={RECOMMENDED_TAG_LOOK.BUTTON} /> : null}
    </HStack>
  );
}

export function ChoiceButton({
  label,
  onPress,
  picked,
  recommended,
}: ChoiceButtonState & {
  readonly label: string;
  readonly onPress: (() => void) | undefined;
}) {
  const heard = [
    accessibilityLabel(label),
    ...(recommended ? [accessibilityValue(RECOMMENDED)] : []),
    ...(picked ? [accessibilityAddTraits(["isSelected"])] : []),
  ];

  const face = <ButtonOptionFace label={label} picked={picked} recommended={recommended} />;

  if (onPress === undefined)
    return <HStack modifiers={[accessibilityElement("ignore"), ...heard]}>{face}</HStack>;

  return (
    <SwiftUIButton onPress={onPress} modifiers={[buttonStyle("plain"), ...heard]}>
      <HStack
        modifiers={[
          frame({ minHeight: PRESS_SIZE }),
          SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
        ]}
      >
        {face}
      </HStack>
    </SwiftUIButton>
  );
}

function OptionChip({ label, symbol, onPress, look }: ChipProps) {
  const colors = useColors();
  const recommended = look === CHIP_LOOK.RECOMMENDED || look === CHIP_LOOK.PICKED;
  const quiet = look === CHIP_LOOK.QUIET || look === CHIP_LOOK.SEND;

  return (
    <SwiftUIButton
      {...actContent(label, symbol, "body")}
      onPress={onPress}
      modifiers={[
        buttonStyle(
          recommended ? BUTTON_LOOK.PROMINENT : quiet ? BUTTON_LOOK.PLAIN : BUTTON_LOOK.BORDERED,
        ),
        ...(symbol === undefined ? [] : [labelStyle("titleAndIcon")]),
        SwiftModifiers.buttonBorderShape("capsule"),
        controlSize(BUTTON_SIZE.REGULAR),
        tint(recommended ? colors.ACCENT : quiet ? colors.TEXT_MUTED : colors.TEXT),
        ...(recommended ? [foregroundStyle(colors.ON_ACCENT)] : []),
        ...(look === CHIP_LOOK.RECOMMENDED ? [accessibilityValue(RECOMMENDED)] : []),
        ...(look === CHIP_LOOK.PICKED ? [accessibilityAddTraits(["isSelected"])] : []),
      ]}
    />
  );
}

export function Chip(props: ChipProps) {
  const colors = useColors();
  const { label, symbol, onPress, look = CHIP_LOOK.BORDERED } = props;

  if (props.size === CHIP_SIZE.BUTTON)
    return (
      <ChoiceButton
        label={label}
        picked={look === CHIP_LOOK.PICKED}
        recommended={look === CHIP_LOOK.RECOMMENDED}
        onPress={onPress}
      />
    );

  if (OPTION_LOOKS.has(look))
    return props.size === CHIP_SIZE.SMALL ? (
      <SmallOptionChip {...props} />
    ) : (
      <OptionChip {...props} />
    );

  const { mark } = props;

  return (
    <SwiftUIButton
      {...(mark === undefined
        ? actContent(label, symbol, "subheadline")
        : { children: <Label title={label} icon={mark} /> })}
      onPress={onPress}
      modifiers={[
        buttonStyle("bordered"),
        ...(symbol === undefined && mark === undefined ? [] : [labelStyle("titleAndIcon")]),
        SwiftModifiers.buttonBorderShape("capsule"),
        controlSize("small"),
        tint(colors.TEXT),
      ]}
    />
  );
}

export type Scope = {
  readonly label: string;
  readonly count?: number | undefined;
  readonly selected: boolean;
  readonly onPress: () => void;
};

export const SCOPE_LOOK = {
  SEGMENTED: "segmented",
  MENU: "menu",
  CHIPS: "chips",
} as const;

export type ScopeLook = (typeof SCOPE_LOOK)[keyof typeof SCOPE_LOOK];

function segmentWords(scope: Scope): string {
  return scope.count === undefined || scope.count === 0
    ? scope.label
    : `${scope.label} ${scope.count}`;
}

export type ListScopes = {
  readonly label: string;
  readonly scopes: readonly Scope[];
  readonly look?: ScopeLook | undefined;
};

function ScopeChips({ label, scopes }: Omit<ListScopes, "look">) {
  const colors = useColors();
  const chosen = scopes.find((scope) => scope.selected)?.label ?? null;
  const shown = useNativeState<string | null>(chosen);

  useEffect(() => {
    shown.value = chosen;
  }, [shown, chosen]);

  return (
    <FadingScroll
      modifiers={[accessibilityLabel(label), scrollPosition(shown, { anchor: "center" })]}
    >
      <HStack
        spacing={SPACE.S2}
        modifiers={[
          scrollTargetLayout(),
          padding({ horizontal: SPACE.S4, top: SPACE.S1, bottom: SPACE.S2 }),
        ]}
      >
        {scopes.map((scope) => (
          <SwiftUIButton
            key={scope.label}
            onPress={() => {
              if (!scope.selected) buzz(BUZZ.SELECTION);
              scope.onPress();
            }}
            modifiers={[
              id(scope.label),
              accessibilityIdentifier(scope.label),
              buttonStyle(scope.selected ? "glassProminent" : "glass"),
              tint(scope.selected ? colors.ACCENT : colors.TEXT),
              ...(scope.selected ? [accessibilityAddTraits(["isSelected"])] : []),
            ]}
          >
            <Text
              modifiers={[
                font({
                  textStyle: TYPE_ROLE.ROW_LINE,
                  weight: scope.selected ? "semibold" : "medium",
                }),
                foregroundStyle(scope.selected ? colors.ON_ACCENT : colors.TEXT_BODY),
                lineLimit(1),
              ]}
            >
              {segmentWords(scope)}
            </Text>
          </SwiftUIButton>
        ))}
      </HStack>
    </FadingScroll>
  );
}

export function ScopeControl({
  label,
  scopes,
  look = SCOPE_LOOK.SEGMENTED,
  inset = true,
}: ListScopes & { readonly inset?: boolean | undefined }) {
  const picker = useHeldSelection(scopes.find((scope) => scope.selected)?.label ?? "", (picked) =>
    scopes.find((scope) => scope.label === picked)?.onPress(),
  );

  if (look === SCOPE_LOOK.CHIPS) return <ScopeChips label={label} scopes={scopes} />;

  return (
    <Picker<string>
      label={label}
      {...picker}
      modifiers={[
        pickerStyle(look),
        labelsHidden(),
        ...(look === SCOPE_LOOK.MENU
          ? [frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" })]
          : []),
        ...(inset ? [padding({ horizontal: SPACE.S4, top: SPACE.S1, bottom: SPACE.S2 })] : []),
      ]}
    >
      {scopes.map((scope) => (
        <Text key={scope.label} modifiers={[tag(scope.label)]}>
          {segmentWords(scope)}
        </Text>
      ))}
    </Picker>
  );
}

export function BarScopes({ label, scopes }: Omit<ListScopes, "look">) {
  const picker = useHeldSelection(scopes.find((scope) => scope.selected)?.label ?? "", (picked) =>
    scopes.find((scope) => scope.label === picked)?.onPress(),
  );

  return (
    <Host matchContents>
      <Picker<string>
        label={label}
        {...picker}
        modifiers={[
          pickerStyle(SCOPE_LOOK.SEGMENTED),
          labelsHidden(),
          fixedSize(),
          accessibilityLabel(label),
        ]}
      >
        {scopes.map((scope) => (
          <Text key={scope.label} modifiers={[tag(scope.label)]}>
            {segmentWords(scope)}
          </Text>
        ))}
      </Picker>
    </Host>
  );
}

export function ScopePicker({
  children,
  ...control
}: ListScopes & {
  readonly children: ReactNode;
}) {
  return (
    <VStack spacing={0}>
      <ScopeControl {...control} />
      {children}
    </VStack>
  );
}

type FieldChipProps = {
  readonly label: string;
  readonly status?: TaskStatus | undefined;
  readonly priority?: TaskPriority | undefined;
  readonly face?: Face | undefined;
  readonly nobody?: boolean | undefined;
  readonly symbol?: Glyph | undefined;
  readonly mark?: { readonly glyph: Glyph; readonly tone: StatusTone } | undefined;
  readonly menu?: FieldMenu | undefined;
  readonly heard?: string | undefined;
};

export type FieldAct = {
  readonly label: string;
  readonly symbol: Glyph;
  readonly destructive: boolean;
  readonly disabled: boolean;
  readonly onPress: () => void;
};

export type FieldMenu = {
  readonly label: string;
  readonly choices: readonly MenuChoice[];
  readonly actions?: readonly FieldAct[] | undefined;
};

function fieldMark(props: FieldChipProps, colors: BrandColors, glyphSize: number): ReactNode {
  if (props.status !== undefined) return <TaskStatusMark status={props.status} />;

  if (props.priority !== undefined) return <TaskPriorityMark priority={props.priority} />;

  if (props.face !== undefined) {
    return (
      <Avatar
        name={props.face.name}
        id={props.face.id}
        picture={props.face.picture}
        size={MARK_SIZE.FACE}
      />
    );
  }

  if (props.nobody === true) return <UnassignedMark size={MARK_SIZE.FACE} />;

  if (props.symbol !== undefined) {
    return <Image {...glyphImage(props.symbol)} size={glyphSize} color={colors.TEXT_MUTED} />;
  }

  if (props.mark !== undefined) {
    return (
      <ToneGlyph glyph={props.mark.glyph} tone={props.mark.tone} textStyle={TYPE_ROLE.ROW_LINE} />
    );
  }

  return null;
}

export function FieldChip(props: FieldChipProps) {
  const colors = useColors();
  const glyphSize = useScaledSize(MARK_SIZE.INLINE_GLYPH);
  const { menu } = props;

  const words = (
    <HStack spacing={GLYPH_GAP.COMPACT}>
      {fieldMark(props, colors, glyphSize)}
      <CapsuleWords label={props.label} ink={colors.TEXT_BODY} countInk={colors.TEXT_MUTED} />
    </HStack>
  );

  if (menu === undefined) {
    return (
      <HStack
        modifiers={[
          padding(SMALL_CHIP_PADDING),
          background(colors.FILL_STRONG, SwiftModifiers.shapes.capsule()),
          accessibilityElement("ignore"),
          accessibilityLabel(props.heard ?? props.label),
        ]}
      >
        {words}
      </HStack>
    );
  }

  return <FieldValuesMenu menu={menu} label={props.label} words={words} />;
}

function systemCapsule(colors: BrandColors) {
  return [
    buttonStyle("bordered"),
    SwiftModifiers.buttonBorderShape("capsule"),
    controlSize("small"),
    tint(colors.TEXT),
  ];
}

function fieldMenuItems(menu: FieldMenu, colors: BrandColors): ReactNode {
  return (
    <>
      {menu.choices.map((choice, at) => (
        <Toggle
          key={at}
          {...choiceContent(choice, colors)}
          isOn={choice.on}
          onIsOnChange={() => choice.onPress()}
        />
      ))}
      {(menu.actions ?? []).map((act) => (
        <SwiftUIButton
          key={act.label}
          {...actContent(act.label, act.symbol)}
          onPress={act.onPress}
          modifiers={[disabledModifier(act.disabled)]}
          {...(act.destructive ? { role: "destructive" } : {})}
        />
      ))}
    </>
  );
}

function FieldValuesMenu({
  menu,
  label,
  words,
}: {
  readonly menu: FieldMenu;
  readonly label: string;
  readonly words: ReactElement;
}) {
  const colors = useColors();

  return (
    <Menu
      label={words}
      modifiers={[
        menuStyle("button"),
        menuIndicator("hidden"),
        ...systemCapsule(colors),
        accessibilityLabel(`${menu.label}, ${label}`),
      ]}
    >
      {fieldMenuItems(menu, colors)}
    </Menu>
  );
}

export function FilterChip({
  label,
  set,
  menu,
}: {
  readonly label: string;
  readonly set: boolean;
  readonly menu: FieldMenu;
}) {
  const colors = useColors();
  const glyphSize = useScaledSize(MARK_SIZE.SMALL_GLYPH);
  const ink = set ? colors.ON_ACCENT : colors.TEXT_BODY;

  return (
    <Menu
      label={
        <HStack spacing={GLYPH_GAP.COMPACT}>
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.ROW_LINE, weight: set ? "semibold" : "medium" }),
              foregroundStyle(ink),
              lineLimit(1),
            ]}
          >
            {label}
          </Text>
          <Image {...glyphImage(GLYPH.FILTER_OPENS)} size={glyphSize} color={ink} />
        </HStack>
      }
      modifiers={[
        menuStyle("button"),
        menuIndicator("hidden"),
        buttonStyle(set ? "glassProminent" : "glass"),
        tint(set ? colors.ACCENT : colors.TEXT),
        accessibilityLabel(`${menu.label}, ${label}`),
        ...(set ? [accessibilityAddTraits(["isSelected"])] : []),
      ]}
    >
      {fieldMenuItems(menu, colors)}
    </Menu>
  );
}

export function TextMenu({ label, menu }: { readonly label: string; readonly menu: FieldMenu }) {
  const colors = useColors();
  const glyphSize = useScaledSize(MARK_SIZE.SMALL_GLYPH);

  return (
    <Menu
      label={
        <HStack spacing={GLYPH_GAP.COMPACT}>
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.ROW_LINE, weight: "medium" }),
              foregroundStyle(colors.ACCENT),
              lineLimit(1),
            ]}
          >
            {label}
          </Text>
          <Image {...glyphImage(GLYPH.FILTER_OPENS)} size={glyphSize} color={colors.ACCENT} />
        </HStack>
      }
      modifiers={[
        menuStyle("button"),
        menuIndicator("hidden"),
        buttonStyle("borderless"),
        tint(colors.ACCENT),
        fixedSize(),
        accessibilityLabel(`${menu.label}, ${label}`),
      ]}
    >
      {fieldMenuItems(menu, colors)}
    </Menu>
  );
}

export function StatusChip({
  status,
  menu,
}: {
  readonly status: TaskStatus;
  readonly menu?: FieldMenu | undefined;
}) {
  return <FieldChip label={TASK_STATUS_WORDS[status]} status={status} menu={menu} />;
}

export function PriorityChip({
  priority,
  menu,
}: {
  readonly priority: TaskPriority;
  readonly menu?: FieldMenu | undefined;
}) {
  return <FieldChip label={TASK_PRIORITY_WORDS[priority]} priority={priority} menu={menu} />;
}

export function LabelChip({ name, color }: { readonly name: string; readonly color: string }) {
  const colors = useColors();
  const dark = useColorScheme() === "dark";
  const large = useAccessibilitySize();
  const inks = labelFill(color);
  const shown = inks === undefined ? undefined : dark ? inks.dark : inks.light;

  return (
    <HStack
      modifiers={[
        padding(LABEL_PADDING),
        background(shown?.fill ?? colors.FILL_STRONG, SwiftModifiers.shapes.capsule()),
        ...(shown === undefined
          ? []
          : [
              strokeBorder({
                content: shown.edge,
                // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- @expo/ui names this parameter `shape`.
                shape: "capsule",
                style: { lineWidth: HAIRLINE },
              }),
            ]),
        accessibilityElement("ignore"),
        accessibilityLabel(name),
      ]}
    >
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.TIME, weight: "medium" }),
          foregroundStyle(shown?.words ?? colors.TEXT_BODY),
          ...(large ? [] : [lineLimit(1)]),
        ]}
      >
        {name}
      </Text>
    </HStack>
  );
}

const FACE_OVERLAP = SPACE.S1;

type FollowingChipProps = {
  readonly label: string;
  readonly faces: readonly Face[];
  readonly more: number;
  readonly hint: string;
  readonly heard: string;
  readonly onPress: () => void;
};

export function FollowingChip({ label, faces, more, hint, heard, onPress }: FollowingChipProps) {
  const colors = useColors();

  const words = (
    <HStack spacing={GLYPH_GAP.COMPACT}>
      {faces.length === 0 ? null : (
        <HStack spacing={-FACE_OVERLAP}>
          {faces.map((face, at) => (
            <Avatar
              key={at}
              name={face.name}
              id={face.id}
              picture={face.picture}
              size={MARK_SIZE.FACE}
            />
          ))}
          {more === 0 ? null : (
            <Text
              modifiers={[
                font({ textStyle: TYPE_ROLE.TIME, weight: "medium" }),
                monospacedDigit(),
                foregroundStyle(colors.TEXT_MUTED),
                padding({ leading: SPACE_OFF_GRID.S1_5 }),
              ]}
            >
              {`+${more}`}
            </Text>
          )}
        </HStack>
      )}
      <CapsuleWords label={label} ink={colors.TEXT_BODY} countInk={colors.TEXT_MUTED} />
    </HStack>
  );

  return (
    <SwiftUIButton
      onPress={onPress}
      modifiers={[
        ...systemCapsule(colors),
        accessibilityLabel(label),
        accessibilityValue(heard),
        accessibilityHint(hint),
        accessibilityIdentifier("following-chip"),
      ]}
    >
      {words}
    </SwiftUIButton>
  );
}

const REACTION_HEARD = { YOURS: "Yours" } as const;

export type ReactionPill = {
  readonly key: string;
  readonly emoji: string;
  readonly count: number;
  readonly mine: boolean;
  readonly who: string;
  readonly press?: { readonly label: string; readonly onPress: () => void } | undefined;
};

function ReactionPillView({ pill }: { readonly pill: ReactionPill }) {
  const colors = useColors();
  const ink = pill.mine ? colors.ACCENT_TEXT : colors.TEXT;
  const look = capsuleModifiers(colors, false, pill.mine ? colors.ACCENT : colors.CHIP_EDGE);

  const heard = [
    accessibilityLabel(pill.who),
    ...(pill.mine ? [accessibilityValue(REACTION_HEARD.YOURS)] : []),
  ];

  const words = (
    <CapsuleWords
      label={pill.emoji}
      count={pill.count}
      ink={ink}
      countInk={pill.mine ? ink : colors.TEXT_MUTED}
    />
  );

  const { press } = pill;

  if (press === undefined) {
    return <HStack modifiers={[...look, accessibilityElement("ignore"), ...heard]}>{words}</HStack>;
  }

  const act = {
    label: press.label,
    symbol: GLYPH.REACT,
    tone: ROW_ACTION_TONE.NEUTRAL,
    onPress: press.onPress,
  };

  return (
    <LongPressMenu title={pill.who} groups={[[act]]}>
      <SwiftUIButton onPress={press.onPress} modifiers={[buttonStyle("plain"), ...heard]}>
        <HStack modifiers={look}>{words}</HStack>
      </SwiftUIButton>
    </LongPressMenu>
  );
}

export function ReactionPills({ pills }: { readonly pills: readonly ReactionPill[] }) {
  return (
    <ScrollView axes="horizontal" showsIndicators={false}>
      <HStack spacing={SPACE.S1}>
        {pills.map((pill) => (
          <ReactionPillView key={pill.key} pill={pill} />
        ))}
      </HStack>
    </ScrollView>
  );
}
