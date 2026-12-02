/**
 * app-returns-module.ts -- the app's returns module (`modules/app-returns/`) as JavaScript reads it: when the app last came back from the background and how long it was away, as UIKit told it, which `AppState`'s events tell only once the JavaScript thread is free.
 *
 * The module is the app's own, autolinked from `modules/`, so it stands in
 * every build of the app, and is required here as Expo's local modules are.
 */

import { type NativeModule, requireNativeModule } from "expo";

/** The app's last return from the background, as UIKit told it. */
export interface AppReturn {
  /** How many times the app came back since it launched, so a return read twice is told from a newer one. */
  readonly returns: number;
  /** How long the app was away, in milliseconds on the wall clock. */
  readonly awayMs: number;
  /** How long ago it came back, in milliseconds. */
  readonly sinceMs: number;
}

declare class AppReturnsModule extends NativeModule {
  /** The app's last return from the background; null before its first. */
  lastReturn(): AppReturn | null;
}

/** The module. */
export const appReturnsModule = requireNativeModule<AppReturnsModule>("AppReturns");
