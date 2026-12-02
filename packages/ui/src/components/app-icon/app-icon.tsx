import { ComputerUseIcon, DisplayIcon } from "../../icons/lucide-glyphs.js";

export const APP_ICON_SIZE = {
  LINE: "line",
  LEAD: "lead",
  CARD: "card",
} as const;

export type AppIconSize = (typeof APP_ICON_SIZE)[keyof typeof APP_ICON_SIZE];

export const APP_ICON_STAND_IN = {
  APP: "app",
  COMPUTER_USE: "computer-use",
} as const;

export type AppIconStandIn = (typeof APP_ICON_STAND_IN)[keyof typeof APP_ICON_STAND_IN];

const STAND_IN = {
  [APP_ICON_STAND_IN.APP]: DisplayIcon,
  [APP_ICON_STAND_IN.COMPUTER_USE]: ComputerUseIcon,
} as const satisfies Record<AppIconStandIn, () => React.JSX.Element>;

const SEAT = {
  [APP_ICON_SIZE.LINE]: "size-icon-16",
  [APP_ICON_SIZE.LEAD]: "size-icon-20",
  [APP_ICON_SIZE.CARD]: "size-icon-40",
} as const satisfies Record<AppIconSize, string>;

export function AppIcon({
  src,
  size = APP_ICON_SIZE.LINE,
  standIn = APP_ICON_STAND_IN.APP,
}: {
  src?: string | undefined;
  size?: AppIconSize | undefined;
  standIn?: AppIconStandIn | undefined;
}): React.JSX.Element {
  const seat = SEAT[size];

  if (src === undefined) {
    const StandIn = STAND_IN[standIn];

    return (
      <span
        className={`ui-app-icon inline-flex flex-none ${seat} [&>svg]:size-full`}
        aria-hidden="true"
      >
        <StandIn />
      </span>
    );
  }

  return (
    <img
      className={`ui-app-icon block flex-none ${seat} object-contain`}
      src={src}
      alt=""
      aria-hidden="true"
    />
  );
}
