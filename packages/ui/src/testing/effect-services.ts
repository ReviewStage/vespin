/**
 * effect-services.ts -- hands `@repo/ui`'s edge the services a test runs on, a `TestClock` among them, until the test finishes.
 *
 * Every fiber the library forks after this runs on `services`
 * (`ui-runtime.ts`), so a tick or a wait moves as the test moves its clock.
 * The empty context goes back as the test finishes, pass or fail, so no
 * test leaks its clock into the next.
 */

import { Context } from "effect";
import { onTestFinished } from "vitest";
import { effectServices } from "../ui-runtime.js";

/** Runs the library's fibers on `services` until the calling test finishes. */
export function serveEffectsOn(services: Context.Context<never>): void {
  effectServices.setState(() => services);
  onTestFinished(() => effectServices.setState(() => Context.empty()));
}
