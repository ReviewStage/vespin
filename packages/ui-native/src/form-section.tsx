import {
  Button,
  Group,
  HStack,
  Image,
  List,
  Menu,
  Overlay,
  Section,
  Spacer,
  VStack,
} from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  Animation,
  accessibilityAddTraits,
  accessibilityElement,
  accessibilityHidden,
  accessibilityHint,
  accessibilityLabel,
  accessibilityValue,
  animation,
  buttonStyle,
  foregroundStyle,
  frame,
  listRowInsets,
  monospacedDigit,
  onAppear,
  onDisappear,
  padding,
  rotationEffect,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { type ReactElement, useEffect, useMemo, useState } from "react";
import {
  useAccessibilitySize,
  useAnnounced,
  useReduceMotion,
  useScaledSize,
} from "./accessibility.js";
import { font } from "./font.js";
import { GLYPH, glyphImage } from "./glyph.js";
import { actContent } from "./glyph-label.js";
import { useRowInset } from "./layout-margin.js";
import { Avatar } from "./marks.js";
import { OFFLINE_READ, useServiceReached } from "./offline-read-model.js";
import { ProblemLine } from "./problem-line.js";
import { useReadingSides } from "./reading-width.js";
import { useRollingCount } from "./rolling-count.js";
import { FOLD_HEARD, FOLD_HINT, FOLD_TURN } from "./row-look.js";
import {
  FOOTER_TONE,
  type FooterLink,
  type FooterTone,
  type ListSectionProps,
  type RowForEachProps,
  type SectionAdd,
  type SectionOwner,
  type SectionWordsAct,
} from "./section-look.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, PRESS_SIZE, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";
import { WorkspaceTile } from "./workspace-tile.js";

const FNV = { OFFSET: 0x811c9dc5, PRIME: 0x01000193, SEPARATOR: 0x1f } as const;

const HEAD_VERTICAL = SPACE_OFF_GRID.S2_5;

const TITLE = { textStyle: TYPE_ROLE.GROUP_HEADER, weight: "medium" } as const;

function orderOf<Item>(data: readonly Item[], keyOf: (item: Item) => string): number {
  let hash: number = FNV.OFFSET;

  for (const item of data) {
    const key = keyOf(item);

    for (let index = 0; index < key.length; index++) {
      hash = Math.imul(hash ^ key.charCodeAt(index), FNV.PRIME);
    }

    hash = Math.imul(hash ^ FNV.SEPARATOR, FNV.PRIME);
  }

  return hash;
}

export function FormRows<Item>({ data, keyOf, children, onAtEnd }: RowForEachProps<Item>) {
  const reduceMotion = useReduceMotion();
  const last = data.at(-1);
  const lastKey = last === undefined ? undefined : keyOf(last);

  return (
    <List.ForEach
      data={data}
      keyExtractor={keyOf}
      modifiers={reduceMotion ? [] : [animation(Animation.default, orderOf(data, keyOf))]}
    >
      {({ item }) =>
        onAtEnd !== undefined && keyOf(item) === lastKey ? (
          <RunEnd key={lastKey} onAtEnd={onAtEnd}>
            {children(item)}
          </RunEnd>
        ) : (
          children(item)
        )
      }
    </List.ForEach>
  );
}

function RunEnd({
  onAtEnd,
  children,
}: {
  readonly onAtEnd: (atEnd: boolean) => void;
  readonly children: ReactElement;
}) {
  const [shown, show] = useState(false);

  useEffect(() => {
    if (!shown) return undefined;

    return () => onAtEnd(false);
  }, [shown, onAtEnd]);

  useEffect(() => {
    if (shown) onAtEnd(true);
  });

  const modifiers = useMemo(() => [onAppear(() => show(true)), onDisappear(() => show(false))], []);

  return <Group modifiers={modifiers}>{children}</Group>;
}

function OwnerMark({ owner, size }: { readonly owner: SectionOwner; readonly size: number }) {
  return (
    <HStack modifiers={[accessibilityHidden()]}>
      {"workspace" in owner ? (
        <WorkspaceTile workspace={owner.workspace} size={size} />
      ) : (
        <Avatar name={owner.person.name} picture={owner.person.picture} size={size} />
      )}
    </HStack>
  );
}

