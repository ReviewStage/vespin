import { type ComponentProps, createContext, type ReactNode, useContext } from "react";
import { Text as ReactNativeText, StyleSheet, type TextProps, type TextStyle } from "react-native";
import { useBoldText } from "./accessibility.js";
import { LINE_HEIGHT_SCALE, TEXT_FONT } from "./tokens/type.js";

type Weight = NonNullable<TextStyle["fontWeight"]>;

const BOLDER = {
  "100": "300",
  "200": "400",
  "300": "400",
  "400": "500",
  normal: "500",
  "500": "600",
  "600": "700",
  "700": "700",
  bold: "700",
  "800": "900",
  "900": "900",
} as const satisfies Record<string, Weight>;

function isListed(weight: string): weight is keyof typeof BOLDER {
  return Object.hasOwn(BOLDER, weight);
}

function bolder(weight: Weight): Weight {
  const key = String(weight);

  return isListed(key) ? BOLDER[key] : weight;
}

type Drawn = { readonly family: string; readonly weight: Weight };

const DEFAULT_SIZE = 14;

const RAMP = createContext<TextProps["dynamicTypeRamp"]>(undefined);

export function ExtensionTextRamp({ children }: { readonly children: ReactNode }) {
  return <RAMP.Provider value="body">{children}</RAMP.Provider>;
}

export function useTextRamp(): TextProps["dynamicTypeRamp"] {
  return useContext(RAMP);
}

const AROUND = createContext<Drawn | undefined>(undefined);

function leading(flat: TextStyle, led: boolean): TextStyle {
  if (flat.lineHeight !== undefined || (!led && flat.fontSize === undefined)) return {};

  return { lineHeight: (flat.fontSize ?? DEFAULT_SIZE) * LINE_HEIGHT_SCALE };
}

export function NativeText({ style, ...props }: ComponentProps<typeof ReactNativeText>) {
  const around = useContext(AROUND);
  const ramp = useTextRamp();
  const bold = useBoldText();
  const flat: TextStyle = StyleSheet.flatten(style) ?? {};
  const named = flat.fontWeight ?? (around === undefined ? "400" : undefined);

  const drawn: Drawn = {
    family: flat.fontFamily ?? around?.family ?? TEXT_FONT,
    weight: named === undefined ? (around?.weight ?? "400") : bold ? bolder(named) : named,
  };

  return (
    <AROUND.Provider value={drawn}>
      <ReactNativeText
        dynamicTypeRamp={ramp}
        {...props}
        style={[
          style,
          {
            fontFamily: drawn.family,
            fontWeight: drawn.weight,
            ...leading(flat, around === undefined),
          },
        ]}
      />
    </AROUND.Provider>
  );
}
