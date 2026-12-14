import { Host, Spacer } from "@expo/ui/swift-ui";
import type { ManagerFace } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import { StyleSheet } from "react-native";
import { agentTitleMark } from "./bar-title-model.js";
import { BAR_KIND, barSubtitle, type InkedWords } from "./interactions.js";

const styles = StyleSheet.create({
  probe: { position: "absolute", width: 0, height: 0 },
});

type BarFace = {
  readonly title: string;
  readonly face: ManagerFace | undefined;
  readonly harness?: ModelProvider | undefined;
  readonly working: boolean;
};

export function StackSubtitle({
  words,
  inked,
  leading = false,
  face,
}: {
  readonly words: string;
  readonly inked?: readonly InkedWords[] | undefined;
  readonly leading?: boolean | undefined;
  readonly face?: BarFace | undefined;
}) {
  const titleMark = face === undefined ? undefined : agentTitleMark(face);

  const mark =
    face === undefined || titleMark === undefined ? undefined : { ...titleMark, title: face.title };

  return (
    <Host
      style={styles.probe}
      modifiers={[barSubtitle(BAR_KIND.STACK, words, leading, mark, inked)]}
    >
      <Spacer />
    </Host>
  );
}