function FormHead({
  title,
  count,
  owner,
  folded,
  endRoom,
}: Pick<ListSectionProps, "count" | "owner"> & {
  readonly title: string;
  readonly folded: boolean | undefined;
  readonly endRoom: boolean;
}) {
  const colors = useColors();
  const reduceMotion = useReduceMotion();
  const stacked = useAccessibilitySize();
  const chevron = useScaledSize(MARK_SIZE.FOLD);
  const mark = useScaledSize(MARK_SIZE.INLINE_GLYPH);
  const rolling = useRollingCount(count ?? 0);

  const words = (
    <HStack spacing={GLYPH_GAP.REGULAR}>
      {owner === undefined ? null : <OwnerMark owner={owner} size={mark} />}
      <Text modifiers={[font(TITLE), foregroundStyle(colors.TEXT_MUTED)]}>{title}</Text>
    </HStack>
  );

  const figures =
    count === undefined ? null : (
      <Text
        modifiers={[
          font({ textStyle: TITLE.textStyle }),
          monospacedDigit(),
          foregroundStyle(colors.TEXT_MUTED),
          ...rolling,
        ]}
      >
        {String(count)}
      </Text>
    );

  const caret =
    folded === undefined ? null : (
      <Image
        {...glyphImage(GLYPH.UNFOLDED)}
        size={chevron}
        color={colors.TEXT_MUTED}
        modifiers={[
          rotationEffect(folded ? FOLD_TURN.FOLDED : FOLD_TURN.OPEN),
          ...(reduceMotion ? [] : [animation(Animation.default, folded)]),
        ]}
      />
    );

  const whole = [
    SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
    accessibilityElement("combine"),
    accessibilityAddTraits(["isHeader"]),
  ];

  if (!stacked) {
    return (
      <HStack spacing={GLYPH_GAP.REGULAR} modifiers={whole}>
        {words}
        {figures}
        <Spacer />
        {caret}
      </HStack>
    );
  }

  return (
    <VStack
      alignment="leading"
      spacing={SPACE.S1}
      modifiers={[frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }), ...whole]}
    >
      {words}
      {figures === null && caret === null && !endRoom ? null : (
        <HStack
          spacing={GLYPH_GAP.REGULAR}
          modifiers={[
            padding({ trailing: endRoom ? PRESS_SIZE : 0 }),
            frame({ minHeight: endRoom ? PRESS_SIZE : 0 }),
          ]}
        >
          {figures}
          <Spacer />
          {caret}
        </HStack>
      )}
    </VStack>
  );
}

function FormAdd({ add }: { readonly add: SectionAdd }) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.GLYPH);
  const [only, ...rest] = add.acts;

  if (only === undefined) return null;

  const glyph = (
    <Image
      {...glyphImage(GLYPH.ADD)}
      size={size}
      color={colors.TEXT_MUTED}
      modifiers={[
        frame({
          minWidth: PRESS_SIZE,
          minHeight: PRESS_SIZE,
          alignment: "trailing",
        }),
        SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
      ]}
    />
  );

  const target = [buttonStyle("borderless")];

  if (rest.length === 0) {
    return (
      <Button onPress={only.onPress} modifiers={[...target, accessibilityLabel(only.label)]}>
        {glyph}
      </Button>
    );
  }

  return (
    <Menu label={glyph} modifiers={[...target, accessibilityLabel(add.label)]}>
      {add.acts.map((act) => (
        <Button key={act.label} {...actContent(act.label, act.symbol)} onPress={act.onPress} />
      ))}
    </Menu>
  );
}

