import {
  DIAGRAM_ROLE,
  type DiagramRole,
  type DiagramThemeVariables,
  diagramThemeVariablesOf,
} from "@repo/features/mermaid-diagram";
import { DIAGRAM_APPEARANCE, type DiagramAppearance } from "@repo/ui/diagram-contract";
import { Record as EffectRecord } from "effect";

const DIAGRAM_TOKENS = {
  [DIAGRAM_ROLE.GROUND]: "--ui-color-ground",
  [DIAGRAM_ROLE.WORDS]: "--ui-color-text",
  [DIAGRAM_ROLE.LINES]: "--ui-color-text-muted",
  [DIAGRAM_ROLE.BOX]: "--ui-color-chip",
  [DIAGRAM_ROLE.RAISED]: "--ui-color-chip-hover",
  [DIAGRAM_ROLE.EDGE]: "--ui-color-chip-edge-strong",
  [DIAGRAM_ROLE.GROUP]: "--ui-color-well",
  [DIAGRAM_ROLE.GROUP_EDGE]: "--ui-color-chip-edge",
} as const satisfies Record<DiagramRole, `--ui-color-${string}`>;

const PROFILE_ATTRIBUTE = "data-ui-profile";
const THEME_ATTRIBUTE = "data-ui-theme";

const SRGB = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/u;

type Channels = readonly [red: number, green: number, blue: number, alpha: number];

function channelsOf(color: string): Channels | undefined {
  const parsed = SRGB.exec(color);

  if (parsed !== null) {
    const [, red, green, blue, alpha] = parsed;

    return [Number(red), Number(green), Number(blue), alpha === undefined ? 1 : Number(alpha)];
  }

  const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true });

  if (context === null) return undefined;
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  const [red = 0, green = 0, blue = 0, alpha = 0] = context.getImageData(0, 0, 1, 1).data;

  return [red, green, blue, alpha / 255];
}

function opaqueOver(color: Channels, ground: Channels): string {
  const alpha = color[3];

  const mixed = [0, 1, 2].map((at) =>
    Math.round((color[at] ?? 0) * alpha + (ground[at] ?? 0) * (1 - alpha)),
  );

  return `#${mixed.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

function paletteIn(appearance: DiagramAppearance): Map<DiagramRole, string> {
  const root = document.documentElement;
  const probe = root.ownerDocument.createElement("span");
  const profile = root.getAttribute(PROFILE_ATTRIBUTE);

  if (profile !== null) probe.setAttribute(PROFILE_ATTRIBUTE, profile);
  probe.setAttribute(THEME_ATTRIBUTE, appearance);
  probe.hidden = true;
  root.appendChild(probe);
  const read = new Map<DiagramRole, Channels>();

  for (const role of EffectRecord.keys(DIAGRAM_TOKENS)) {
    const token = DIAGRAM_TOKENS[role];

    if (getComputedStyle(probe).getPropertyValue(token).trim() === "") continue;
    probe.style.color = `var(${token})`;
    const channels = channelsOf(getComputedStyle(probe).color);

    if (channels !== undefined) read.set(role, channels);
  }

  probe.remove();
  const ground = read.get(DIAGRAM_ROLE.GROUND);
  const palette = new Map<DiagramRole, string>();

  if (ground === undefined) return palette;

  for (const [role, channels] of read) palette.set(role, opaqueOver(channels, ground));

  return palette;
}

export function diagramThemeVariables(appearance: DiagramAppearance): DiagramThemeVariables {
  const palette = paletteIn(appearance);

  return diagramThemeVariablesOf(
    (role) => palette.get(role),
    appearance === DIAGRAM_APPEARANCE.DARK,
  );
}
