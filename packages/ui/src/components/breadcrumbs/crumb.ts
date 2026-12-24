import type { ReactNode } from "react";
import type { OneLineEnd } from "../one-line/clipped-line.js";

export const BREADCRUMB_SHOWN = {
  ALWAYS: "always",
  WIDE: "wide",
  WIDE_OR_NARROW: "wide-or-narrow",
  NARROW: "narrow",
  NARROWEST: "narrowest",
} as const;

export type BreadcrumbShown = (typeof BREADCRUMB_SHOWN)[keyof typeof BREADCRUMB_SHOWN];

export const BREADCRUMB_POPUP = {
  DIALOG: "dialog",
  MENU: "menu",
} as const;

export type BreadcrumbPopup = (typeof BREADCRUMB_POPUP)[keyof typeof BREADCRUMB_POPUP];

interface CrumbBase {
  readonly label: string;
  readonly labelReplayMasked?: boolean | undefined;
  readonly onPress?: ((crumb: HTMLElement) => void) | undefined;
  readonly shownAt?: BreadcrumbShown | undefined;
}

interface PathCrumb extends CrumbBase {
  readonly icon?: undefined;
  readonly glyph?: ReactNode;
  readonly card?: ReactNode;
  readonly name?: string | undefined;
  readonly hint?: string | undefined;
  readonly current?: boolean | undefined;
  readonly popup?: BreadcrumbPopup | undefined;
  readonly expanded?: boolean | undefined;
  readonly shown?: boolean | undefined;
  readonly end?: OneLineEnd | undefined;
  readonly kept?: boolean | undefined;
  readonly fixed?: boolean | undefined;
  readonly editing?: ReactNode;
}

interface WayBackCrumb extends CrumbBase {
  readonly icon: ReactNode;
  readonly onPress: (crumb: HTMLElement) => void;
  readonly glyph?: undefined;
  readonly card?: undefined;
  readonly name?: undefined;
  readonly hint?: undefined;
  readonly current?: undefined;
  readonly popup?: undefined;
  readonly expanded?: undefined;
  readonly shown?: undefined;
  readonly end?: undefined;
  readonly kept?: undefined;
  readonly fixed?: undefined;
  readonly menu?: undefined;
  readonly editing?: undefined;
}

export type Crumb = PathCrumb | WayBackCrumb;
