export const FIRST_LAUNCH_LOOK = {
  BEAM: "beam",
  BLOOM: "bloom",
  RISE: "rise",
} as const;

export type FirstLaunchLook = (typeof FIRST_LAUNCH_LOOK)[keyof typeof FIRST_LAUNCH_LOOK];

export const FIRST_LAUNCH_LOOKS: readonly FirstLaunchLook[] = Object.values(FIRST_LAUNCH_LOOK);

export function isFirstLaunchLook(value: unknown): value is FirstLaunchLook {
  return FIRST_LAUNCH_LOOKS.some((look) => look === value);
}
