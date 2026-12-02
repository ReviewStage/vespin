import { Effect } from "effect";
import { createElement, type ReactElement } from "react";
import {
  type SideBundle,
  type SideBundleImporters,
  type SideBundles,
  SideBundlesContext,
  sideBundles,
} from "../bundle-loader.js";
import { testQueryClientNow } from "./copy-feedback.js";
import { landRead } from "./landed-reads.js";

/**
 * side-bundles.ts -- the panel's own bundles under jsdom: one landed as a window that has shown it holds it, and stand-ins for others at their importers.
 *
 * A surface reaches each bundle through its importer (`../bundle-loader.ts`).
 * A test hands its own importers, answering a stand-in or failing, and draws
 * the surface over the bundles they make with `onSideBundles`; a bundle
 * landed before the surface is drawn is had at once, as one is in a window
 * that has shown it before. A test of a surface that only draws around a
 * bundle draws it over `unlandedBundles`, so no bundle lands under it while
 * it runs. A terminal tab draws over `fittedTerminalBundles`, its real
 * screen fitted at the size a window would lay it out at, since jsdom lays
 * out no box to fit a screen to.
 */

/** Reads a bundle into the test's Query client and settles once it has landed, so every later reader, and every client the file makes after, has it at once (`landed-reads.ts`); a failed import fails with its error. */
export function bundleLanded<A>(bundle: SideBundle<A>): Effect.Effect<A, Error> {
  return landRead(testQueryClientNow(), bundle);
}

/** The bundles over the importers given, each given one landed already, and the rest through their own entries. */
export function landedBundles(
  importers: Partial<SideBundleImporters>,
): Effect.Effect<SideBundles, Error> {
  const bundles = sideBundles(importers);
  const given = Object.keys(importers).filter((key): key is keyof SideBundles => key in bundles);
  const land = <Bundle extends keyof SideBundles>(key: Bundle) => bundleLanded(bundles[key]);

  return Effect.forEach(given, land, {
    discard: true,
  }).pipe(Effect.as(bundles));
}

/** The element drawn over the bundles given. */
export function onSideBundles(bundles: SideBundles, element: ReactElement): ReactElement {
  return createElement(SideBundlesContext, { value: bundles }, element);
}
