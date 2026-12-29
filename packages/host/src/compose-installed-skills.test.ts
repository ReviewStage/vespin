import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { INSTALLED_SKILL_CALL_FAILURE } from "@repo/features/installed-skill-view";
import {
  INSTALLED_SKILL_LINK,
  INSTALLED_SKILL_SCOPE,
  INSTALLED_SKILL_SOURCE,
} from "@repo/features/installed-skill-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import type { SkillForm } from "@repo/features/skill-form";
import { entityPool } from "@repo/sync";
import { isRecord, isWireArray, type WireValue } from "@repo/wire";
import { noNetwork } from "@repo/wire/testing";
import { Deferred, Effect, Fiber } from "effect";
import {
  composeInstalledSkills,
  type InstalledSkillsDependencies,
} from "./compose-installed-skills.js";
import { polledLive } from "./testing/polled-live.js";
import { recordingEmit } from "./testing/recording-emit.js";
import { tellingsOf } from "./testing/told-live.js";
import { windowFocus } from "./window-focus.js";

const ACME = "3f8a2c1d-6e4b-4a7c-9d0e-1b2c3d4e5f60";
const OTHER = "9e7d6c5b-4a3f-4e2d-8c1b-0a9f8e7d6c5b";
const NOW = 1_800_000_100_000;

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

const IN_ACME = skillIn(ACME, "5d1e2f3a-4b5c-4d6e-8f70-81a2b3c4d5e6", "release-notes");
const IN_OTHER = skillIn(OTHER, "6e2f3a4b-5c6d-4e7f-9a81-92b3c4d5e6f7", "release-notes");

const MADE = {
  ...skillIn(ACME, "7f3a4b5c-6d7e-4f80-8b92-a3c4d5e6f708", "changelog"),
  description: "Writes the changelog.",
};

const MADE_TOO = skillIn(ACME, "8a4b5c6d-7e8f-4091-9ca3-b4d5e6f70819", "deploy");

const LINKED = {
  ...skillIn(ACME, "9b5c6d7e-8f90-4102-8db4-c5e6f7081920", "lint"),
  source: {
    type: INSTALLED_SKILL_SOURCE.GITHUB,
    owner: "acme",
    repo: "app",
    path: ".agents/skills/lint",
    ref: "main",
    sha: "9b3e7d1c5a2f48e60d7c1b9a8f3e2d4c6b5a7081",
    link: INSTALLED_SKILL_LINK.LIVE,
  },
} as const;

const RENAMED: SkillForm = {
  name: "changelog",
  description: "Writes the changelog.",
  instructions: "Read the merged pull requests.",
};