export function SectionFooter({
  words,
  tone,
  link,
  act,
}: {
  readonly words: string;
  readonly tone: FooterTone;
  readonly link?: FooterLink | undefined;
  readonly act?: SectionWordsAct | undefined;
}) {
  const colors = useColors();
  const reached = useServiceReached();
  const offline = tone === FOOTER_TONE.READ_FAILED && !reached;
  const failure = tone === FOOTER_TONE.FAILURE || (tone === FOOTER_TONE.READ_FAILED && reached);
  const danger = tone === FOOTER_TONE.DANGER;
  useAnnounced(failure || danger ? words : undefined, true);

  const type = font({ textStyle: TYPE_ROLE.GROUP_FOOTER });

  if (offline) return <Text modifiers={[type]}>{OFFLINE_READ.title}</Text>;

  if (failure) return <ProblemLine text={words} />;

  if (danger) {
    const said = <Text modifiers={[type, foregroundStyle(colors.DANGER)]}>{words}</Text>;

    if (act === undefined) return said;

    return (
      <HStack spacing={SPACE.S2} alignment="firstTextBaseline">
        {said}
        <Button
          onPress={act.onPress}
          modifiers={[buttonStyle("borderless"), accessibilityLabel(act.heard)]}
        >
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.GROUP_FOOTER, weight: "semibold" }),
              foregroundStyle(colors.ACCENT_TEXT),
            ]}
          >
            {act.label}
          </Text>
        </Button>
      </HStack>
    );
  }

  if (link === undefined) return <Text modifiers={[type]}>{words}</Text>;

  return (
    <Text modifiers={[type, tint(colors.ACCENT)]}>
      {`${words} `}
      <Text markdownEnabled>{`[${link.label}](${link.address})`}</Text>
    </Text>
  );
}

export function FormSection({
  title,
  count,
  owner,
  foldable = false,
  folded: held,
  onFold,
  footer,
  footerTone = FOOTER_TONE.NOTE,
  footerLink,
  footerAct,
  footerComesAndGoes = false,
  add,
  children,
}: ListSectionProps) {
  const [own, setOwn] = useState(false);
  const folded = foldable && (held ?? own);
  const stacked = useAccessibilitySize();
  const reduceMotion = useReduceMotion();
  const inset = useRowInset();
  const sides = useReadingSides();
  const shown = count === 0 ? undefined : count;

  const fold = () => {
    setOwn(!folded);
    onFold?.(!folded);
  };

  const label =
    title === undefined ? undefined : (
      <FormHead
        title={title}
        count={shown}
        owner={owner}
        folded={foldable ? folded : undefined}
        endRoom={add !== undefined && stacked}
      />
    );

  const pressed =
    label === undefined || !foldable ? (
      label
    ) : (
      <Button
        onPress={fold}
        modifiers={[
          buttonStyle("plain"),
          accessibilityAddTraits(["isHeader"]),
          accessibilityLabel(shown === undefined ? `${title}` : `${title}, ${shown}`),
          accessibilityValue(folded ? FOLD_HEARD.SHUT : FOLD_HEARD.OPEN),
          accessibilityHint(FOLD_HINT),
        ]}
      >
        {label}
      </Button>
    );

  const header =
    pressed === undefined || add === undefined ? (
      pressed
    ) : (
      <Overlay alignment={stacked ? "bottomTrailing" : "trailing"}>
        <HStack modifiers={[padding({ trailing: stacked ? 0 : PRESS_SIZE })]}>{pressed}</HStack>
        <Overlay.Content>
          <FormAdd add={add} />
        </Overlay.Content>
      </Overlay>
    );

  const words =
    footer === undefined ? undefined : (
      <SectionFooter words={footer} tone={footerTone} link={footerLink} act={footerAct} />
    );

  return (
    <Section
      modifiers={foldable && !reduceMotion ? [animation(Animation.default, folded)] : []}
      {...(header === undefined
        ? {}
        : {
            header: (
              <HStack
                modifiers={[
                  listRowInsets({ leading: 0, trailing: 0, top: 0, bottom: 0 }),
                  padding({
                    leading: sides + inset.lead,
                    trailing: sides + inset.margin,
                    vertical: HEAD_VERTICAL,
                  }),
                  frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
                ]}
              >
                {header}
              </HStack>
            ),
          })}
      {...(words === undefined && !footerComesAndGoes
        ? {}
        : {
            footer: (
              <VStack
                alignment="leading"
                modifiers={!footerComesAndGoes && sides > 0 ? [padding({ horizontal: sides })] : []}
              >
                {words}
              </VStack>
            ),
          })}
    >
      {folded ? [] : children}
    </Section>
  );
}
