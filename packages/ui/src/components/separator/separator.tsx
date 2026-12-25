export const SEPARATOR_ORIENTATION = {
  HORIZONTAL: "horizontal",
  VERTICAL: "vertical",
} as const;

export type SeparatorOrientation =
  (typeof SEPARATOR_ORIENTATION)[keyof typeof SEPARATOR_ORIENTATION];

export const SEPARATOR_LINE = {
  [SEPARATOR_ORIENTATION.HORIZONTAL]:
    "h-0 border-0 border-t-(length:--ui-separator-weight) border-border",
  [SEPARATOR_ORIENTATION.VERTICAL]:
    "h-separator-upright w-0 self-center border-0 border-s-(length:--ui-separator-weight) border-border",
} as const satisfies Record<SeparatorOrientation, string>;

const SEPARATOR_ROOM = {
  [SEPARATOR_ORIENTATION.HORIZONTAL]: "m-0",
  [SEPARATOR_ORIENTATION.VERTICAL]: "mx-ui-2 my-0",
} as const satisfies Record<SeparatorOrientation, string>;

export function Separator({
  orientation = SEPARATOR_ORIENTATION.HORIZONTAL,
  decorative = true,
}: {
  orientation?: SeparatorOrientation | undefined;
  decorative?: boolean | undefined;
}): React.JSX.Element {
  return (
    <hr
      role={decorative ? "none" : "separator"}
      aria-orientation={decorative ? undefined : orientation}
      className={`ui-separator flex-none ${SEPARATOR_ROOM[orientation]} ${SEPARATOR_LINE[orientation]}`}
    />
  );
}
