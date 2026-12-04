import { NativeText as Text } from "./native-text.js";
import { useColors } from "./tokens/colors.js";
import { ROLE_SIZE } from "./tokens/type.js";

export function MediaCaption({ caption }: { readonly caption: string | undefined }) {
  const colors = useColors();

  if (caption === undefined || caption === "") return null;

  return <Text style={{ fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT_MUTED }}>{caption}</Text>;
}
