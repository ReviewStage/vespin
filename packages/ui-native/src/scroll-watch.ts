import type { ProductScrollList } from "@repo/features/analytics";
import { type NativeModule, requireOptionalNativeModule } from "expo";
import { findNodeHandle, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { type EndedScroll, type ScrollHitchesEvents, scrollWatch } from "./scroll-watch-model.js";

declare class ScrollHitchesModule extends NativeModule<ScrollHitchesEvents> {
  watch(tag: number, list: ProductScrollList): Promise<void>;
}

const watched = scrollWatch(() =>
  requireOptionalNativeModule<ScrollHitchesModule>("ScrollHitches"),
);

export function scrollBegan(
  list: ProductScrollList,
  { currentTarget }: NativeSyntheticEvent<NativeScrollEvent>,
): void {
  watched.began(list, () => findNodeHandle(currentTarget));
}

export function hearScrolls(heard: (scroll: EndedScroll) => void): () => void {
  return watched.hear(heard);
}
