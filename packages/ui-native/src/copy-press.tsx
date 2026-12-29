import { SymbolView } from "expo-symbols";
import { useEffect } from "react";
import { StyleSheet } from "react-native";
import { useAnnounced } from "./accessibility.js";
import { GLYPH, glyphSymbol } from "./glyph.js";
import { KEEP_ACT, KEEP_SYMBOL } from "./keep-model.js";
import { Press } from "./press.js";
import { useRecycledRowState } from "./recycled-row.js";
import { useColors } from "./tokens/colors.js";
import { MARK_SIZE, PRESS_SIZE, SPACE_OFF_GRID } from "./tokens/space.js";

export const COPY_BAR_PADDING = SPACE_OFF_GRID.S1_5;

const COPIED = "Copied";

const COPIED_MS = 2000;

const styles = StyleSheet.create({
  copy: {
    minWidth: PRESS_SIZE,
    minHeight: PRESS_SIZE,
    marginVertical: -COPY_BAR_PADDING,
    marginEnd: -SPACE_OFF_GRID.S2_5,
    alignItems: "center",
    justifyContent: "center",
  },
});

interface CopiedMark {
  readonly copied: boolean;
  readonly onCopied: () => void;
}

export function useCopiedMark(): CopiedMark {
  const [copies, setCopies] = useRecycledRowState(0);
  const copied = copies > 0;

  useAnnounced(copied ? COPIED : undefined);

  useEffect(() => {
    if (copies === 0) return undefined;
    const rest = setTimeout(() => setCopies(0), COPIED_MS);

    return () => clearTimeout(rest);
  }, [copies, setCopies]);

  return { copied, onCopied: () => setCopies((held) => held + 1) };
}

export function copyLabel(what: string, copied: boolean): string {
  return copied ? COPIED : `Copy ${what}`;
}

export function CopyPress({
  what,
  onCopy,
}: {
  readonly what: string;
  readonly onCopy: (onCopied: () => void) => void;
}) {
  const colors = useColors();
  const { copied, onCopied } = useCopiedMark();

  return (
    <Press
      onPress={() => onCopy(onCopied)}
      accessibilityRole="button"
      accessibilityLabel={copyLabel(what, copied)}
      style={styles.copy}
    >
      <SymbolView
        name={glyphSymbol(copied ? GLYPH.CHECK : KEEP_SYMBOL[KEEP_ACT.COPY])}
        size={MARK_SIZE.GLYPH}
        tintColor={copied ? colors.COMPLETE : colors.TEXT_MUTED}
      />
    </Press>
  );
}