const subject = Effect.gen(function* () {
  const events: { kind: string; payload: WireValue }[] = [];
  const live = polledLive(["skills"]);
  const answered = yield* Deferred.make<void>();
  const asked: string[] = [];
  let made = 0;
  const linked: string[] = [];
  const service = { refuses: false, asked, linked };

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
    create: () =>
      Effect.andThen(
        Deferred.await(answered),
        Effect.sync(() =>
          service.refuses
            ? { failure: INSTALLED_SKILL_CALL_FAILURE.NAME_TAKEN }
            : { skill: MADE, txid: "42" },
        ),
      ),
    preview: unanswered,
    install: () =>
      Effect.andThen(
        Deferred.await(answered),
        Effect.sync(() =>
          service.refuses
            ? { failure: INSTALLED_SKILL_CALL_FAILURE.NAME_TAKEN }
            : { skills: [MADE, MADE_TOO], txid: "42" },
        ),
      ),
    discover: unanswered,
    link: ({ paths }) =>
      Effect.andThen(
        Deferred.await(answered),
        Effect.sync(() => {
          service.linked.push(...paths);

          return service.refuses
            ? { failure: INSTALLED_SKILL_CALL_FAILURE.NAME_TAKEN, skillName: "lint" }
            : { skills: [LINKED], txid: "43" };
        }),
      ),
    remove: unanswered,
    update: (skillId, form) =>
      Effect.andThen(
        Effect.andThen(
          Effect.sync(() => void service.asked.push(form.description)),
          Deferred.await(answered),
        ),
        Effect.sync(() => {
          const was = skillId === IN_ACME.id ? IN_ACME : IN_OTHER;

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
      now: () => NOW,
      createId: () => {
        made += 1;

        return `made-${made}`;
      },
      emit: recordingEmit((kind, payload) => events.push({ kind, payload })),
    },
    account: { capabilitiesActive: () => true },
    accountId: () => "user-dana",
    client,
    pool: yield* entityPool(),
    focus: yield* windowFocus,
  }).pipe(Effect.provide(noNetwork));

  const shown = (workspaceId: string) => {
    const told = tellingsOf(events, LIVE_READ.INSTALLED_SKILLS).at(-1);
    assert.ok(isRecord(told));
    const held = told[workspaceId];
    assert.ok(isRecord(held) && isWireArray(held.rows));

    return held.rows.map((skill) => {
      assert.ok(isRecord(skill));

      return [skill.name, skill.description];
    });
  };

  live.set({ skills: [IN_ACME, IN_OTHER] });
  yield* skills.acts.INSTALLED_SKILLS_FOLLOW.hold({ workspaceId: ACME });
  yield* skills.acts.INSTALLED_SKILLS_FOLLOW.hold({ workspaceId: OTHER });
  yield* settled;

  const pending = (workspaceId: string) => {
    const told = tellingsOf(events, LIVE_READ.INSTALLED_SKILLS).at(-1);
    assert.ok(isRecord(told));
    const held = told[workspaceId];
    assert.ok(isRecord(held) && isWireArray(held.rows));

    return held.rows.flatMap((skill) =>
      isRecord(skill) && skill.pending === true ? [skill.name] : [],
    );
  };

  return { acts: skills.acts, live, answered, service, shown, pending };
});

const settled = Effect.repeat(Effect.yieldNow, { times: 100 });

it.effect(
  "a skill's save draws its new name and description at once, and a refusal puts the old ones back",
  () =>
    Effect.gen(function* () {
      const { acts, live, answered, service, shown } = yield* subject;
      const save = (skillId: string) => acts.INSTALLED_SKILLS_UPDATE({ skillId, form: RENAMED });

      const saving = yield* Effect.forkChild(save(IN_ACME.id));
      yield* settled;
      const drawn = shown(ACME);
      yield* Deferred.succeed(answered, undefined);
      yield* Fiber.join(saving);

      live.set({
        skills: [
          { ...IN_ACME, name: RENAMED.name, description: RENAMED.description },
          { ...IN_OTHER, name: RENAMED.name, description: RENAMED.description },
        ],
      });

      yield* settled;
      const taken = shown(ACME);

      service.refuses = true;
      yield* acts.INSTALLED_SKILLS_UPDATE({
        skillId: IN_ACME.id,
        form: { ...RENAMED, name: "release-log", description: "Logs the release." },
      });

      yield* settled;

      assert.deepEqual(drawn, [[RENAMED.name, RENAMED.description]]);
      assert.deepEqual(taken, [[RENAMED.name, RENAMED.description]]);
      assert.deepEqual(shown(ACME), [[RENAMED.name, RENAMED.description]], "a refusal goes");
    }),
);

