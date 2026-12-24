export const SEPARATOR_ORIENTATION = {
  HORIZONTAL: "horizontal",
  VERTICAL: "vertical",
} as const;

export type SeparatorOrientation =
  (typeof SEPARATOR_ORIENTATION)[keyof typeof SEPARATOR_ORIENTATION];

export const SEPARATOR_LINE = {
  [SEPARATOR_ORIENTATION.HORIZONTAL]: "h-0 border-0 border-t border-border-strong",
  [SEPARATOR_ORIENTATION.VERTICAL]:
    "h-ui-16 w-0 self-center border-0 border-l border-border-strong",
} as const satisfies Record<SeparatorOrientation, string>;

const SEPARATOR_ROOM = {
  [SEPARATOR_ORIENTATION.HORIZONTAL]: "m-0",
  [SEPARATOR_ORIENTATION.VERTICAL]: "mx-ui-2 my-0",
} as const satisfies Record<SeparatorOrientation, string>;

export function Separator({
  orientation = SEPARATOR_ORIENTATION.HORIZONTAL,
}: {
  orientation?: SeparatorOrientation | undefined;
}): React.JSX.Element {
  return (
    <hr
      aria-orientation={orientation}
      className={`ui-separator flex-none ${SEPARATOR_ROOM[orientation]} ${SEPARATOR_LINE[orientation]}`}
    />
  );
}
