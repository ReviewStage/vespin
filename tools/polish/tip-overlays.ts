import { createRequire } from "node:module";
import path from "node:path";
import { MARK_PROVIDER, ProviderMark } from "../../packages/ui/src/marks/provider-mark.tsx";
import type { Box } from "./driver.ts";
import { WEB_ROOT } from "./see-fixture.ts";

const KEYCAP_SIZE = 32;
const OVERLAY_INSET = 18;

export const KEYCAP_LIT_MS = 550;

const TRAY = [
  "position:fixed",
  "z-index:2147483647",
  "pointer-events:none",
  "display:flex",
  "align-items:center",
  "transform:translateX(-50%)",
  "background:var(--ui-color-float-solid)",
  "color:var(--ui-color-text)",
  "font-family:var(--ui-font-sans)",
  "box-shadow:inset 0 0 0 1px var(--ui-color-border-strong),0 6px 20px var(--ui-color-shadow-deep)",
].join(";");

const KEYCAP = [
  `--ui-kbd-md-height:${KEYCAP_SIZE}px`,
  "--ui-kbd-md-radius:var(--ui-radius-8)",
  "--ui-kbd-md-text:17px",
  "transition:background 120ms,color 120ms,transform 120ms",
].join(";");

function overlayScript(place: string, html: string): string {
  return `(() => {
    const tray = document.createElement("div");
    tray.style.cssText = ${JSON.stringify(`${TRAY};${place}`)};
    tray.innerHTML = ${JSON.stringify(html)};
    document.body.append(tray);
  })()`;
}

function centerOf(frame: Box): string {
  return `left:${Math.round(frame.x + frame.width / 2)}px`;
}

export function keycapsScript(keys: readonly string[], frame: Box): string {
  const bottom = Math.round(frame.y + frame.height - OVERLAY_INSET);

  return overlayScript(
    `${centerOf(frame)};top:${bottom}px;translate:0 -100%;gap:6px;padding:5px;border-radius:var(--ui-radius-14)`,
    keys
      .map(
        (key) =>
          `<kbd class="ui-kbd" data-size="md" data-tip-key="${key}" style="${KEYCAP};color:var(--ui-color-text)">${key.toUpperCase()}</kbd>`,
      )
      .join(""),
  );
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

function slackMark(): string {
  const require = createRequire(path.join(WEB_ROOT, "package.json"));
  // SAFETY: the web client's own package resolves this name, and its types are the installed package's.
  const { createElement } = require("react") as typeof import("react");
  // SAFETY: the web client's own package resolves this name, and its types are the installed package's.
  const { renderToStaticMarkup } = require("react-dom/server") as typeof import("react-dom/server");

  return renderToStaticMarkup(createElement(ProviderMark, { provider: MARK_PROVIDER.SLACK }));
}

export function slackChannelScript(channel: string, frame: Box): string {
  return overlayScript(
    `${centerOf(frame)};top:${Math.round(frame.y + OVERLAY_INSET)}px;gap:10px;padding:9px 18px 9px 14px;border-radius:var(--ui-radius-full);font-size:18px;line-height:24px`,
    `<span style="display:flex;width:26px;height:26px">${slackMark()}</span><strong style="font-weight:600">Slack</strong><span style="color:var(--ui-color-text-muted)">${channel}</span>`,
  );
}
