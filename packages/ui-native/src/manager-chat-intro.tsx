import type { ManagerFace } from "@repo/features/manager-face";
import {
  CHIEF_OF_STAFF_CHAT_INTRO,
  MANAGER_CHAT_INTRO,
  managerChatIntro,
} from "@repo/features/manager-greeting";
import { StyleSheet, View } from "react-native";
import { useScaledSize } from "./accessibility.js";
import { BUTTON_LOOK, BUTTON_SIZE } from "./button.js";
import { GLYPH } from "./glyph.js";
import { NativeManagerFace } from "./message-row.js";
import { NativeButton } from "./native-button.js";
import { NativeText as Text } from "./native-text.js";
import { ReplayPrivate } from "./replay-private.js";
import { useColors } from "./tokens/colors.js";
import { MARK_SIZE, SPACE } from "./tokens/space.js";
import { ROLE_SIZE, TEXT_SIZE } from "./tokens/type.js";

const EDIT_ID = "manager-chat-edit-instructions";

const styles = StyleSheet.create({
  intro: { alignItems: "flex-start" },
  face: { marginBottom: SPACE.S3 },
  words: { gap: SPACE.S1 },
  name: { fontSize: TEXT_SIZE.TITLE_3, fontWeight: "600" },
  edit: { marginTop: SPACE.S3 },
});

export function ManagerChatIntro({
  name,
  face,
  chief,
  onEdit,
}: {
  readonly name: string;
  readonly face: ManagerFace | undefined;
  readonly chief: boolean;
  readonly onEdit: (() => void) | undefined;
}) {
  const colors = useColors();
  const faceSize = useScaledSize(MARK_SIZE.THUMBNAIL);

  return (
    <View style={styles.intro}>
      {face === undefined ? null : (
        <View style={styles.face}>
          <NativeManagerFace face={face} size={faceSize} />
        </View>
      )}
      <ReplayPrivate style={styles.words}>
        <Text accessibilityRole="header" style={[styles.name, { color: colors.TEXT }]}>
          {name}
        </Text>
        <Text style={{ fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT_MUTED }}>
          {chief ? CHIEF_OF_STAFF_CHAT_INTRO : managerChatIntro(name)}
        </Text>
      </ReplayPrivate>
      {onEdit === undefined ? null : (
        <View style={styles.edit}>
          <NativeButton
            label={MANAGER_CHAT_INTRO.EDIT}
            symbol={GLYPH.RENAME}
            look={BUTTON_LOOK.OUTLINED}
            size={BUTTON_SIZE.SMALL}
            testId={EDIT_ID}
            onPress={onEdit}
          />
        </View>
      )}
    </View>
  );
}
