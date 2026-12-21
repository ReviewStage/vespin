# Demo scenarios

The `lived-in` fixture is a mock Stage workspace (Dean Stratakos and Charles
Pan, their Managers, tasks, and Inbox) whose agents answer from a script. A
**scenario** picks which script plays, so one workspace serves several demos.

## Run a demo

On the desktop app, from a Mac, in a checkout of the branch to show (`main`
for the latest app):

```sh
pnpm demo                       # launch-reorder
pnpm demo --scenario tip-clips
```

It builds the app from the checkout and runs it, so it always shows that
checkout's app. It is `./scripts/run.sh --instance demo --fixture lived-in`.

- `--instance demo` runs a separate "Vespin Dev" app with its own state, next
  to an installed Vespin, and leaves the installed app's account alone.
- `--fixture lived-in` signs in to nothing and draws the lived-in workspace.
  `--fixture smoke --profile lived-in` does the same.
- `--scenario <name>` picks the script. Leave it out for `launch-reorder`.
  `APP_DEMO_SCENARIO=<name>` works too, and `--scenario` wins over it.
- Running the command again stops the demo instance and starts it fresh, which
  resets everything the script played.

On the web, with `pnpm --filter @repo/web dev` running, open
`/app?fixture=lived-in&scenario=tip-clips`. Add `&variant=<n>` to pick another
cast of Managers. The production web build never reads `?fixture=` and does not
contain the fixture.

The public `/demo` page plays this workspace's default scenario with the
`public-demo` stage, which adds the demo banner and refuses writes the script
does not play. Preview it with `/app?fixture=lived-in&stage=public-demo`.

To capture it: `pnpm see lived-in --scenario tip-clips --video` writes PNGs, an
a11y snapshot, and `run.webm` under `artifacts/see/lived-in-tip-clips/`.

## Checks

- Every PR: `lived-in-player.test.ts` loads every scenario's data and plays its
  script inside the unit tests.
- Nightly on `main`: `pnpm demo:check` boots every scenario in a browser and
  sends the Chief of Staff a message until it answers.

## Scenarios

| Name | What it plays |
| --- | --- |
| `launch-reorder` (default) | The launch video: the Chief of Staff hands workspace reordering to Product, whose two agents bring #15241 and #15242 back together for approval, plus the standing Inbox answers. |
| `tip-clips` | The sidebar tip clips (`pnpm tips:clips` uses it): only the standing Inbox answers and Chief of Staff replies, on a clock that never jumps. |
| `setup-cards` | The Chief of Staff's chat opens on three cards to approve for ReviewStage/vespin: a setup script, a Dev server run action, and the pr-review skill. Approved ones show in Settings › Cloud environment and Settings › Skills. |
| `setup-cards-live` | The same cards, played when you ask the Chief of Staff to set the repo up for cloud agents. |

## Add a scenario

1. Add its name to `LIVED_IN_SCENARIO` in `lived-in-variant.ts`.
2. Add its entry to `LIVED_IN_SCENARIOS` in `lived-in-script.ts`:

   ```ts
   [LIVED_IN_SCENARIO.MY_DEMO]: {
     purpose: "One line on what the demo shows.",
     variant: 0,
     storyClock: STORY_CLOCK.STEPPED,
     beats: [...MY_DEMO_BEATS, ...STANDING_BEATS],
   },
   ```

   - `variant` picks the cast of Managers, tasks, and Inbox cards; `0` is the
     default cast, and `?variant=` or `pnpm see --variant` overrides it.
   - `storyClock`: `STEPPED` lets `LATER` steps move the app's clock forward,
     so "14 minutes later" reads true; `REAL` ignores them.
   - Spread `STANDING_BEATS` in to keep the Inbox approvals answering.
3. Run `pnpm exec vitest run packages/panel/src/tasks/lived-in-player.test.ts`.
   It loads every scenario and fails on a broken reference or a leaked name
   (see below).

## Beats

A beat is one trigger and the steps it plays, in order:

```ts
{
  name: "Chief of Staff says what's blocking the release",
  when: { kind: BEAT_TRIGGER.CHAT, agent: SCRIPTED_AGENT.CHIEF_OF_STAFF, gist: ["blocking the release"] },
  plays: [
    { kind: BEAT_STEP.WORK, after: 0.6 * SECOND },
    { kind: BEAT_STEP.SAY, after: 2.2 * SECOND, text: "Only your go-ahead." },
  ],
}
```

**Triggers**

- `CHAT`: a message to `agent` (`SCRIPTED_AGENT.CHIEF_OF_STAFF` or a
  `LIVED_IN_MANAGER_KEY`) that contains one of the `gist` phrases. Every word of
  a phrase must appear in order, and each word matches as a prefix, so
  "reorder workspace" also matches "Reorder my workspaces". Links and chips are
  ignored. Messages that match no beat get a stock reply.
- `INBOX_ANSWER`: answering the Inbox card titled `title` with the option
  `chose`. The card can come from the cast (`@repo/demo`'s `stories.ts`) or from an
  earlier `SAY`/`ASK` step in the same scenario.

**Steps.** `after` is how many milliseconds to wait after the previous step.

| Step | What it does |
| --- | --- |
| `WORK` | Shows the agent working. |
| `SAY` | Posts `text` in the agent's chat. `inThread: true` replies in the thread the trigger started. `pictures` attaches fixture media, and `ask` also posts an Inbox card linked to this message. |
| `ASK` | Posts an Inbox card with `options` and an optional `recommended` option. |
| `REPLY` | Replies on the Inbox card the beat answered. |
| `START` | Starts an agent on a new task under `manager`, from a `StorySpec`. |
| `FINISH` | Settles a started story's agent and opens its PR. |
| `MERGE` | Merges the PRs of `stories`, or the answering agent's PR if there are none. |
| `REST` | Stops the agent working. |
| `LATER` | Moves the clock forward by `minutes`, in a `STEPPED` scenario only. |

A second message waits for the first beat to finish, so a quick follow-up
never interrupts a reply.

## Media

Add the file to `LIVED_IN_PICTURE` and `LIVED_IN_MEDIA` in
`packages/demo/src/pictures.ts` (base64, with media type and size), then refer to it by
id from a `SAY` step's `pictures` or an Inbox line's `files`. Use only fixture
data: never a real screen, transcript, customer, or credential.

## What CI checks

`lived-in-player.test.ts` runs every scenario and fails when:

- the fixture does not load through `tasks-fixture-loader.ts`;
- a beat names a Manager missing from the scenario's cast, finishes or merges a
  story it never started, answers an Inbox card or option that does not exist,
  recommends an option its card does not offer, or attaches media missing from
  `LIVED_IN_MEDIA`;
- the workspace shows a person other than Dean Stratakos or Charles Pan, an
  email address outside the reserved `example.com` domains, an unknown
  `@mention`, or a link outside Stage's and Vespin's own.

The production web build swaps `lived-in-fixture.ts` for
`tasks-lived-in-left-out.ts`, keeping the loader the public `/demo` runs on,
and the build fails if any `lived-in-*`
module ends up in its output. Desktop builds, release builds included, keep the
fixture so the demo runs in the real app.
