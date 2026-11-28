// chip-mark.tsx -- the mark a chip in a line of words leads with for the entity it names, as the panel's `entity-mark.tsx` draws it: a task's status, an agent's harness or a Manager's face, a person's face, a thread's ask, a workspace's tile, an MCP server's provider, what fires an automation, a machine's device and whether it is online, a file's type, the app's own mark, an app on a Mac's icon.

import { accountPictureAt, pinnedPictureUrl } from "@repo/features/account-picture";
import { FIRING_MARK } from "@repo/features/automation-firing-mark";
import { identityLetter } from "@repo/features/workspace-tile";
import { SymbolView } from "expo-symbols";
import { createContext, type ReactNode, useContext, useState } from "react";
import { Image as Photo, PixelRatio, Text, useColorScheme, View } from "react-native";
import { BRAND_MARK_ASSET } from "./brand-mark.js";
import { CHIP_MARK, type ChipMark, type ChipMarkOf } from "./chip-mark-model.js";
import { firingLook } from "./firing-look.js";
import { GLYPH, type Glyph, glyphSymbol } from "./glyph.js";
import { InlineHost } from "./inline-host.js";
import {
  INTEGRATION_MARK_ASSET,
  INTEGRATION_MARK_TEMPLATE,
  LINK_SITE_MARK_ASSET,
} from "./integration-marks.js";
import {
  MANAGER_FACE_EDGE_WIDTH,
  MANAGER_FACE_EMOJI_SCALE,
  MANAGER_FACE_GLYPH_SCALE,
  managerFaceAsset,
  managerFaceEdge,
  managerFaceFill,
  managerFaceGlyph,
  managerFaceInk,
} from "./manager-face-look.js";
import { HARNESS_MARK_ASSET, TILE_ROUNDING } from "./mark-look.js";
import { WorkingMark } from "./marks.js";
import { LoaderImage, PICTURE_FIT, type PictureRef, usePictureRef } from "./picture-source.js";
import { type BrandColors, toneColor } from "./tokens/colors.js";
import { ON_IDENTITY } from "./tokens/identity-hues.js";
import { tileHue } from "./workspace-tile-model.js";

const NO_MARKS: ChipMarkOf = () => undefined;

const ChipMarkContext = createContext<ChipMarkOf>(NO_MARKS);

/**
 * Hands every line of words under it what the app holds of the entities its
 * chips name, so a chip in a message, a transcript, or a description leads
 * with its entity's own mark wherever it stands, from one reading of the
 * app's state rather than one per chip.
 */
export function ChipMarkProvider({
  markOf,
  children,
}: {
  readonly markOf: ChipMarkOf;
  readonly children: ReactNode;
}) {
  return <ChipMarkContext value={markOf}>{children}</ChipMarkContext>;
}

/**
 * How the app reads an app's icon of the reader's own Macs by its bundle id,
 * as a hook: none for no app, none until a Mac answers, and none where none
 * can; the same function for the app's life.
 */
export type UseAskedAppIcon = (app: string | undefined) => string | undefined;

const noAskedIcon: UseAskedAppIcon = () => undefined;

const AppIconAskContext = createContext<UseAskedAppIcon>(noAskedIcon);

/**
 * Hands every chip under it the app's read of an app's icon as one of the
 * reader's own Macs answers for it, which a chip of an app the app holds no
 * icon for asks as it draws, so only an app a chip names is ever asked
 * after. It stands at the app's root and is never swapped, since a chip
 * calls what it hands as a hook.
 */
export function AppIconAskProvider({
  useAsked,
  children,
}: {
  readonly useAsked: UseAskedAppIcon;
  readonly children: ReactNode;
}) {
  return <AppIconAskContext value={useAsked}>{children}</AppIconAskContext>;
}

/** The marks the app holds for the entities chips name; none outside a `ChipMarkProvider`. */
export function useChipMarkOf(): ChipMarkOf {
  return useContext(ChipMarkContext);
}

/** A glyph in a `size`-point square, through the system's symbol view, which reads the app's Lucide symbols too, so a chip costs no SwiftUI host of its own. */
export function ChipSymbol({
  glyph,
  size,
  color,
}: {
  readonly glyph: Glyph;
  readonly size: number;
  readonly color: string;
}) {
  return (
    <SymbolView
      name={glyphSymbol(glyph)}
      size={size}
      tintColor={color}
      accessibilityElementsHidden
    />
  );
}

