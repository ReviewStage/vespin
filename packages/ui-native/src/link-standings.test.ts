import type { LinkStanding } from "@repo/features/link-standing-model";
import type { JSXElementConstructor } from "react";
import { expect, expectTypeOf, test } from "vitest";
import type { DocumentField } from "./document-field.js";
import { loadedStandings, standingsAsked } from "./link-standings.js";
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

const PAGE = "https://github.com/ada/relay/pull/131";

const STANDING: LinkStanding = {
  key: "relay#131",
  title: "Resend an expired invite",
  state: "Open",
  pullRequest: undefined,
  issue: undefined,
  opener: undefined,
};

test("a status that could not be read is asked for again, and one that was read is not", async () => {
  const answers = [Promise.reject(new Error("offline")), Promise.resolve(STANDING)];
  const held: string[] = [];
  const ask = standingsAsked((page, standing) => held.push(`${page} ${standing.state}`));
  const read = () => answers.shift() ?? Promise.resolve({ ...STANDING, state: "Asked too often" });

  await ask(PAGE, read);
  expect(held).toEqual([]);

  await Promise.all([ask(PAGE, read), ask(PAGE, read)]);
  await ask(PAGE, read);
  expect(held).toEqual([`${PAGE} Open`]);
});
