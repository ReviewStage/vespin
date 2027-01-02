import { Predicate } from "effect";
import { Image } from "expo-image";
import { createContext, type ReactNode, useContext } from "react";
import { StyleSheet, useColorScheme, View } from "react-native";
import { useIncreaseContrast, useReduceTransparency } from "./accessibility.js";
import { CardSurfaceProvider } from "./card.js";
import { CHAT_BACKGROUND_FILL, photoTreatment } from "./chat-background-model.js";
import { pictureUri, usePictureEvents, usePictureRef } from "./picture-source.js";
import { ReplayPrivate } from "./replay-private.js";
import { useColors } from "./tokens/colors.js";
import { RADIUS, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";

const styles = StyleSheet.create({
  fill: { ...StyleSheet.absoluteFill, overflow: "hidden" },
  redWords: {
    marginHorizontal: -SPACE.S2,
    marginVertical: -SPACE_OFF_GRID.S0_5,
    paddingHorizontal: SPACE.S2,
    paddingVertical: SPACE_OFF_GRID.S0_5,
    borderRadius: RADIUS.L,
  },
});

const OverBackground = createContext(false);

export function useOverChatBackground(): boolean {
  return useContext(OverBackground);
}

function useTheme() {
  return useColorScheme() === "dark" ? "DARK" : "LIGHT";
}

function useBackgroundFill() {
  return CHAT_BACKGROUND_FILL[useTheme()];
}

export function useShownChatBackground<Background>(
  background: Background | undefined,
): Background | undefined {
  return useIncreaseContrast() ? undefined : background;
}

export function ChatBackground({
  photo,
}: {
  readonly photo: { readonly dark: string; readonly light: string };
}) {
  const theme = useTheme();
  const treatment = photoTreatment(photo, theme);

  const source = usePictureRef({
    pictureId: theme === "DARK" ? photo.dark : photo.light,
    peek: () => undefined,
  });

  const events = usePictureEvents();

  if (source === undefined || source === null) return null;
  const uri = pictureUri(source);

  return (
    <ReplayPrivate style={styles.fill} pointerEvents="none" accessibilityElementsHidden>
      <Image
        source={Predicate.isString(source) ? source : { uri, headers: { ...source.headers } }}
        cachePolicy="memory"
        recyclingKey={uri}
        contentFit="cover"
        blurRadius={treatment?.blurRadius ?? 0}
        style={StyleSheet.absoluteFill}
        onError={() => events?.failed(uri)}
        accessible={false}
      />
      {treatment === undefined ? null : (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: treatment.scrim }]} />
      )}
    </ReplayPrivate>
  );
}

export function OverChatBackground({
  over,
  children,
}: {
  readonly over: boolean;
  readonly children: ReactNode;
}) {
  const colors = useColors();
  const opaque = useReduceTransparency();
  const { CARD, EDGE } = useBackgroundFill();

  const card =
    over && !opaque ? { fill: CARD, edge: EDGE } : { fill: colors.SURFACE, edge: colors.CHIP_EDGE };

  return (
    <OverBackground value={over}>
      <CardSurfaceProvider {...card}>{children}</CardSurfaceProvider>
    </OverBackground>
  );
}

export function RedWordsBacking({ children }: { readonly children: ReactNode }) {
  const over = useOverChatBackground();
  const opaque = useReduceTransparency();
  const { GROUND } = useColors();
  const { RED_WORDS } = useBackgroundFill();

  if (!over) return children;

  return (
    <View style={[styles.redWords, { backgroundColor: opaque ? GROUND : RED_WORDS }]}>
      {children}
    </View>
  );
}