/** A picture, or the letters it stands in for where there is none or it failed; nothing while it loads, so the letters never show first. */
function PictureOverLetters({
  address,
  size,
  corner,
  ground,
  ink,
  letters,
  letterScale,
  edge,
}: {
  readonly address: string | undefined;
  readonly size: number;
  readonly corner: number;
  readonly ground: string;
  readonly ink: string;
  readonly letters: string;
  readonly letterScale: number;
  /** The hairline its ground stands inside, such as an emoji face's in the light; none where none is given. */
  readonly edge?: string | undefined;
}) {
  const [failed, setFailed] = useState<string | undefined>(undefined);
  const shown = address !== undefined && address !== failed;
  const box = { width: size, height: size, borderRadius: corner, overflow: "hidden" } as const;
  // Note that the letters take no text scale of their own, since `size` already carries the reader's.

  return (
    <View
      style={[box, { alignItems: "center", justifyContent: "center" }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {shown ? null : (
        <>
          <View
            style={[
              box,
              { position: "absolute", backgroundColor: ground },
              edge === undefined
                ? undefined
                : { borderWidth: MANAGER_FACE_EDGE_WIDTH, borderColor: edge },
            ]}
          />
          <Text
            allowFontScaling={false}
            style={{ fontSize: size * letterScale, fontWeight: "600", color: ink }}
          >
            {letters}
          </Text>
        </>
      )}
      {shown ? (
        <Photo
          source={{ uri: address }}
          onError={() => setFailed(address)}
          style={[box, { position: "absolute" }]}
        />
      ) : null}
    </View>
  );
}

/** The share of a face or tile its one letter stands at, as `Avatar`'s and `WorkspaceTile`'s. */
const LETTER_SCALE = 0.5;

/** A provider's or a site's mark from the asset catalog, the desktop's own vector, a template mark in the muted ink. */
function ProviderMarkImage({
  asset,
  template,
  size,
  colors,
}: {
  readonly asset: string;
  readonly template: boolean;
  readonly size: number;
  readonly colors: BrandColors;
}) {
  return (
    <Photo
      source={{ uri: asset }}
      style={{ width: size, height: size, tintColor: template ? colors.TEXT_MUTED : undefined }}
      resizeMode="contain"
      accessibilityElementsHidden
    />
  );
}

/**
 * An app on a Mac by its own icon, read where it is drawn so its landing
 * draws the mark alone: the one a Mac posted or a call kept, else as the
 * reader's own Macs answer when asked (`AppIconAskProvider`); an app's
 * glyph holds its seat while it is read or where none can be, as the
 * panel's `AppIcon` stands a screen there.
 */
function AppIconMark({
  app,
  icon,
  size,
  colors,
}: {
  readonly app: string;
  readonly icon: PictureRef | undefined;
  readonly size: number;
  readonly colors: BrandColors;
}) {
  const useAsked = useContext(AppIconAskContext);
  // Note that a Mac is asked only for an app the app holds no icon for, so a chip it already draws asks nothing.
  const asked = useAsked(icon === undefined ? app : undefined);
  const drawn = usePictureRef(icon ?? asked) ?? undefined;

  if (drawn === undefined)
    return <ChipSymbol glyph={GLYPH.APP} size={size} color={colors.TEXT_MUTED} />;

  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <LoaderImage source={drawn} fit={PICTURE_FIT.CONTAIN} style={{ width: size, height: size }} />
    </View>
  );
}

/** The share of a glyph its status dot stands at, as the panel's status glyph's 6 px dot on a 16 px glyph. */
const STATUS_DOT_SCALE = 6 / 16;

/**
 * A machine's device glyph wearing its standing's dot at its lower trailing
 * corner, as the panel's status glyph wears one. Note that the dot is ringed
 * in the chip's own fill, since a chip stands on that one fill alone, where
 * the panel cuts a hole that reads on any ground.
 */
function MachineChipMark({
  glyph,
  dot,
  size,
  colors,
}: {
  readonly glyph: Glyph;
  readonly dot: string;
  readonly size: number;
  readonly colors: BrandColors;
}) {
  const side = size * STATUS_DOT_SCALE;

  return (
    <View style={{ width: size, height: size }} accessibilityElementsHidden>
      <ChipSymbol glyph={glyph} size={size} color={colors.TEXT_MUTED} />
      <View
        style={{
          position: "absolute",
          right: 0,
          bottom: 0,
          width: side,
          height: side,
          borderRadius: side / 2,
          borderWidth: side / 4,
          borderColor: colors.FILL_STRONG,
          backgroundColor: dot,
        }}
      />
    </View>
  );
}

/** A chip's mark at `size` points, as the panel's chip draws its entity's. */
export function ChipMarkView({
  mark,
  size,
  colors,
}: {
  readonly mark: ChipMark;
  readonly size: number;
  readonly colors: BrandColors;
}) {
  const dark = useColorScheme() === "dark";

  const scaled = (address: string | undefined) =>
    address === undefined ? undefined : accountPictureAt(address, size * PixelRatio.get());

  switch (mark.kind) {
    case CHIP_MARK.GLYPH:
      return <ChipSymbol glyph={mark.glyph} size={size} color={toneColor(colors, mark.tone)} />;
    case CHIP_MARK.FACE:
      return (
        <PictureOverLetters
          address={scaled(pinnedPictureUrl(mark.picture))}
          size={size}
          corner={size / 2}
          ground={colors.AVATAR_TILE}
          ink={colors.AVATAR_INK}
          letters={identityLetter(mark.name)}
          letterScale={LETTER_SCALE}
        />
      );
    case CHIP_MARK.HARNESS:
      return (
        <Photo
          source={{ uri: HARNESS_MARK_ASSET[mark.harness] }}
          style={{ width: size, height: size }}
          resizeMode="contain"
          accessibilityElementsHidden
        />
      );
    case CHIP_MARK.MANAGER: {
      const glyph = managerFaceGlyph(mark.face);

      // Note that among words a face is too small to hold the working disc, so its mood alone says it works, as the panel's face among words does.
      if (glyph !== undefined)
        return (
          <ChipSymbol
            glyph={glyph}
            size={size * MANAGER_FACE_GLYPH_SCALE}
            color={managerFaceInk(mark.face, dark, colors.TEXT)}
          />
        );

      if (mark.face.emoji !== undefined)
        return (
          <PictureOverLetters
            address={undefined}
            size={size}
            corner={size / 2}
            ground={managerFaceFill(mark.face, dark)}
            ink={colors.TEXT}
            letters={mark.face.emoji}
            letterScale={MANAGER_FACE_EMOJI_SCALE}
            edge={managerFaceEdge(dark)}
          />
        );

      return (
        <Photo
          source={{ uri: managerFaceAsset(mark.face, mark.working) }}
          style={{ width: size, height: size }}
          resizeMode="contain"
          accessibilityElementsHidden
        />
      );
    }

    case CHIP_MARK.PROVIDER:
      return (
        <ProviderMarkImage
          asset={INTEGRATION_MARK_ASSET[mark.provider]}
          template={INTEGRATION_MARK_TEMPLATE.has(mark.provider)}
          size={size}
          colors={colors}
        />
      );
    case CHIP_MARK.SITE:
      return (
        <ProviderMarkImage
          asset={LINK_SITE_MARK_ASSET[mark.site]}
          template={INTEGRATION_MARK_TEMPLATE.has(mark.site)}
          size={size}
          colors={colors}
        />
      );
    case CHIP_MARK.AUTOMATION:
      // Note that only a working run's chip hosts SwiftUI, for the working mark, so a chip at rest costs no host of its own.
      if (mark.working) {
        return (
          <InlineHost style={{ width: size, height: size }}>
            <WorkingMark side={size} />
          </InlineHost>
        );
      }

      return mark.firing.kind === FIRING_MARK.PROVIDER ? (
        <ProviderMarkImage
          asset={INTEGRATION_MARK_ASSET[mark.firing.provider]}
          template={INTEGRATION_MARK_TEMPLATE.has(mark.firing.provider)}
          size={size}
          colors={colors}
        />
      ) : (
        <ChipSymbol glyph={firingLook(mark.firing).symbol} size={size} color={colors.TEXT_MUTED} />
      );
    case CHIP_MARK.FILE:
      return (
        <Photo
          source={{ uri: mark.asset }}
          style={{ width: size, height: size }}
          resizeMode="contain"
          accessibilityElementsHidden
        />
      );
    case CHIP_MARK.MACHINE:
      return (
        <MachineChipMark
          glyph={mark.glyph}
          dot={toneColor(colors, mark.tone)}
          size={size}
          colors={colors}
        />
      );
    case CHIP_MARK.BRAND:
      return (
        <Photo
          source={{ uri: BRAND_MARK_ASSET }}
          style={{ width: size, height: size }}
          resizeMode="contain"
          accessibilityElementsHidden
        />
      );
    case CHIP_MARK.APP_ICON:
      return <AppIconMark app={mark.app} icon={mark.icon} size={size} colors={colors} />;
    case CHIP_MARK.TILE:
      return (
        <PictureOverLetters
          address={mark.workspace.photo ?? scaled(pinnedPictureUrl(mark.workspace.picture))}
          size={size}
          corner={size * TILE_ROUNDING}
          ground={tileHue(mark.workspace.id, dark)}
          ink={ON_IDENTITY}
          letters={identityLetter(mark.workspace.name)}
          letterScale={LETTER_SCALE}
        />
      );
  }
}
