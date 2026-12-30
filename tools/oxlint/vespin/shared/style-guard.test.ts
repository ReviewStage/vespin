import { expect, it } from "vitest";

import { styleReport, themeNames } from "./style-guard.ts";

const NAMES = themeNames("@theme { --color-primary: red; }");

const motionRefused = (file: string, text: string) =>
  styleReport(file, text, NAMES)
    .violations.map(({ rule }) => rule)
    .filter((rule) => rule === "layout-motion" || rule === "native-motion");

const sheet = (text: string) => motionRefused("packages/panel/src/styles/shell.css", text);

const classes = (words: string) =>
  motionRefused("packages/panel/src/pane.tsx", `const PANE = "${words}";`);

it("a transition of a size or a place in the layout is refused, in a sheet and in a utility", () => {
  expect(
    sheet(".pane { transition: opacity var(--ui-duration-quick), width var(--ui-spring); }"),
  ).toEqual(["layout-motion"]);
  expect(sheet(".pane { transition-property: font-size; }")).toEqual(["layout-motion"]);
  expect(sheet(".pane { transition: flex-grow var(--ui-spring); }")).toEqual(["layout-motion"]);
  expect(sheet(".ui-landing-bar-in, .pane { transition: width var(--ui-spring); }")).toEqual([
    "layout-motion",
  ]);
  expect(sheet(".ui-disclosure-glide .row { transition: width var(--ui-spring); }")).toEqual([
    "layout-motion",
  ]);
  expect(classes("flex min-w-0 transition-[opacity,height] ease-motion-exit")).toEqual([
    "layout-motion",
  ]);
  expect(classes("flex min-w-0 transition-all ease-motion-exit")).toEqual(["layout-motion"]);
  expect(
    classes("flex min-w-0 motion-safe:[transition:opacity_1s,height_var(--ui-spring)]"),
  ).toEqual(["layout-motion"]);
  expect(sheet("@keyframes open { from { height: 0; } to { height: 4rem; } }")).toEqual([
    "layout-motion",
    "layout-motion",
  ]);
});

it("a transition of transform, opacity, or color passes, and so do the site bar's and the Context fold's glides", () => {
  expect(
    sheet(".pane { transition: transform var(--ui-spring), background-color var(--width); }"),
  ).toEqual([]);
  expect(sheet("@keyframes open { from { opacity: 0; transform: scale(0.9); } }")).toEqual([]);
  expect(classes("flex min-w-0 transition-[background-color,opacity] ease-motion-exit")).toEqual(
    [],
  );
  expect(sheet(".ui-landing-bar-in { transition: width var(--ui-spring); }")).toEqual([]);
  expect(sheet(".ui-disclosure-glide { transition: height var(--ui-motion-pane); }")).toEqual([]);
});

it("a motion the browser owns is refused", () => {
  expect(sheet("@starting-style { .pane { opacity: 0; } }")).toEqual(["native-motion"]);
  expect(sheet(".pane { @starting-style { opacity: 0; } }")).toEqual(["native-motion"]);
  expect(sheet(".pane { scroll-snap-type: x mandatory; }")).toEqual(["native-motion"]);
  expect(classes("flex min-w-0 snap-x snap-mandatory")).toEqual(["native-motion", "native-motion"]);
  expect(classes("flex min-w-0 [scroll-snap-type:x_mandatory]")).toEqual(["native-motion"]);
});