it.effect(
  "a skill's save whose name or description looks like a credential is never drawn before the service answers, and still goes after the save before it",
  () =>
    Effect.gen(function* () {
      const { acts, answered, service, shown } = yield* subject;
      const guarded = "Signs in with password: hunter2hunter2";

      const first = yield* Effect.forkChild(
        acts.INSTALLED_SKILLS_UPDATE({ skillId: IN_ACME.id, form: RENAMED }),
      );

      yield* settled;

      const second = yield* Effect.forkChild(
        acts.INSTALLED_SKILLS_UPDATE({
          skillId: IN_ACME.id,
          form: { ...RENAMED, description: guarded },
        }),
      );

      yield* settled;
      const drawn = shown(ACME);
      const askedBefore = [...service.asked];
      yield* Deferred.succeed(answered, undefined);
      yield* Fiber.join(first);
      yield* Fiber.join(second);

      assert.deepEqual(drawn, [[RENAMED.name, RENAMED.description]]);
      assert.deepEqual(askedBefore, [RENAMED.description], "held behind the save before it");
      assert.deepEqual(service.asked, [RENAMED.description, guarded]);
    }),
);

const IN_LIST = [IN_ACME.name, IN_ACME.description];

for (const refuses of [false, true]) {
  it.effect(
    `a skill created or installed stands pending in its workspace on the press, and ${refuses ? "goes where refused" : "gives way to the ones made"}`,
    () =>
      Effect.gen(function* () {
        const { acts, answered, service, shown, pending } = yield* subject;
        service.refuses = refuses;
        const at = { workspaceId: ACME, scope: INSTALLED_SKILL_SCOPE.WORKSPACE };

        const creating = yield* Effect.forkChild(
          acts.INSTALLED_SKILLS_CREATE({ ...at, form: RENAMED }),
        );

        const installing = yield* Effect.forkChild(
          acts.INSTALLED_SKILLS_INSTALL({ ...at, text: "acme/skills", skills: ["deploy", "lint"] }),
        );

        yield* settled;
        const pressed = [pending(ACME), pending(OTHER)];
        yield* Deferred.succeed(answered, undefined);
        yield* Fiber.join(creating);
        yield* Fiber.join(installing);
        yield* settled;

        assert.deepEqual(pressed, [["changelog", "deploy", "lint"], []]);
        assert.deepEqual(pending(ACME), []);
        assert.deepEqual(
          shown(ACME),
          refuses
            ? [IN_LIST]
            : [[MADE.name, MADE.description], [MADE_TOO.name, MADE_TOO.description], IN_LIST],
        );
      }),
  );
}

it.effect(
  "a created skill that looks like a credential is not drawn before the service answers",
  () =>
    Effect.gen(function* () {
      const { acts, pending } = yield* subject;

      yield* Effect.forkChild(
        acts.INSTALLED_SKILLS_CREATE({
          workspaceId: ACME,
          scope: INSTALLED_SKILL_SCOPE.WORKSPACE,
          form: { ...RENAMED, description: "Signs in with password: hunter2hunter2" },
        }),
      );
      yield* settled;
      assert.deepEqual(pending(ACME), []);
    }),
);

for (const refuses of [false, true]) {
  it.effect(
    `a skill linked from a repository is asked by its path, stands pending on the press, and ${refuses ? "goes where its name is taken" : "gives way to the linked one"}`,
    () =>
      Effect.gen(function* () {
        const { acts, answered, service, shown, pending } = yield* subject;
        service.refuses = refuses;

        const linking = yield* Effect.forkChild(
          acts.INSTALLED_SKILLS_INSTALL({
            workspaceId: ACME,
            scope: INSTALLED_SKILL_SCOPE.WORKSPACE,
            repository: "acme/app",
            skills: [{ name: "lint", path: ".agents/skills/lint" }],
          }),
        );

        yield* settled;
        const pressed = pending(ACME);
        yield* Deferred.succeed(answered, undefined);
        const answer = yield* Fiber.join(linking);
        yield* settled;

        assert.deepEqual(pressed, ["lint"]);
        assert.deepEqual(service.linked, [".agents/skills/lint"]);
        assert.deepEqual(pending(ACME), []);
        assert.deepEqual(
          shown(ACME),
          refuses ? [IN_LIST] : [[LINKED.name, LINKED.description], IN_LIST],
        );
        assert.equal(
          "failure" in answer && "skillName" in answer ? answer.skillName : undefined,
          refuses ? "lint" : undefined,
        );
      }),
  );
}
