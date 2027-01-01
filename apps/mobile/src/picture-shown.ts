import {
  PRODUCT_SURFACE_EVENT,
  type ProductPictureCache,
  type ProductPictureFrom,
  type ProductPictureKind,
  productOpenMilliseconds,
  productPictureBytes,
} from "@repo/features/analytics";
import { useCallback } from "react";
import { AppState } from "react-native";
import { useHostCount } from "./host/host-provider.js";
import { APP_BUILD } from "./installed-build.js";

interface PictureShownMore {
  readonly cache?: ProductPictureCache | undefined;
  readonly bytes?: number | Promise<number | undefined> | undefined;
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
      const cache = more?.cache;
      const sourcedAt = more?.sourcedAt;
      const loadedAt = more?.loadedAt;

      void Promise.resolve(more?.bytes).then((bytes) =>
        count(PRODUCT_SURFACE_EVENT.PICTURE_SHOWN, {
          read_ms: productOpenMilliseconds((loadedAt ?? now) - askedAt),
          picture_from: from,
          picture_kind: kind,
          ...(cache === undefined ? undefined : { picture_cache: cache }),
          ...(bytes === undefined ? undefined : { picture_bytes: productPictureBytes(bytes) }),
          ...(sourcedAt === undefined
            ? undefined
            : { source_ms: productOpenMilliseconds(Math.max(0, sourcedAt - askedAt)) }),
          ...(loadedAt === undefined
            ? undefined
            : { display_ms: productOpenMilliseconds(now - askedAt) }),
          ...APP_BUILD,
        }),
      );
    },
    [count, kind],
  );
}
