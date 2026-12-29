import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { type Glyph, glyphSymbol } from "./glyph.js";
import { glyphBox, glyphHeight, glyphRoom } from "./glyph-box-model.js";

export function NativeGlyph({
  glyph,
  size,
  color,
  weight,
}: {
  readonly glyph: Glyph;
  readonly size: number;
  readonly color: string;
  readonly weight?: SymbolViewProps["weight"];
}) {
  const box = glyphBox(glyph, size);

  return (
    <SymbolView
      name={glyphSymbol(glyph)}
      size={box}
      tintColor={color}
      {...(weight === undefined ? {} : { weight })}
      style={{
        marginHorizontal: (glyphRoom(glyph, size) - box) / 2,
        marginVertical: (glyphHeight(glyph, size) - box) / 2,
      }}
      accessibilityElementsHidden
    />
  );
}
