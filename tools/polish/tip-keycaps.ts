import type { Box } from "./driver.ts";

const KEYCAP_SIZE = 32;
const TRAY_INSET = 18;

export const KEYCAP_LIT_MS = 550;

const TRAY = [
  "position:fixed",
  "z-index:2147483647",
  "pointer-events:none",
  "display:flex",
  "gap:6px",
  "padding:5px",
  "border-radius:var(--ui-radius-14)",
  "transform:translate(-50%,-100%)",
  "background:var(--ui-color-float-solid)",
  "box-shadow:inset 0 0 0 1px var(--ui-color-border-strong),0 6px 20px var(--ui-color-shadow-deep)",
].join(";");

const KEYCAP = [
  `--ui-kbd-md-height:${KEYCAP_SIZE}px`,
  "--ui-kbd-md-radius:var(--ui-radius-8)",
  "--ui-kbd-md-text:17px",
  "color:var(--ui-color-text)",
  "transition:background 120ms,color 120ms,transform 120ms",
].join(";");

export function keycapsScript(keys: readonly string[], frame: Box): string {
  const place = [
    `left:${Math.round(frame.x + frame.width / 2)}px`,
    `top:${Math.round(frame.y + frame.height - TRAY_INSET)}px`,
  ].join(";");

  const caps = keys
    .map(
      (key) =>
        `<kbd class="ui-kbd" data-size="md" data-tip-key="${key}" style="${KEYCAP}">${key.toUpperCase()}</kbd>`,
    )
    .join("");

  return `(() => {
    const tray = document.createElement("div");
    tray.style.cssText = ${JSON.stringify(`${TRAY};${place}`)};
    tray.innerHTML = ${JSON.stringify(caps)};
    document.body.append(tray);
  })()`;
}

export function keycapScript(key: string, lit: boolean): string {
  return `(() => {
    const cap = document.querySelector(${JSON.stringify(`[data-tip-key="${key}"]`)});
    if (cap === null) throw new Error("No keycap");
    cap.style.background = ${JSON.stringify(lit ? "var(--ui-color-accent)" : "")};
    cap.style.color = ${JSON.stringify(lit ? "var(--ui-color-on-accent)" : "var(--ui-color-text)")};
    cap.style.transform = ${JSON.stringify(lit ? "scale(0.94)" : "")};
  })()`;
}
