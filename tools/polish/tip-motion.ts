import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BRAND_PALETTE } from "../../packages/brand/src/generated/brand-palette.ts";
import { ProductMark } from "../../packages/ui/src/marks/product-mark.tsx";
import { MARK_PROVIDER, ProviderMark } from "../../packages/ui/src/marks/provider-mark.tsx";
import type { Theme } from "./driver.ts";

export const MOTION_FRAME = { WIDTH: 960, HEIGHT: 600 } as const;

const TILE = 200;
const BUBBLE = 144;
const SLACK_X = 215;
const VESPIN_X = MOTION_FRAME.WIDTH - SLACK_X;
const MIDDLE_Y = MOTION_FRAME.HEIGHT / 2;
const ARC_POINTS = 12;

interface Point {
  readonly x: number;
  readonly y: number;
}

interface Arc {
  readonly from: Point;
  readonly bend: Point;
  readonly to: Point;
}

const OUT: Arc = {
  from: { x: SLACK_X, y: MIDDLE_Y - 60 },
  bend: { x: MOTION_FRAME.WIDTH / 2, y: 20 },
  to: { x: VESPIN_X, y: MIDDLE_Y - 60 },
};

const BACK: Arc = {
  from: { x: VESPIN_X, y: MIDDLE_Y + 60 },
  bend: { x: MOTION_FRAME.WIDTH / 2, y: MOTION_FRAME.HEIGHT - 20 },
  to: { x: SLACK_X, y: MIDDLE_Y + 60 },
};

function arcPath({ from, bend, to }: Arc): string {
  return `M${from.x} ${from.y}Q${bend.x} ${bend.y} ${to.x} ${to.y}`;
}

function alongArc({ from, bend, to }: Arc) {
  const steps = Array.from({ length: ARC_POINTS + 1 }, (_, index) => index / ARC_POINTS);

  const at = (t: number, axis: keyof Point) =>
    Math.round(
      ((1 - t) ** 2 * from[axis] + 2 * (1 - t) * t * bend[axis] + t ** 2 * to[axis]) * 10,
    ) / 10;

  return { x: steps.map((t) => at(t, "x")), y: steps.map((t) => at(t, "y")) };
}

function centered(size: number): string {
  return `left:${-size / 2}px;top:${-size / 2}px;width:${size}px;height:${size}px`;
}

const AT_SIGN =
  '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/></svg>';

const CHECK = '<svg viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5"/></svg>';

