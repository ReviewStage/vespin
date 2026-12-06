import { repositoryPathOf } from "./repository-path.ts";

export const NATIVE_SIZE_GUARD_RULE = "vespin/native-size-on-scale";

const UI_NATIVE_SOURCE = "packages/ui-native/src/";

const UI_NATIVE_TOKENS = "packages/ui-native/src/tokens/";

const TEST_FILE = /\.test\.tsx?$/u;

export const SIZE_TOKEN_MODULE = /(?:^|\/)tokens\/space(?:\.js|\.ts)?$/u;

export const SIZE_KEYS: ReadonlySet<string> = new Set([
  "all",
  "borderBottomEndRadius",
  "borderBottomLeftRadius",
  "borderBottomRightRadius",
  "borderBottomStartRadius",
  "borderRadius",
  "borderTopEndRadius",
  "borderTopLeftRadius",
  "borderTopRightRadius",
  "borderTopStartRadius",
  "bottom",
  "columnGap",
  "cornerRadius",
  "gap",
  "height",
  "horizontal",
  "idealHeight",
  "idealWidth",
  "inset",
  "leading",
  "left",
  "margin",
  "marginBottom",
  "marginEnd",
  "marginHorizontal",
  "marginLeft",
  "marginRight",
  "marginStart",
  "marginTop",
  "marginVertical",
  "maxHeight",
  "maxWidth",
  "minHeight",
  "minWidth",
  "padding",
  "paddingBottom",
  "paddingEnd",
  "paddingHorizontal",
  "paddingLeft",
  "paddingRight",
  "paddingStart",
  "paddingTop",
  "paddingVertical",
  "right",
  "rowGap",
  "size",
  "spacing",
  "top",
  "trailing",
  "vertical",
  "width",
  "x",
  "y",
]);

export const SIZE_CALLS: ReadonlySet<string> = new Set([
  "cornerRadius",
  "padding",
  "useScaledSize",
]);

export function isNativeStyleSource(filename: string): boolean {
  const file = repositoryPathOf(filename);
  return (
    file.startsWith(UI_NATIVE_SOURCE) && !file.startsWith(UI_NATIVE_TOKENS) && !TEST_FILE.test(file)
  );
}
