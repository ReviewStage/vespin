import {
  PRODUCT_SURFACE_EVENT,
  type ProductPictureFrom,
  type ProductPictureKind,
  productOpenMilliseconds,
  productPictureBytes,
} from "@repo/features/analytics";
import Constants from "expo-constants";
import { useCallback } from "react";
import { AppState } from "react-native";
import { useHostCount } from "./host/host-provider.js";

const BUILD_NUMBER = Constants.expoConfig?.ios?.buildNumber;

interface PictureShownMore {
  readonly bytes?: number | undefined;
  readonly sourcedAt?: number | undefined;
  readonly loadedAt?: number | undefined;
}

export type PictureShown = (
  from: ProductPictureFrom,
  askedAt: number,
  more?: PictureShownMore,
) => void;

export function usePictureShownCount(kind: ProductPictureKind): PictureShown {
  const count = useHostCount();

  return useCallback(
    (from, askedAt, more) => {
      if (AppState.currentState !== "active") return;
      const now = performance.now();
      const bytes = more?.bytes;
      const sourcedAt = more?.sourcedAt;
      const loadedAt = more?.loadedAt;

      count(PRODUCT_SURFACE_EVENT.PICTURE_SHOWN, {
        read_ms: productOpenMilliseconds((loadedAt ?? now) - askedAt),
        picture_from: from,
        picture_kind: kind,
        ...(bytes === undefined ? undefined : { picture_bytes: productPictureBytes(bytes) }),
        ...(sourcedAt === undefined
          ? undefined
          : { source_ms: productOpenMilliseconds(Math.max(0, sourcedAt - askedAt)) }),
        ...(loadedAt === undefined
          ? undefined
          : { display_ms: productOpenMilliseconds(now - askedAt) }),
        ...(BUILD_NUMBER === undefined ? undefined : { app_build: BUILD_NUMBER }),
      });
    },
    [count, kind],
  );
}
