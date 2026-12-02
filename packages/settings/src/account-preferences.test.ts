import assert from "node:assert/strict";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { LINK_OPEN } from "@repo/features/link-open";
import { LIVE_VOICE } from "@repo/features/voices";
import { COMPLETION_SOUND } from "@repo/wire/app-settings";
import { test } from "vitest";
import { AGENT_ENTER } from "./agent-enter.js";
import { COMMIT_AUTHOR } from "./commit-author.js";
import { DIFF_FONT, DIFF_INDICATORS, DIFF_LAYOUT, INLINE_DIFF } from "./diff-view.js";
import { PULL_REQUEST_OPEN } from "./pull-request-open.js";
import {
  type AccountPreferences,
  accountPreferencesParts,
  accountPreferencesToPush,
  accountPreferencesToWrite,
  snapshotAccountPreferences,
} from "./schema-access.js";
import { SOUND_WHEN } from "./sound-when.js";

const V0_18_0_PREFERENCE_KEYS: readonly string[] = ["voice"];

test("a link choice cleared since the last sync is written as the browser", () => {
  const written = accountPreferencesToWrite({}, { linkOpen: LINK_OPEN.MAC_APP });
  assert.deepEqual(accountPreferencesParts(written), {
    preferences: {},
    linkOpen: LINK_OPEN.BROWSER,
  });
});

test("a link choice never held is left out of the write, whatever was synced", () => {
  for (const baseline of [undefined, {}]) {
    const written = accountPreferencesToWrite({}, baseline);
    assert.deepEqual(accountPreferencesParts(written), { preferences: {} });
  }
});

test("a link choice held is written as it stands", () => {
  const written = accountPreferencesToWrite({ linkOpen: LINK_OPEN.MAC_APP }, {});
  assert.deepEqual(accountPreferencesParts(written), {
    preferences: {},
    linkOpen: LINK_OPEN.MAC_APP,
  });
});

test("a push leaves out a link part a Mac has not changed since it synced, so the web's newer choice stands", () => {
  const pushed = accountPreferencesToPush(
    { linkOpen: LINK_OPEN.MAC_APP },
    { linkOpen: LINK_OPEN.MAC_APP },
  );

  assert.deepEqual(accountPreferencesParts(pushed), { preferences: {} });
});

test("a push carries a link choice changed or cleared since the last sync", () => {
  const changed = accountPreferencesToPush(
    { linkOpen: LINK_OPEN.BROWSER },
    { linkOpen: LINK_OPEN.MAC_APP },
  );

  assert.equal(accountPreferencesParts(changed).linkOpen, LINK_OPEN.BROWSER);

  const first = accountPreferencesToPush({ linkOpen: LINK_OPEN.MAC_APP }, undefined);
  assert.equal(accountPreferencesParts(first).linkOpen, LINK_OPEN.MAC_APP);

  const cleared = accountPreferencesToPush({}, { linkOpen: LINK_OPEN.MAC_APP });
  assert.equal(accountPreferencesParts(cleared).linkOpen, LINK_OPEN.BROWSER);
});

test("an intro dismissed on one device and one on another both stand, through a sync and a write", () => {
  const here = { introsSeen: '["inbox"]' };
  const there = { introsSeen: '["automations"]' };

  assert.deepEqual(snapshotAccountPreferences(there, true, here), {
    introsSeen: '["automations","inbox"]',
  });
  assert.equal(
    accountPreferencesParts(accountPreferencesToWrite(here, there)).introsSeen,
    '["automations","inbox"]',
  );
});

test("the snapshot's preferences part carries only the keys v0.18.0 reads, whatever the account holds", () => {
  const everything = {
    linkOpen: LINK_OPEN.MAC_APP,
    pullRequestOpen: PULL_REQUEST_OPEN.GITHUB,
    agentEnter: AGENT_ENTER.QUEUE,
    commitAuthor: COMMIT_AUTHOR.APP,
    agentPermissionMode: AGENT_PERMISSION_MODE.ASK,
    setupFinished: true,
    setupPlace: '{"audience":"me","at":1}',
    soundWhen: SOUND_WHEN.BACKGROUND,
    completionSound: COMPLETION_SOUND.QUACK,
    askSound: COMPLETION_SOUND.QUESTION,
    voice: LIVE_VOICE.CEDAR,
    turnNotifications: true,
    onboardingSurvey: '{"referral":"other","referralOther":"A meetup","role":"founder"}',
    introsSeen: '["inbox"]',
    githubWakesOff: '["comment"]',
    newAgentServersOff: '["posthog"]',
    inbox: false,
    lineNumbers: false,
    wordWrap: false,
    diffLayout: DIFF_LAYOUT.SPLIT,
    diffIndicators: DIFF_INDICATORS.CLASSIC,
    inlineDiff: INLINE_DIFF.CHAR,
    diffBackgrounds: false,
    diffDarkTheme: "github-dark",
    diffLightTheme: "github-light",
    diffFont: DIFF_FONT.MENLO,
    diffLigatures: true,
    diffMinimizeComments: true,
  } satisfies Required<AccountPreferences>;

  const shared = Object.keys(accountPreferencesParts(everything).preferences);
  assert.deepEqual(
    shared.filter((key) => !V0_18_0_PREFERENCE_KEYS.includes(key)),
    [],
  );
});
