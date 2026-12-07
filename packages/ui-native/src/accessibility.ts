import { useEffect, useRef, useSyncExternalStore } from "react";
import { AccessibilityInfo, useWindowDimensions } from "react-native";
import { ACCESSIBILITY_SCALE } from "./tokens/type.js";

const SETTING = {
  REDUCE_MOTION: "reduceMotionChanged",
  REDUCE_TRANSPARENCY: "reduceTransparencyChanged",
  INCREASE_CONTRAST: "darkerSystemColorsChanged",
  VOICE_OVER: "screenReaderChanged",
  BOLD_TEXT: "boldTextChanged",
} as const;

type Setting = (typeof SETTING)[keyof typeof SETTING];

const FIRST_READ = {
  [SETTING.REDUCE_MOTION]: () => AccessibilityInfo.isReduceMotionEnabled(),
  [SETTING.REDUCE_TRANSPARENCY]: () => AccessibilityInfo.isReduceTransparencyEnabled(),
  [SETTING.INCREASE_CONTRAST]: () => AccessibilityInfo.isDarkerSystemColorsEnabled(),
  [SETTING.VOICE_OVER]: () => AccessibilityInfo.isScreenReaderEnabled(),
  [SETTING.BOLD_TEXT]: () => AccessibilityInfo.isBoldTextEnabled(),
} as const satisfies Record<Setting, () => Promise<boolean>>;

function settingStore(setting: Setting) {
  let on = false;
  let started = false;
  const listeners = new Set<() => void>();

  const set = (next: boolean) => {
    if (next === on) return;
    on = next;

    for (const listener of listeners) listener();
  };

  const start = () => {
    started = true;
    AccessibilityInfo.addEventListener(setting, set);
    FIRST_READ[setting]().then(set, () => set(false));
  };

  return {
    subscribe(listener: () => void) {
      if (!started) start();
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    read: () => on,
  };
}

const STORES = {
  [SETTING.REDUCE_MOTION]: settingStore(SETTING.REDUCE_MOTION),
  [SETTING.REDUCE_TRANSPARENCY]: settingStore(SETTING.REDUCE_TRANSPARENCY),
  [SETTING.INCREASE_CONTRAST]: settingStore(SETTING.INCREASE_CONTRAST),
  [SETTING.VOICE_OVER]: settingStore(SETTING.VOICE_OVER),
  [SETTING.BOLD_TEXT]: settingStore(SETTING.BOLD_TEXT),
} as const satisfies Record<Setting, ReturnType<typeof settingStore>>;

function useSetting(setting: Setting): boolean {
  const store = STORES[setting];

  return useSyncExternalStore(store.subscribe, store.read);
}

export function useReduceMotion(): boolean {
  return useSetting(SETTING.REDUCE_MOTION);
}

export function useReduceTransparency(): boolean {
  return useSetting(SETTING.REDUCE_TRANSPARENCY);
}

export function useIncreaseContrast(): boolean {
  return useSetting(SETTING.INCREASE_CONTRAST);
}

export function useBoldText(): boolean {
  return useSetting(SETTING.BOLD_TEXT);
}

export function useVoiceOver(): boolean {
  return useSetting(SETTING.VOICE_OVER);
}

export function useAccessibilitySize(): boolean {
  return useWindowDimensions().fontScale > ACCESSIBILITY_SCALE;
}

export function useTextScale(): number {
  return useWindowDimensions().fontScale;
}

const SCALED_RANGE = { MIN: 1, MAX: 2 } as const;

export function useSizeScale(): number {
  const { fontScale } = useWindowDimensions();

  return Math.min(SCALED_RANGE.MAX, Math.max(SCALED_RANGE.MIN, fontScale));
}

export function useScaledSize(points: number): number {
  return points * useSizeScale();
}

function announce(words: string): void {
  if (words.trim() === "") return;
  AccessibilityInfo.announceForAccessibilityWithOptions(words, { queue: true });
}

export function useAnnounced(words: string | undefined, atFirst = false): void {
  const said = useRef<string | undefined>(atFirst ? undefined : words);
  useEffect(() => {
    if (words === said.current) return;
    said.current = words;

    if (words !== undefined) announce(words);
  }, [words]);
}
