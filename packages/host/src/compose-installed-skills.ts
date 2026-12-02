import type { HostedInstalledSkillClient } from "@repo/features/installed-skill-client";
import { INSTALLED_SKILLS_READ } from "@repo/features/installed-skill-live";
import type {
  installedSkillInstallAnswerSchema,
  installedSkillWrittenAnswerSchema,
} from "@repo/features/installed-skill-route-wire";
import { INSTALLED_SKILL_CALL_FAILURE } from "@repo/features/installed-skill-view";
import { declaredWrite, type EntityPool } from "@repo/sync";
import { Effect, type Scope } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import type { AccountComposer } from "./compose-account.js";
import type { Composer } from "./composer.js";
import { type INSTALLED_SKILL_ACTS, INSTALLED_SKILL_FOLLOWS } from "./contract/index.js";
import type { HeldKeptStore } from "./held-kept.js";
import { type HostActTable, liveTold } from "./host-acts.js";
import type { HostKernel } from "./host-kernel.js";
import {
  heldInstalledSkills,
  SKILL_MADE,
  skillRemoved,
  skillRowOf,
} from "./installed-skills-follow.js";
import type { HeldSlice } from "./live-collection.js";
import type { RunMode } from "./run-mode.js";

export type InstalledSkillsClient = Pick<
  HostedInstalledSkillClient,
  | "liveRead"
  | "read"
  | "draft"
  | "create"
  | "update"
  | "preview"
  | "install"
  | "importFolder"
  | "remove"
>;

export interface InstalledSkillsDependencies {
  kernel: Pick<HostKernel, "emit"> & { runMode: Pick<RunMode, "sendsNetwork"> };
  account: Pick<AccountComposer, "capabilitiesActive">;
  accountId: () => string | undefined;
  client: InstalledSkillsClient;
  pool: EntityPool;
  held?: HeldKeptStore | undefined;
}

export interface InstalledSkillsComposer extends Composer {
  readonly acts: HostActTable<typeof INSTALLED_SKILL_ACTS> &
    HostActTable<typeof INSTALLED_SKILL_FOLLOWS>;
  readonly open: Effect.Effect<void>;
  readonly reset: Effect.Effect<void>;
}

const UNANSWERED = { failure: INSTALLED_SKILL_CALL_FAILURE.UNANSWERED } as const;

type InstalledSkillsMade = typeof installedSkillInstallAnswerSchema.Type;

type InstalledSkillWritten = typeof installedSkillWrittenAnswerSchema.Type;

interface Unmade {
  readonly failure: string;
}

function madeSkills(view: InstalledSkillsMade | Unmade): view is InstalledSkillsMade {
  return "skills" in view;
}

function wroteSkill(view: InstalledSkillWritten | Unmade): view is InstalledSkillWritten {
  return "skill" in view;
}

export function composeInstalledSkills(
  dependencies: InstalledSkillsDependencies,
): Effect.Effect<InstalledSkillsComposer, never, Scope.Scope | HttpClient.HttpClient> {
  return Effect.gen(function* () {
    const http = yield* HttpClient.HttpClient;
    const { kernel, account, client } = dependencies;
    const gate = () => kernel.runMode.sendsNetwork && account.capabilitiesActive();

    const skills = yield* heldInstalledSkills({
      seal: (workspaceId, userId, poll, after) =>
        gate()
          ? Effect.provideService(
              client.liveRead(
                INSTALLED_SKILLS_READ,
                { userId, workspaceId },
                poll ? { after } : undefined,
              ),
              HttpClient.HttpClient,
              http,
            )
          : Effect.succeed(UNANSWERED),
      accountId: dependencies.accountId,
      gate,
      pool: dependencies.pool,
      tell: liveTold(kernel.emit, INSTALLED_SKILL_FOLLOWS.INSTALLED_SKILLS_FOLLOW),
      held: dependencies.held,
    });

    return composed(dependencies, gate, http, skills);
  });
}

function composed(
  dependencies: InstalledSkillsDependencies,
  gate: () => boolean,
  http: HttpClient.HttpClient,
  skills: HeldSlice<string>,
): InstalledSkillsComposer {
  const { client, pool } = dependencies;

  const asked = <Answer>(
    call: Effect.Effect<Answer, never, HttpClient.HttpClient>,
  ): Effect.Effect<Answer | typeof UNANSWERED> =>
    gate() ? Effect.provideService(call, HttpClient.HttpClient, http) : Effect.succeed(UNANSWERED);

  const drawnMade = <View extends Unmade>(write: Effect.Effect<View | InstalledSkillsMade>) =>
    Effect.gen(function* () {
      const view = yield* write;

      if (madeSkills(view)) {
        yield* Effect.forEach(
          view.skills,
          (skill) => pool.write(SKILL_MADE, { row: skillRowOf(skill), txid: view.txid }),
          { concurrency: "unbounded", discard: true },
        );
      }

      return view;
    });

  const drawnWritten = <View extends Unmade>(write: Effect.Effect<View | InstalledSkillWritten>) =>
    Effect.gen(function* () {
      const view = yield* write;

      if (wroteSkill(view)) {
        yield* pool.write(SKILL_MADE, { row: skillRowOf(view.skill), txid: view.txid });
      }

      return view;
    });

  const acts: InstalledSkillsComposer["acts"] = {
    INSTALLED_SKILLS_READ: ({ skillId }) => asked(client.read(skillId)),
    INSTALLED_SKILLS_PREVIEW: ({ workspaceId, text }) => asked(client.preview(workspaceId, text)),
    INSTALLED_SKILLS_DRAFT: (draft) => asked(client.draft(draft)),
    INSTALLED_SKILLS_CREATE: (made) => drawnWritten(asked(client.create(made))),
    INSTALLED_SKILLS_UPDATE: ({ skillId, form }) =>
      drawnWritten(asked(client.update(skillId, form))),
    INSTALLED_SKILLS_INSTALL: (install) => drawnMade(asked(client.install(install))),
    INSTALLED_SKILLS_IMPORT: (folder) => drawnMade(asked(client.importFolder(folder))),
    INSTALLED_SKILLS_REMOVE: declaredWrite(
      pool,
      skillRemoved((removal) => asked(client.remove(removal.skillId))),
    ),
    INSTALLED_SKILLS_FOLLOW: {
      hold: ({ workspaceId }) => skills.hold(workspaceId),
      retry: ({ workspaceId }) => skills.retry(workspaceId),
    },
  };

  return { methods: {}, acts, lifetime: Effect.void, open: skills.open, reset: skills.end };
}
