import type { ManagerFace } from "@repo/features/manager-face";
import { MANAGER_BACKGROUND_KIND, type ManagerBackground } from "@repo/wire/agents";
import { createContext, type ReactNode, useContext, useMemo } from "react";
import { StyleSheet, useColorScheme, View } from "react-native";
import { useIncreaseContrast, useReduceTransparency } from "./accessibility.js";
import { CardSurfaceProvider } from "./card.js";
import {
  auroraGlows,
  auroraGround,
  type BackgroundGlow,
  glowImage,
  washGlows,
} from "./chat-background-model.js";
import { managerFaceFill } from "./manager-face-look.js";
import { useColors } from "./tokens/colors.js";

const CARD_OVER_BACKGROUND = {
  DARK: { fill: "#1a1a1acc", edge: "#ffffff1f" },
  LIGHT: { fill: "#ffffffb3", edge: "#0000001a" },
} as const;

const styles = StyleSheet.create({
  fill: { ...StyleSheet.absoluteFill, overflow: "hidden" },
  glow: { position: "absolute" },
});

const OverBackground = createContext(false);

export function useOverChatBackground(): boolean {
  return useContext(OverBackground);
}

const percent = (share: number) => `${share * 100}%` as const;

function Glow({ glow }: { readonly glow: BackgroundGlow }) {
  return (
    <View
      style={[
        styles.glow,
        {
          left: percent(glow.left),
          top: percent(glow.top),
          width: percent(glow.width),
          height: percent(glow.height),
          transform: [{ rotate: `${glow.turn}deg` }],
          backgroundImage: glowImage(glow),
        },
      ]}
    />
  );
}

export function useShownChatBackground(
  background: ManagerBackground | null | undefined,
): ManagerBackground | undefined {
  const plain = useIncreaseContrast();

  return plain ? undefined : (background ?? undefined);
}

export function ChatBackground({
  background,
  face,
}: {
  readonly background: ManagerBackground;
  readonly face: ManagerFace | undefined;
}) {
  const dark = useColorScheme() === "dark";
  const { ACCENT } = useColors();
  const fill = face === undefined ? ACCENT : managerFaceFill(face, dark);
  const aurora = background.kind === MANAGER_BACKGROUND_KIND.AURORA;

  const glows = useMemo(
    () => (aurora ? auroraGlows(dark) : washGlows(fill, dark)),
    [aurora, dark, fill],
  );

  return (
    <View
      style={[styles.fill, aurora ? { backgroundImage: auroraGround(dark) } : undefined]}
      pointerEvents="none"
      accessibilityElementsHidden
    >
      {glows.map((glow) => (
        <Glow key={`${glow.left} ${glow.top}`} glow={glow} />
      ))}
    </View>
  );
}

export function OverChatBackground({
  over,
  children,
}: {
  readonly over: boolean;
  readonly children: ReactNode;
}) {
  const dark = useColorScheme() === "dark";
  const colors = useColors();
  const opaque = useReduceTransparency();

  const card =
    over && !opaque
      ? CARD_OVER_BACKGROUND[dark ? "DARK" : "LIGHT"]
      : { fill: colors.SURFACE, edge: colors.CHIP_EDGE };

  return (
    <OverBackground value={over}>
      <CardSurfaceProvider {...card}>{children}</CardSurfaceProvider>
    </OverBackground>
  );
}
