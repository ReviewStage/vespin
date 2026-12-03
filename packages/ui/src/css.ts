import type { CSSProperties } from "react";

declare module "react" {
  interface CSSProperties {
    [property: `--${string}`]: string | number | undefined;
  }
}

export function cssCustomProperties(properties: {
  readonly [property: `--${string}`]: string | number;
}): CSSProperties {
  return properties;
}
