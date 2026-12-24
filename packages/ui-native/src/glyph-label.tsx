import { HStack, Image, Label } from "@expo/ui/swift-ui";
import { foregroundStyle, tag } from "@expo/ui/swift-ui/modifiers";
import type { ReactElement, ReactNode } from "react";
import { useColorScheme } from "react-native";
import { font } from "./font.js";
import { type Glyph, glyphImage, type MarkLayer } from "./glyph.js";
import { type ChoiceLook, MENU_ICON, type MenuPhotoFile } from "./row-menu-model.js";
import { sectionInk } from "./section-ink.js";
import { Text } from "./text.js";
import { GLYPH_GAP, MARK_SIZE } from "./tokens/space.js";
import type { StatusTone } from "./tokens/status-tone.js";
import { TYPE_ROLE } from "./tokens/type.js";

type GlyphTextStyle = "body" | "callout" | "subheadline" | "footnote" | "caption";

export function GlyphImage({
  glyph,
  textStyle = "body",
  color,
  menuColor,
  under,
  dot,
}: {
  readonly glyph: Glyph;
  readonly textStyle?: GlyphTextStyle | undefined;
  readonly color?: string | undefined;
  readonly menuColor?: string | undefined;
  readonly under?: MarkLayer | undefined;
  readonly dot?: MenuDot | undefined;
}) {
  return (
    <Image
      {...glyphImage(glyph)}
      {...menuDot(dot)}
      {...(menuColor === undefined ? {} : { originalColor: menuColor })}
      {...(under === undefined ? {} : { underAssetName: under.glyph, underOpacity: under.opacity })}
      {...(color === undefined ? {} : { color })}
      modifiers={[font({ textStyle })]}
    />
  );
}

export type MenuDot = { readonly color: string | undefined };

function menuDot(dot: MenuDot | undefined) {
  if (dot === undefined) return {};
  const drawn = { cornerDotSize: MARK_SIZE.DOT, cornerDotGap: MARK_SIZE.CORNER_DOT_GAP };

  return dot.color === undefined ? drawn : { ...drawn, cornerDot: dot.color };
}

function MenuPhoto({
  photo,
  corner,
  dot,
}: {
  readonly photo: MenuPhotoFile;
  readonly corner?: number | undefined;
  readonly dot?: MenuDot | undefined;
}) {
  return (
    <Image
      uiImage={photo}
      photoSize={MARK_SIZE.MENU_PHOTO}
      {...(corner === undefined ? {} : { photoCorner: corner })}
      {...menuDot(dot)}
    />
  );
}

function GlyphLabel({
  title,
  glyph,
  textStyle,
  color,
  under,
}: {
  readonly title: string;
  readonly glyph: Glyph;
  readonly textStyle?: GlyphTextStyle | undefined;
  readonly color?: string | undefined;
  readonly under?: MarkLayer | undefined;
}) {
  return (
    <Label
      title={title}
      icon={<GlyphImage glyph={glyph} textStyle={textStyle} menuColor={color} under={under} />}
    />
  );
}

export function LookIcon({
  look,
  toneInk,
}: {
  readonly look: ChoiceLook;
  readonly toneInk: (tone: StatusTone) => string;
}) {
  const dark = useColorScheme() === "dark";

  switch (look.kind) {
    case MENU_ICON.GLYPH:
      return (
        <GlyphImage
          glyph={look.glyph}
          menuColor={
            look.section !== undefined
              ? sectionInk(look.section, dark)
              : look.tone === undefined
                ? undefined
                : toneInk(look.tone)
          }
          under={look.under}
        />
      );
    case MENU_ICON.PHOTO:
      return <MenuPhoto photo={look.photo} corner={look.corner} />;
    case MENU_ICON.EMOJI:
      return (
        <Image
          emoji={look.emoji}
          emojiSize={MARK_SIZE.MENU_PHOTO}
          {...(look.disc === undefined
            ? {}
            : { emojiDisc: dark ? look.disc.dark : look.disc.light })}
          {...(look.disc?.edge === undefined || dark ? {} : { emojiDiscEdge: look.disc.edge })}
        />
      );
    case MENU_ICON.MARK:
      return look.sized ? (
        <Image assetName={look.asset} assetSize={MARK_SIZE.MENU_PHOTO} />
      ) : (
        <Image assetName={look.asset} />
      );
  }
}

export function PickOption({
  label,
  value,
  look,
  toneInk,
}: {
  readonly label: string;
  readonly value: string;
  readonly look: ChoiceLook | undefined;
  readonly toneInk: (tone: StatusTone) => string;
}) {
  const tagged = [tag(value)];

  if (look === undefined) return <Text modifiers={tagged}>{label}</Text>;

  return (
    <Label title={label} icon={<LookIcon look={look} toneInk={toneInk} />} modifiers={tagged} />
  );
}

export function PickedValue({
  label,
  look,
  ink,
  toneInk,
}: {
  readonly label: string;
  readonly look: ChoiceLook | undefined;
  readonly ink: string;
  readonly toneInk: (tone: StatusTone) => string;
}) {
  const words = (
    <Text modifiers={[font({ textStyle: TYPE_ROLE.ROW_TITLE }), foregroundStyle(ink)]}>
      {label}
    </Text>
  );

  if (look === undefined) return words;

  return (
    <HStack spacing={GLYPH_GAP.ROW}>
      {look.kind === MENU_ICON.GLYPH ? (
        <GlyphImage glyph={look.glyph} color={look.tone === undefined ? ink : toneInk(look.tone)} />
      ) : look.kind === MENU_ICON.MARK ? (
        <Image assetName={look.asset} assetSize={MARK_SIZE.MENU_PHOTO} />
      ) : (
        <LookIcon look={look} toneInk={toneInk} />
      )}
      {words}
    </HStack>
  );
}

export function actContent(
  label: string,
  glyph: Glyph | undefined,
  textStyle?: GlyphTextStyle,
  color?: string,
  photo?: MenuPhotoFile,
  under?: MarkLayer,
): { readonly label: string } | { readonly children: ReactElement } {
  if (photo !== undefined)
    return { children: <Label title={label} icon={<MenuPhoto photo={photo} />} /> };

  return glyph === undefined
    ? { label }
    : {
        children: (
          <GlyphLabel
            title={label}
            glyph={glyph}
            textStyle={textStyle}
            color={color}
            under={under}
          />
        ),
      };
}

export function menuActContent(
  label: string,
  glyph: Glyph | undefined,
  detail: string | undefined,
  color?: string,
  photo?: MenuPhotoFile,
  dot?: MenuDot,
): { readonly label: string } | { readonly children: ReactElement } {
  if (detail === undefined && dot === undefined)
    return actContent(label, glyph, undefined, color, photo);

  return {
    children: (
      <>
        <Text>{label}</Text>
        {detail === undefined ? null : <Text>{detail}</Text>}
        {photo !== undefined ? (
          <MenuPhoto photo={photo} dot={dot} />
        ) : glyph === undefined ? null : (
          <GlyphImage glyph={glyph} menuColor={color} dot={dot} />
        )}
      </>
    ),
  };
}

export function menuLabel(label: string, glyph: Glyph | undefined): ReactNode {
  return glyph === undefined ? label : <GlyphLabel title={label} glyph={glyph} />;
}
