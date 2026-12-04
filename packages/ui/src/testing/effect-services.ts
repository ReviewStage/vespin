import { Context } from "effect";
import { onTestFinished } from "vitest";
import { effectServices } from "../ui-runtime.js";

export function serveEffectsOn(services: Context.Context<never>): void {
  effectServices.setState(() => services);
  onTestFinished(() => effectServices.setState(() => Context.empty()));
}
