// media-caption.tsx -- the caption under a picture, a recording, a sound clip, or a file: its short line in the muted ink, as the panel draws one under a picture (`PictureBlock`).

import { NativeText as Text } from "./native-text.js";
import { useColors } from "./tokens/colors.js";
import { ROLE_SIZE } from "./tokens/type.js";

/**
 * The caption under media, wrapping rather than cut short, as the panel
 * draws the title of a picture's Markdown (`![alt](address "caption")`) and
 * the caption an agent showed a picture with; nothing where it has none.
 * Note that it may run wider than a skinny picture over it, as the panel's
 * does, since it wraps at its column rather than at the picture.
 */
export function MediaCaption({ caption }: { readonly caption: string | undefined }) {
  const colors = useColors();

  if (caption === undefined || caption === "") return null;

  return <Text style={{ fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT_MUTED }}>{caption}</Text>;
}
