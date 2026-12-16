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
import { useFacesShowWork, WorkingMark } from "./marks.js";
import { LoaderImage, PICTURE_FIT, type PictureRef, usePictureRef } from "./picture-source.js";
import { type BrandColors, toneColor } from "./tokens/colors.js";
import { ON_IDENTITY } from "./tokens/identity-hues.js";
import { tileHue } from "./workspace-tile-model.js";

const NO_MARKS: ChipMarkOf = () => undefined;

const ChipMarkContext = createContext<ChipMarkOf>(NO_MARKS);

export function ChipMarkProvider({
  markOf,
  children,
}: {
  readonly markOf: ChipMarkOf;
  readonly children: ReactNode;
}) {
  return <ChipMarkContext value={markOf}>{children}</ChipMarkContext>;
}

export type UseAskedAppIcon = (app: string | undefined) => string | undefined;

const noAskedIcon: UseAskedAppIcon = () => undefined;

const AppIconAskContext = createContext<UseAskedAppIcon>(noAskedIcon);

export function AppIconAskProvider({
  useAsked,
  children,
}: {
  readonly useAsked: UseAskedAppIcon;
  readonly children: ReactNode;
}) {
  return <AppIconAskContext value={useAsked}>{children}</AppIconAskContext>;
}

export function useChipMarkOf(): ChipMarkOf {
  return useContext(ChipMarkContext);
}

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
  readonly edge?: string | undefined;
}) {
  const [failed, setFailed] = useState<string | undefined>(undefined);
  const shown = address !== undefined && address !== failed;
  const box = { width: size, height: size, borderRadius: corner, overflow: "hidden" } as const;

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

const LETTER_SCALE = 0.5;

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

const STATUS_DOT_SCALE = 6 / 16;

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
  const showsWork = useFacesShowWork();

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
          source={{ uri: managerFaceAsset(mark.face, mark.working && showsWork) }}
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
      if (mark.working && showsWork) {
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
