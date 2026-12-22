import type { JSXElementConstructor } from "react";
import { expect, expectTypeOf, test } from "vitest";
import type { DocumentField } from "./document-field.js";
import { loadedStandings } from "./link-standings.js";
import type { Markdown } from "./markdown.js";
import type { PillField } from "./pill-field.js";
import type { ThreadPage } from "./thread-page.js";
import type { AgentTranscript } from "./transcript.js";

type Drawn =
  | typeof AgentTranscript
  | typeof DocumentField
  | typeof Markdown
  | typeof PillField
  | typeof ThreadPage;

type PropNames<Component> =
  Component extends JSXElementConstructor<infer Props> ? keyof Props : never;

test("a chip drawn where nothing loads standings fails rather than drawing gray", () => {
  expect(() => loadedStandings(undefined)).toThrow("LinkStandingsProvider");
});

test("no surface is handed standings, so none can leave them out", () => {
  expectTypeOf<Extract<PropNames<Drawn>, "linkStanding">>().toBeNever();
  expectTypeOf<Extract<PropNames<Drawn>, "repository">>().toEqualTypeOf<"repository">();
});
