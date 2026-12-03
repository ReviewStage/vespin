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
const MADE = "5d1e2f3a-4b5c-4d6e-8f70-81a2b3c4d5e6";
const NOW = 1_800_000_100_000;

const FORM: SkillForm = {
  name: "release-notes",
  description: "Writes the release notes.",
  modelInvocable: true,
  instructions: "Read the changelog.",
};

it.effect(
  "under Instant surfaces in its workspace a skill the form creates draws at once, stands as the skill the service made, and goes where the service refuses it",
  () =>
    Effect.gen(function* () {
      const events: { kind: string; payload: WireValue }[] = [];
      const live = polledLive(["skills"]);
      const created = yield* Deferred.make<void>();
      let refuses = false;
      const minted = { count: 0 };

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
        update: unanswered,
        preview: unanswered,
        install: unanswered,
        importFolder: unanswered,
        remove: unanswered,
        create: () =>
          Effect.andThen(
            Deferred.await(created),
            Effect.sync(() =>
              refuses
                ? { failure: INSTALLED_SKILL_CALL_FAILURE.UNANSWERED }
                : {
                    skill: {
                      id: MADE,
                      scope: INSTALLED_SKILL_SCOPE.WORKSPACE,
                      name: FORM.name,
                      description: FORM.description,
                      userInvocable: true,
                      source: { type: INSTALLED_SKILL_SOURCE.TEXT },
                      enabled: true as const,
                      workspaceId: INSTANT,
                      installedBy: "user-dana",
                      manageable: true,
                      createdAt: NOW,
                      updatedAt: NOW,
                    },
                    txid: "41",
                  },
            ),
          ),
      };

      const skills = yield* composeInstalledSkills({
        kernel: {
          runMode: { sendsNetwork: true },
          emit: (kind, payload) => void events.push({ kind, payload }),
          now: () => NOW,
          createId: () => {
            minted.count += 1;

            return `made-${minted.count}`;
          },
        },
        account: { capabilitiesActive: () => true },
        accountId: () => "user-dana",
        client,
        pool: yield* entityPool(),
        focus: yield* windowFocus,
        instant: (workspaceId) => workspaceId === INSTANT,
      }).pipe(Effect.provide(noNetwork));

      const settled = Effect.repeat(Effect.yieldNow, { times: 100 });

      const shown = (workspaceId: string) => {
        const told = tellingsOf(events, LIVE_READ.INSTALLED_SKILLS).at(-1);
        assert.ok(isRecord(told));
        const held = told[workspaceId];
        assert.ok(isRecord(held) && Array.isArray(held.rows));

        return held.rows.map((skill) => {
          assert.ok(isRecord(skill));

          return [skill.id, skill.name, skill.description];
        });
      };

      const create = (workspaceId: string) =>
        skills.acts.INSTALLED_SKILLS_CREATE({
          workspaceId,
          scope: INSTALLED_SKILL_SCOPE.WORKSPACE,
          form: FORM,
        });

      live.set({ skills: [] });
      yield* skills.acts.INSTALLED_SKILLS_FOLLOW.hold({ workspaceId: INSTANT });
      yield* skills.acts.INSTALLED_SKILLS_FOLLOW.hold({ workspaceId: OFF });
      yield* settled;

      const creating = yield* Effect.forkChild(create(INSTANT));
      const waiting = yield* Effect.forkChild(create(OFF));
      yield* settled;
      const drawn = shown(INSTANT);
      const offDrawn = shown(OFF);
      yield* Deferred.succeed(created, undefined);
      yield* Fiber.join(creating);
      yield* Fiber.join(waiting);
      yield* settled;
      const taken = shown(INSTANT);

      refuses = true;
      yield* create(INSTANT);
      yield* settled;

      assert.deepEqual(drawn, [["made-1", FORM.name, FORM.description]]);
      assert.deepEqual(offDrawn, [], "a workspace with Instant surfaces off waits on the service");
      assert.deepEqual(taken, [[MADE, FORM.name, FORM.description]]);
      assert.deepEqual(shown(INSTANT), [[MADE, FORM.name, FORM.description]], "a refusal goes");
    }),
);
