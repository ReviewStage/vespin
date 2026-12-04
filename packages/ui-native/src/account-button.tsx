import { Host, Button as SwiftUIButton } from "@expo/ui/swift-ui";
import { accessibilityLabel, buttonStyle } from "@expo/ui/swift-ui/modifiers";
import { Avatar } from "./marks.js";
import { MARK_SIZE } from "./tokens/space.js";

export type BarAccount = {
  readonly name: string;
  readonly picture?: string | undefined;
  readonly label: string;
  readonly onPress: () => void;
};

export function AccountBarItem({ name, picture, label, onPress }: BarAccount) {
  return (
    <SwiftUIButton onPress={onPress} modifiers={[buttonStyle("plain"), accessibilityLabel(label)]}>
      <Avatar name={name} picture={picture} size={MARK_SIZE.BAR_FACE} />
    </SwiftUIButton>
  );
}

export function AccountButton(account: BarAccount) {
  return (
    <Host matchContents>
      <AccountBarItem {...account} />
    </Host>
  );
}
