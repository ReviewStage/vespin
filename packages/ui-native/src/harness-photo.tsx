import type { ModelProvider } from "@repo/features/models-wire";
import { Image as Photo } from "react-native";
import { HARNESS_MARK_ASSET, harnessMarkInk } from "./mark-look.js";

export function HarnessPhoto({
  harness,
  size,
  ink,
}: {
  readonly harness: ModelProvider;
  readonly size: number;
  readonly ink: string;
}) {
  return (
    <Photo
      source={{ uri: HARNESS_MARK_ASSET[harness] }}
      style={{ width: size, height: size, tintColor: harnessMarkInk(harness, ink) }}
      resizeMode="contain"
      accessibilityElementsHidden
    />
  );
}
