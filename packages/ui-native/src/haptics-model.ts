export const BUZZ = {
  SELECTION: "selection",
  LIGHT: "light",
  MEDIUM: "medium",
  SUCCESS: "success",
  WARNING: "warning",
  ERROR: "error",
} as const;

export type Buzz = (typeof BUZZ)[keyof typeof BUZZ];

export const HAPTIC_KIND = {
  SELECTION: "selection",
  IMPACT: "impact",
  NOTIFICATION: "notification",
} as const;

export const IMPACT_STYLE = {
  LIGHT: "light",
  MEDIUM: "medium",
} as const;

export type ImpactStyle = (typeof IMPACT_STYLE)[keyof typeof IMPACT_STYLE];

export const NOTIFICATION_STYLE = {
  SUCCESS: "success",
  WARNING: "warning",
  ERROR: "error",
} as const;

export type NotificationStyle = (typeof NOTIFICATION_STYLE)[keyof typeof NOTIFICATION_STYLE];

export type HapticStep =
  | { readonly kind: typeof HAPTIC_KIND.SELECTION }
  | { readonly kind: typeof HAPTIC_KIND.IMPACT; readonly style: ImpactStyle }
  | { readonly kind: typeof HAPTIC_KIND.NOTIFICATION; readonly style: NotificationStyle };

export const HAPTIC_STEPS = {
  [BUZZ.SELECTION]: { kind: HAPTIC_KIND.SELECTION },
  [BUZZ.LIGHT]: { kind: HAPTIC_KIND.IMPACT, style: IMPACT_STYLE.LIGHT },
  [BUZZ.MEDIUM]: { kind: HAPTIC_KIND.IMPACT, style: IMPACT_STYLE.MEDIUM },
  [BUZZ.SUCCESS]: { kind: HAPTIC_KIND.NOTIFICATION, style: NOTIFICATION_STYLE.SUCCESS },
  [BUZZ.WARNING]: { kind: HAPTIC_KIND.NOTIFICATION, style: NOTIFICATION_STYLE.WARNING },
  [BUZZ.ERROR]: { kind: HAPTIC_KIND.NOTIFICATION, style: NOTIFICATION_STYLE.ERROR },
} as const satisfies Record<Buzz, HapticStep>;

export interface HapticDriver {
  readonly selection: () => Promise<void>;
  readonly impact: (style: ImpactStyle) => Promise<void>;
  readonly notification: (style: NotificationStyle) => Promise<void>;
}

export function dispatchBuzz(kind: Buzz, driver: HapticDriver | undefined): void {
  if (driver === undefined) return;
  const step = HAPTIC_STEPS[kind];

  try {
    const played =
      step.kind === HAPTIC_KIND.SELECTION
        ? driver.selection()
        : step.kind === HAPTIC_KIND.IMPACT
          ? driver.impact(step.style)
          : driver.notification(step.style);

    void Promise.resolve(played).catch(() => undefined);
  } catch {
    return;
  }
}
