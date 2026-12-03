// picture-shown.ts -- counts how long a picture took from its page asking for it to its file in hand, once a read, on a rung, as `picture:shown`, with how much of that went to its source, where it came from, whose it is, and its size on a rung.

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

/** The build number this build was released as (`CFBundleVersion`), which a picture's wait is read beside; none where the build names none. */
const BUILD_NUMBER = Constants.expoConfig?.ios?.buildNumber;

/** What else is known of one picture in hand: its size in bytes, when its source was in hand by `performance.now()`, where the loader read it from the source's address, and when the loader read it, where it is counted as it stood on screen. */
interface PictureShownMore {
  readonly bytes?: number | undefined;
  readonly sourcedAt?: number | undefined;
  readonly loadedAt?: number | undefined;
}

/** Counts one picture in hand: where it came from, when its page asked for it by `performance.now()`, and what else is known of it. */
export type PictureShown = (
  from: ProductPictureFrom,
  askedAt: number,
  more?: PictureShownMore,
) => void;

/**
 * Counts each picture of `kind` as it lands, the time from its page asking
 * for it to its file in hand on a rung of `productOpenMilliseconds`, as
 * `picture:shown` with whether it was the phone's own copy or read through
 * the service, and its size on a rung where it is known: never which
 * picture, page, or agent, and never a time itself. Where the source landed
 * apart from the picture, the part of the wait that went to it travels on its
 * own rung (`source_ms`), so the wait splits into the source and the draw;
 * and where it is counted as it stood on screen, its wait runs to the
 * loader's read (`read_ms`) and on to the screen (`display_ms`).
 * Note that the wait holds
 * the time a picture stood behind the others asked with it, since they share
 * the JS thread, which is the wait a reader sits through; and that one that
 * lands while the app is away from the front counts nothing, since its time
 * would hold a wait nobody sat through.
 */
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
