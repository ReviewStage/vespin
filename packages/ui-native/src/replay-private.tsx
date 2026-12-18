import { PostHogMaskView } from "posthog-react-native";
import type { ReactNode } from "react";
import type { ViewProps } from "react-native";

export { replayPrivate } from "./interactions.js";

export type ReplayPrivateProps = Omit<ViewProps, "accessibilityLabel" | "accessible"> & {
  readonly children: ReactNode;
};

export function ReplayPrivate(props: ReplayPrivateProps) {
  return <PostHogMaskView {...props} />;
}
