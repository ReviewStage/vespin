import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { INSTALLED_SKILL_CALL_FAILURE } from "@repo/features/installed-skill-view";
import { INSTALLED_SKILL_SCOPE, INSTALLED_SKILL_SOURCE } from "@repo/features/installed-skill-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import type { SkillForm } from "@repo/features/skill-form";
import { entityPool } from "@repo/sync";
import { isRecord, type WireValue } from "@repo/wire";
import { noNetwork } from "@repo/wire/testing";
import { Deferred, Effect, Fiber } from "effect";
import {
  composeInstalledSkills,
  type InstalledSkillsDependencies,
} from "./compose-installed-skills.js";
import { polledLive } from "./testing/polled-live.js";
import { tellingsOf } from "./testing/told-live.js";
import { windowFocus } from "./window-focus.js";

const INSTANT = "3f8a2c1d-6e4b-4a7c-9d0e-1b2c3d4e5f60";
const OFF = "9e7d6c5b-4a3f-4e2d-8c1b-0a9f8e7d6c5b";
const NOW = 1_800_000_100_000;

/** A workspace's skill as its read answers it, named `name`. */
function skillIn(workspaceId: string, id: string, name: string) {
  return {
    id,
    scope: INSTALLED_SKILL_SCOPE.WORKSPACE,
    name,
    description: "Writes the release notes.",
    userInvocable: true,
    source: { type: INSTALLED_SKILL_SOURCE.TEXT },
    enabled: true as const,
    workspaceId,
    installedBy: "user-dana",
    manageable: true,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

const IN_INSTANT = skillIn(INSTANT, "5d1e2f3a-4b5c-4d6e-8f70-81a2b3c4d5e6", "release-notes");
const IN_OFF = skillIn(OFF, "6e2f3a4b-5c6d-4e7f-9a81-92b3c4d5e6f7", "release-notes");

const RENAMED: SkillForm = {
  name: "changelog",
  description: "Writes the changelog.",
  modelInvocable: true,
  instructions: "Read the merged pull requests.",
};

/** The skills composer over a scripted service: one skill in a workspace with Instant surfaces on and one where it is off, each save answered once `answered` is. */
const subject = Effect.gen(function* () {
  const events: { kind: string; payload: WireValue }[] = [];
  const live = polledLive(["skills"]);
  const answered = yield* Deferred.make<void>();
  const asked: string[] = [];
  const service = { refuses: false, asked };

  const unanswered = () =>
    Effect.succeed({ failure: INSTALLED_SKILL_CALL_FAILURE.UNANSWERED } as const);

  const client: InstalledSkillsDependencies["client"] = {
    // SAFETY: the one read the composer follows here is the skills', which answers the script's rows as its declaration's answer.
    liveRead: ((
      _read: { readonly name: string },
      _params: { readonly workspaceId: string },
      poll?: { readonly after?: string | undefined },
    ) =>
      poll === undefined
        ? Effect.succeed(live.first())
        : live.poll(poll.after)) as InstalledSkillsDependencies["client"]["liveRead"],
    read: unanswered,
    draft: unanswered,
    create: unanswered,
    preview: unanswered,
    install: unanswered,
    importFolder: unanswered,
    remove: unanswered,
    update: (skillId, form) =>
      Effect.andThen(
        Effect.andThen(
          Effect.sync(() => void service.asked.push(form.description)),
          Deferred.await(answered),
        ),
        Effect.sync(() => {
          const was = skillId === IN_INSTANT.id ? IN_INSTANT : IN_OFF;

          return service.refuses
            ? { failure: INSTALLED_SKILL_CALL_FAILURE.UNANSWERED }
            : {
                skill: { ...was, name: form.name, description: form.description },
                txid: "41",
              };
        }),
      ),
  };

  const skills = yield* composeInstalledSkills({
    kernel: {
      runMode: { sendsNetwork: true },
      emit: (kind, payload) => void events.push({ kind, payload }),
    },
    account: { capabilitiesActive: () => true },
    accountId: () => "user-dana",
    client,
    pool: yield* entityPool(),
    focus: yield* windowFocus,
    instant: (workspaceId) => workspaceId === INSTANT,
  }).pipe(Effect.provide(noNetwork));

  const shown = (workspaceId: string) => {
    const told = tellingsOf(events, LIVE_READ.INSTALLED_SKILLS).at(-1);
    assert.ok(isRecord(told));
    const held = told[workspaceId];
    assert.ok(isRecord(held) && Array.isArray(held.rows));

    return held.rows.map((skill) => {
      assert.ok(isRecord(skill));

      return [skill.name, skill.description];
    });
  };

  live.set({ skills: [IN_INSTANT, IN_OFF] });
  yield* skills.acts.INSTALLED_SKILLS_FOLLOW.hold({ workspaceId: INSTANT });
  yield* skills.acts.INSTALLED_SKILLS_FOLLOW.hold({ workspaceId: OFF });
  yield* settled;

  return { acts: skills.acts, live, answered, service, shown };
});

const settled = Effect.repeat(Effect.yieldNow, { times: 100 });

it.effect(
  "under Instant surfaces in its workspace a skill's save draws its new name and description at once, and a refusal puts the old ones back",
  () =>
    Effect.gen(function* () {
      const { acts, live, answered, service, shown } = yield* subject;
      const save = (skillId: string) => acts.INSTALLED_SKILLS_UPDATE({ skillId, form: RENAMED });

      const saving = yield* Effect.forkChild(save(IN_INSTANT.id));
      const waiting = yield* Effect.forkChild(save(IN_OFF.id));
      yield* settled;
      const drawn = shown(INSTANT);
      const offDrawn = shown(OFF);
      yield* Deferred.succeed(answered, undefined);
      yield* Fiber.join(saving);
      yield* Fiber.join(waiting);

      live.set({
        skills: [
          { ...IN_INSTANT, name: RENAMED.name, description: RENAMED.description },
          { ...IN_OFF, name: RENAMED.name, description: RENAMED.description },
        ],
      });

      yield* settled;
      const taken = shown(INSTANT);

      service.refuses = true;
      yield* acts.INSTALLED_SKILLS_UPDATE({
        skillId: IN_INSTANT.id,
        form: { ...RENAMED, name: "release-log", description: "Logs the release." },
      });

      yield* settled;

      assert.deepEqual(drawn, [[RENAMED.name, RENAMED.description]]);
      assert.deepEqual(
        offDrawn,
        [[IN_OFF.name, IN_OFF.description]],
        "a workspace with Instant surfaces off waits on the service",
      );
      assert.deepEqual(taken, [[RENAMED.name, RENAMED.description]]);
      assert.deepEqual(shown(INSTANT), [[RENAMED.name, RENAMED.description]], "a refusal goes");
    }),
);

it.effect(
  "a skill's save whose name or description looks like a credential is never drawn before the service answers, and still goes after the save before it",
  () =>
    Effect.gen(function* () {
      const { acts, answered, service, shown } = yield* subject;
      const guarded = "Signs in with password: hunter2hunter2";

      const first = yield* Effect.forkChild(
        acts.INSTALLED_SKILLS_UPDATE({ skillId: IN_INSTANT.id, form: RENAMED }),
      );

      yield* settled;

      const second = yield* Effect.forkChild(
        acts.INSTALLED_SKILLS_UPDATE({
          skillId: IN_INSTANT.id,
          form: { ...RENAMED, description: guarded },
        }),
      );

      yield* settled;
      const drawn = shown(INSTANT);
      const askedBefore = [...service.asked];
      yield* Deferred.succeed(answered, undefined);
      yield* Fiber.join(first);
      yield* Fiber.join(second);

      assert.deepEqual(drawn, [[RENAMED.name, RENAMED.description]]);
      assert.deepEqual(askedBefore, [RENAMED.description], "held behind the save before it");
      assert.deepEqual(service.asked, [RENAMED.description, guarded]);
    }),
);
