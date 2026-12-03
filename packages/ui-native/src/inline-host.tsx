import { Host, type HostProps } from "@expo/ui/swift-ui";

export function InlineHost(props: Omit<HostProps, "ignoreSafeArea">) {
  return <Host {...props} ignoreSafeArea="all" />;
}
