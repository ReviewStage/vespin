export const BUZZ = {
  SELECTION: "selection",
  LIGHT: "light",
  MEDIUM: "medium",
  SUCCESS: "success",
  WARNING: "warning",
  ERROR: "error",
} as const;

export type Buzz = (typeof BUZZ)[keyof typeof BUZZ];

export type HapticDriver = Readonly<Record<Buzz, () => Promise<void>>>;

export function dispatchBuzz(kind: Buzz, driver: HapticDriver | undefined): void {
  if (driver === undefined) return;
  void driver[kind]().catch(() => undefined);
}
