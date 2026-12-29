import type { Box } from "./driver.ts";

const ROW_ID = "tip-keycaps";
const KEYCAP_SIZE = 40;
const KEYCAP_GAP = 8;
const KEYCAP_INSET = 12;

export const KEYCAP_LIT_MS = 550;

export function keycapsScript(keys: readonly string[], frame: Box): string {
  const width = keys.length * KEYCAP_SIZE + (keys.length - 1) * KEYCAP_GAP;

  const row = [
    "position:fixed",
    "z-index:2147483647",
    "pointer-events:none",
    "display:flex",
    `gap:${KEYCAP_GAP}px`,
    `left:${Math.round(frame.x + frame.width - width - KEYCAP_INSET)}px`,
    `top:${Math.round(frame.y + frame.height - KEYCAP_SIZE - KEYCAP_INSET)}px`,
  ].join(";");

  const keycap = [
    `--ui-kbd-md-height:${KEYCAP_SIZE}px`,
    "--ui-kbd-md-radius:var(--ui-radius-10)",
    "--ui-kbd-md-text:18px",
    "box-shadow:inset 0 0 0 1px var(--ui-color-border-strong),0 6px 20px var(--ui-color-shadow-deep)",
    "transition:background 120ms,color 120ms,transform 120ms",
  ].join(";");

  return `(() => {
    const row = document.createElement("div");
    row.id = ${JSON.stringify(ROW_ID)};
    row.style.cssText = ${JSON.stringify(row)};
    for (const key of ${JSON.stringify(keys)}) {
      const cap = document.createElement("kbd");
      cap.className = "ui-kbd";
      cap.dataset.size = "md";
      cap.dataset.key = key;
      cap.textContent = key.toUpperCase();
      cap.style.cssText = ${JSON.stringify(keycap)};
      cap.style.background = "var(--ui-color-float-solid)";
      cap.style.color = "var(--ui-color-text)";
      row.append(cap);
    }
    document.body.append(row);
  })()`;
}

export function keycapScript(key: string, lit: boolean): string {
  return `(() => {
    const cap = document.querySelector(${JSON.stringify(`#${ROW_ID} [data-key="${key}"]`)});
    if (cap === null) throw new Error("No keycap");
    cap.style.background = ${JSON.stringify(lit ? "var(--ui-color-accent)" : "var(--ui-color-float-solid)")};
    cap.style.color = ${JSON.stringify(lit ? "var(--ui-color-on-accent)" : "var(--ui-color-text)")};
    cap.style.transform = ${JSON.stringify(lit ? "translateY(2px) scale(0.94)" : "none")};
  })()`;
}
