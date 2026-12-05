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

export function bundleLanded<A>(bundle: SideBundle<A>): Effect.Effect<A, Error> {
  return landRead(testQueryClientNow(), bundle);
}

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

export function onSideBundles(bundles: SideBundles, element: ReactElement): ReactElement {
  return createElement(SideBundlesContext, { value: bundles }, element);
}
