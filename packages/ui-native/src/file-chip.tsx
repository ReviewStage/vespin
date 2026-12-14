import { MEDIA_READ_WORDS } from "@repo/features/media-read-words";
import { SymbolView } from "expo-symbols";
import { ActivityIndicator, Image, StyleSheet, View } from "react-native";
import { useAccessibilitySize } from "./accessibility.js";
import { fileTypeAsset } from "./file-type-look.js";
import { GLYPH, glyphSymbol } from "./glyph.js";
import { HeldMenu, useKeptActs, useQuickLook } from "./held-menu.js";
import { KEPT_KIND, type Kept } from "./keep-model.js";
import { NativeText as Text } from "./native-text.js";
import { HOLD_UNDER_MENU, Press } from "./press.js";
import { useColors } from "./tokens/colors.js";
import { MARK_SIZE, PRESS_SIZE, RADIUS_OFF_GRID, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";

const PDF_TYPE = "application/pdf";

const FILE_WORDS = {
  FILE: "File",
  PDF: "PDF",
  OPENS: "Opens the file",
} as const;

const MAX_EXTENSION = 5;

const styles = StyleSheet.create({
  chip: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    maxWidth: "100%",
    minHeight: PRESS_SIZE,
    gap: SPACE_OFF_GRID.S2_5,
    paddingHorizontal: SPACE.S3,
    paddingVertical: SPACE.S2,
    borderRadius: RADIUS_OFF_GRID.TILE,
    borderWidth: StyleSheet.hairlineWidth,
  },
  atEnd: { alignSelf: "flex-end" },
  words: { flexShrink: 1 },
  facts: { flexDirection: "row", flexWrap: "wrap", columnGap: SPACE.S2 },
});

function kindOf(name: string, mediaType: string): string {
  if (mediaType === PDF_TYPE) return FILE_WORDS.PDF;
  const dot = name.lastIndexOf(".");
  const extension = dot <= 0 ? "" : name.slice(dot + 1);

  return extension === "" || extension.length > MAX_EXTENSION
    ? FILE_WORDS.FILE
    : extension.toUpperCase();
}

type FileChipProps = {
  readonly name: string;
  readonly mediaType: string;
  readonly source: string | null | undefined;
  readonly size: string | undefined;
  readonly onRetry?: (() => void) | undefined;
  readonly atEnd?: boolean | undefined;
  readonly held?: boolean | undefined;
};

const READS_AGAIN = "Reads the file again";

export function FileChip({
  name,
  mediaType,
  source,
  size,
  onRetry,
  atEnd = false,
  held = true,
}: FileChipProps) {
  const colors = useColors();
  const large = useAccessibilitySize();
  const kind = kindOf(name, mediaType);

  const unread = held && source === null;
  const waiting = held && source === undefined;
  const opened = held ? (source ?? undefined) : undefined;
  const said = unread ? MEDIA_READ_WORDS.FILE_FAILED : kind;

  const heard = unread
    ? `${name} ${MEDIA_READ_WORDS.COULD_NOT_READ}`
    : [name, kind, size].filter((part) => part !== undefined).join(", ");

  const fact = { fontSize: ROLE_SIZE.TIME, color: colors.TEXT_MUTED };

  const kept: Kept | undefined =
    opened === undefined ? undefined : { kind: KEPT_KIND.FILE, source: opened, name, mediaType };

  const acts = useKeptActs(kept);
  const open = useQuickLook(kept);
  const press = !held ? undefined : unread ? onRetry : open;

  return (
    <HeldMenu acts={acts}>
      <Press
        {...HOLD_UNDER_MENU}
        onPress={press}
        disabled={waiting || press === undefined}
        accessibilityRole="button"
        accessibilityLabel={heard}
        accessibilityHint={
          press === undefined ? undefined : unread ? READS_AGAIN : FILE_WORDS.OPENS
        }
        accessibilityState={{ busy: waiting }}
        style={[
          styles.chip,
          atEnd ? styles.atEnd : null,
          { backgroundColor: colors.CARD, borderColor: colors.CHIP_EDGE },
        ]}
      >
        {waiting ? (
          <ActivityIndicator color={colors.TEXT_MUTED} style={{ width: MARK_SIZE.LEAD }} />
        ) : unread ? (
          <SymbolView
            name={glyphSymbol(GLYPH.FAILED)}
            size={MARK_SIZE.LEAD}
            tintColor={colors.TEXT_MUTED}
          />
        ) : (
          <Image
            source={{ uri: fileTypeAsset(name) }}
            style={{ width: MARK_SIZE.LEAD, height: MARK_SIZE.LEAD }}
            resizeMode="contain"
            accessibilityElementsHidden
          />
        )}
        <View style={styles.words}>
          <Text
            numberOfLines={large ? undefined : 1}
            ellipsizeMode="middle"
            style={{ fontSize: ROLE_SIZE.ROW_TITLE, fontWeight: "500", color: colors.TEXT }}
          >
            {name}
          </Text>
          <View style={styles.facts}>
            <Text style={fact}>{said}</Text>
            {size === undefined || unread ? null : <Text style={fact}>{size}</Text>}
          </View>
        </View>
      </Press>
    </HeldMenu>
  );
}
