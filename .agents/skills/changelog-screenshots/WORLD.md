# The screenshot world

Every release's pictures happen in one place, Stage building Vespin, so a
reader paging through the changelog sees one team's work go on. The world's
data is `@repo/demo` (`packages/demo`), the same one the `lived-in` fixture,
`/demo`, and the tip clips draw. Read it there; this file says how a shot uses
it and records what a release adds.

## The cast

- **Dean Stratakos is signed in** (`LIVED_IN_ME`, `@repo/demo/people`), his
  portrait a committed WebP data URL, so no capture reaches the network. In a
  plan's history and bylines he is "You".
- **Charles Pan** is Stage's owner and the only other person. Lists that need
  more rows (a mention picker, a member's usage) fill with Stage's Managers,
  never with an invented teammate.
- **Stage** (`@repo/demo/workspace`) is listed first, the GitHub
  organization `ReviewStage` connected and its logo as its picture, with
  Dean's personal workspace beside it.
- **`ReviewStage/vespin`** is the repository every task works in. Tasks,
  agents, and pull requests are Vespin's own work, written as
  Conventional Commits titles with numbers in the 15000s.
- **Stage's nine Managers** (`LIVED_IN_MANAGERS`, `@repo/demo/stories`):
  Releases, Bug Fixer, Infra & costs, iOS engineer, Product, Dev Rel, Agent
  ergonomics, Code health, and Feedback, each with its face, model, tasks,
  agents, pull requests, Inbox asks, chat, and automation. The Chief of
  Staff's threads are `@repo/demo/chief`; the pictures and recordings agents
  attach are `@repo/demo/pictures`.
- Emails are empty or `@example.com`. Model ids come from the release's own
  model catalog.

## Staging a shot on it

1. Start from the `lived-in` profile: `./scripts/run.sh --fixture lived-in`
   on the desktop app, `/app?fixture=lived-in` on the web fixture. Its
   `tip-clips` scenario holds the clock still, which a still picture wants
   (`packages/panel/src/tasks/DEMO-SCENARIOS.md`).
2. Reuse a story before writing one: a shot about releases opens the
   Releases Manager's Cut v0.64.0, a shot about the Inbox opens Product's
   asks. Whatever the shot needs beyond that, write in the patch as one more
   story of the Manager whose work it is, typed as `@repo/demo`'s
   `StorySpec` and `InboxSpec`, with ids from `livedInId`.
3. A shot of one agent's pull request, checks, files, chapters, approval,
   ports, run actions, browser, or call opens an `agent-*` profile, which draws
   the Picture comments task (#15190) over the same cast.
4. A shot on another fixture profile takes its people, workspaces, and
   repository from `@repo/demo`'s exports, so it reads as the same world.
5. Check every line the patch adds against `packages/demo/README.md`: each
   is invented and shaped like Stage's work, never copied from a real
   transcript, chat, Slack message, email, or customer.

A picture that is a mockup rather than the app (Slack, a GitHub comment, a
stageshow card) draws Stage's Slack and `ReviewStage/vespin`'s GitHub with the
same names and portraits, and a Manager's face from `assets/manager-face-*.png`.
A page or picture an agent shows inside Vespin is a screen of Vespin itself.

The patches for 0.64.0 and earlier, in git history
(`staging/releases/README.md`), stage an earlier invented company. A retake keeps such a patch's hooks, layout, and crop, and
swaps its data for this world.

## Time

Every time is counted back from the capture: the hero task edited 4 minutes
ago, its agent finished 12 minutes ago, siblings from 26 minutes to 4 days,
an archived task 18 days. A running turn started seconds before the capture,
a finished one ran minutes.

## Added by releases

Record here, one bullet per release, what its patch added that a later
picture should find again: a story, a pull request number, an ask, a page.

- 0.61.0: the Machines page runs agents titled after #15198, #15183 and #15192; Claude's gateway is `https://llm.reviewstage.dev/anthropic`; Dean asks the Chief of Staff for the release review with the message search demo first.
- 0.61.1: the Releases Manager asks Ship v0.64.0 tonight? (Ship tonight, Wait for TestFlight); Charles's thread note says #15194 fixes the iPad autocorrect underline; Dean's thread asks why the iOS nightly flow timed out; #15192's description has four versions.
- 0.62.0: the agent Add j, k and e to Focus watches Stage's Inbox at `http://localhost:5173/stage/inbox` in its cloud browser.
- 0.63.0: the Inbox keyboard triage task asks Should e resolve a card or archive it?; the Preferences screen is the picture commented on; the persistent agent is Find the merge queue flakes.
- 0.64.0: message search for autocorrect finds the iOS engineer chat, the Inbox ask Ship the autocorrect fix in ios-v0.1.14?, and task STAG-14107 iOS autocorrect fix.
