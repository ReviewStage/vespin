import { identityHue } from "@repo/features/workspace-tile";
import { IDENTITY_HUE } from "./tokens/identity-hues.js";

export function tileHue(id: string, dark: boolean): string {
  const hues = dark ? IDENTITY_HUE.DARK : IDENTITY_HUE.LIGHT;

  return hues[identityHue(id) - 1] ?? hues[0];
}