export function slackManagersMotion(theme: Theme, seconds: number): string {
  const dark = theme === "dark";
  const color = dark ? BRAND_PALETTE.DARK : BRAND_PALETTE.LIGHT;

  const slack = renderToStaticMarkup(
    createElement(ProviderMark, { provider: MARK_PROVIDER.SLACK }),
  );

  const vespin = renderToStaticMarkup(createElement(ProductMark));

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=${MOTION_FRAME.WIDTH}, height=${MOTION_FRAME.HEIGHT}">
<title>Managers in Slack</title>
<style>
  html, body { margin: 0; background: ${color.GROUND}; }
  #stage { position: relative; width: ${MOTION_FRAME.WIDTH}px; height: ${MOTION_FRAME.HEIGHT}px; overflow: hidden; background: ${color.GROUND}; }
  #scene { position: absolute; inset: 0; }
  #arcs { position: absolute; inset: 0; width: 100%; height: 100%; fill: none; stroke: ${color.CHIP_EDGE_STRONG}; stroke-width: 5; stroke-linecap: round; }
  .spot { position: absolute; left: 0; top: 0; width: 0; height: 0; }
  .tile, .ring, .bubble { position: absolute; box-sizing: border-box; }
  .tile { ${centered(TILE)}; display: grid; place-items: center; border-radius: 52px; background: ${color.SURFACE}; border: 3px solid ${color.CHIP_EDGE}; box-shadow: 0 14px 40px ${dark ? "rgba(0,0,0,0.6)" : "rgba(0,0,0,0.12)"}; }
  .tile svg { width: 112px; height: 112px; overflow: visible; }
  #vespin-tile { color: ${BRAND_PALETTE.DARK.AVATAR_INK}; }
  #vespin-tile svg { width: 124px; height: 124px; }
  .ring { ${centered(TILE)}; border-radius: 52px; border: 6px solid ${color.ACCENT}; }
  .bubble { ${centered(BUBBLE)}; display: grid; place-items: center; border-radius: 44px; }
  .bubble svg { width: 82px; height: 82px; fill: none; stroke: currentColor; stroke-width: 2.6; stroke-linecap: round; stroke-linejoin: round; }
  #ask-bubble { border-bottom-left-radius: 12px; background: ${color.INK}; color: ${color.GROUND}; }
  #answer-bubble { border-bottom-right-radius: 12px; background: ${color.ACCENT}; color: ${color.ON_ACCENT}; }
</style>
</head>
<body>
<div id="stage" data-composition-id="root" data-start="0" data-duration="${seconds}" data-width="${MOTION_FRAME.WIDTH}" data-height="${MOTION_FRAME.HEIGHT}">
  <div id="scene">
    <svg id="arcs" viewBox="0 0 ${MOTION_FRAME.WIDTH} ${MOTION_FRAME.HEIGHT}">
      <path id="out-arc" pathLength="1" stroke-dasharray="1 1" d="${arcPath(OUT)}"/>
      <path id="back-arc" pathLength="1" stroke-dasharray="1 1" d="${arcPath(BACK)}"/>
    </svg>
    <div class="spot" id="ask"><div class="bubble" id="ask-bubble">${AT_SIGN}</div></div>
    <div class="spot" id="answer"><div class="bubble" id="answer-bubble">${CHECK}</div></div>
    <div class="spot" id="slack"><div class="ring" id="slack-ring"></div><div class="tile" id="slack-tile">${slack}</div></div>
    <div class="spot" id="vespin"><div class="ring" id="vespin-ring"></div><div class="tile" id="vespin-tile">${vespin}</div></div>
  </div>
</div>
<script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script>
<script>
  window.__timelines = window.__timelines || {};
  const tl = gsap.timeline({ paused: true });
  const petals = [1, 3, 5, 7].map((n) => "#slack-tile path:nth-child(" + n + "), #slack-tile path:nth-child(" + (n + 1) + ")");
  const drift = [[-150, 60], [-60, -150], [150, -60], [60, 150]];

  gsap.set("#slack", { x: ${MOTION_FRAME.WIDTH / 2}, y: ${MIDDLE_Y} });
  gsap.set("#vespin", { x: ${VESPIN_X}, y: ${MIDDLE_Y} });
  gsap.set("#ask", { x: ${OUT.from.x}, y: ${OUT.from.y} });
  gsap.set("#answer", { x: ${BACK.from.x}, y: ${BACK.from.y} });
  gsap.set("#out-arc, #back-arc", { strokeDashoffset: 1, opacity: 0 });
  gsap.set("#ask-bubble, #answer-bubble, #vespin-tile", { scale: 0 });
  gsap.set(".ring", { opacity: 0 });

  tl.from("#slack-tile", { scale: 0.6, opacity: 0, duration: 0.45, ease: "expo.out" }, 0.1);
  petals.forEach((petal, i) => {
    tl.from(petal, { x: drift[i][0], y: drift[i][1], opacity: 0, duration: 0.6, ease: "back.out(1.4)" }, 0.15 + i * 0.07);
  });

  tl.to("#slack", { x: ${SLACK_X}, duration: 0.6, ease: "power3.inOut" }, 1);
  tl.to("#vespin-tile", { scale: 1, duration: 0.55, ease: "back.out(1.6)" }, 1.3);

  const send = (arc, spot, bubble, path, at) => {
    tl.set(arc, { opacity: 1 }, at);
    tl.to(arc, { strokeDashoffset: 0, duration: 1.2, ease: "power2.inOut" }, at + 0.05);
    tl.to(bubble, { scale: 1, duration: 0.35, ease: "back.out(1.7)" }, at);
    tl.to(spot, { keyframes: { ...path, easeEach: "none" }, duration: 1.35, ease: "sine.inOut" }, at + 0.1);
    tl.to(bubble, { scale: 0, duration: 0.22, ease: "power2.in" }, at + 1.25);
    tl.to(arc, { opacity: 0, duration: 0.4, ease: "sine.out" }, at + 1.5);
  };

  const land = (tile, ring, at) => {
    tl.to(tile, { keyframes: { scale: [1, 1.12, 1] }, duration: 0.5, ease: "sine.inOut" }, at);
    tl.fromTo(ring, { scale: 1, opacity: 0.9 }, { scale: 1.45, opacity: 0, duration: 0.65, ease: "power2.out", immediateRender: false }, at + 0.05);
  };

  send("#out-arc", "#ask", "#ask-bubble", ${JSON.stringify(alongArc(OUT))}, 1.7);
  land("#vespin-tile", "#vespin-ring", 3.05);
  tl.to("#vespin-tile svg", { keyframes: { rotation: [0, -16, 12, -5, 0] }, duration: 0.75, ease: "sine.inOut" }, 3.05);
  send("#back-arc", "#answer", "#answer-bubble", ${JSON.stringify(alongArc(BACK))}, 3.65);
  land("#slack-tile", "#slack-ring", 5);

  window.__timelines["root"] = tl;
</script>
</body>
</html>
`;
}
