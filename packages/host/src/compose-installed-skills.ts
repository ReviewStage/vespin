import type { HostedInstalledSkillClient } from "@repo/features/installed-skill-client";
import { INSTALLED_SKILLS_READ } from "@repo/features/installed-skill-live";
import {
  installedSkillContentSchema,
  type installedSkillInstallAnswerSchema,
  type installedSkillWrittenAnswerSchema,
} from "@repo/features/installed-skill-route-wire";
import {
  INSTALLED_SKILL_CALL_FAILURE,
  type InstalledSkillContentView,
} from "@repo/features/installed-skill-view";
import type { LIVE_READ } from "@repo/features/live-wire";
import { declaredWrite, type EntityPool } from "@repo/sync";
import { Data, Effect, Option, type Scope } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import { NO_KEYS_HELD } from "./app-state.js";
import type { AccountComposer } from "./compose-account.js";
import type { Composer } from "./composer.js";
import { type INSTALLED_SKILL_ACTS, INSTALLED_SKILL_FOLLOWS } from "./contract/index.js";
import { type HeldFetch, heldFetch } from "./held-fetch.js";
import {
  type ExperimentOn,
  gatedKept,
  type HeldKeeping,
  type HeldKeptStore,
  keptHeld,
  NOT_STORED,
} from "./held-kept.js";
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
import type { WindowFocus } from "./window-focus.js";

type InstalledSkillsClient = Pick<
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
  /** The windows coming forward, on which each skill View holds is read again. */
  focus: WindowFocus;
  /** Whether Instant surfaces is on in a workspace, which keeping a skill read whole across a launch stands behind. */
  instant?: ExperimentOn | undefined;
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

/** Which skill one read whole is: the workspace View stands in, whose Instant surfaces gates keeping it, and the skill. */
class SkillContentKey extends Data.Class<{
  readonly workspaceId: string;
  readonly skillId: string;
}> {}

/** How many skills read whole a device keeps, the oldest kept let go first. */
const KEPT_SKILLS = 20;

/**
 * Each skill read whole, kept under the account reading it, its workspace,
 * and the skill, behind Instant surfaces in that workspace, so View draws
 * it at once on the next launch while it is read again; only an answer is
 * kept, never a failure. Note that a skill's files are its own words and
 * their sizes: the service refuses a skill that carries a credential
 * (`INSTALLED_SKILL_REFUSAL.CREDENTIAL`).
 */
function keptSkillContents(
  dependencies: InstalledSkillsDependencies,
): HeldKeeping<SkillContentKey, InstalledSkillContentView> {
  const store = dependencies.held;

  return gatedKept(
    store === undefined
      ? NOT_STORED
      : keptHeld(store, {
          read: "installed-skill-content",
          version: 1,
          entries: KEPT_SKILLS,
          keyOf: ({ workspaceId, skillId }: SkillContentKey) =>
            JSON.stringify([dependencies.accountId() ?? "", workspaceId, skillId]),
          schema: installedSkillContentSchema,
          keptOf: (view: InstalledSkillContentView) => view,
          rowsOf: (content): InstalledSkillContentView => content,
        }),
    (key) => dependencies.instant?.(key.workspaceId) === true,
  );
}

/** What a skill read whole holds after an ask: the answer, but a failure over an answer it held leaves that answer standing, and a skill gone takes its place. */
function contentOver(
  answer: InstalledSkillContentView,
  held: InstalledSkillContentView | undefined,
): Option.Option<InstalledSkillContentView> {
  if (!("failure" in answer) || answer.failure === INSTALLED_SKILL_CALL_FAILURE.NOT_FOUND) {
    return Option.some(answer);
  }

  return held !== undefined && !("failure" in held) ? Option.none() : Option.some(answer);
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

    const contents = yield* heldFetch<typeof LIVE_READ.INSTALLED_SKILL_CONTENT, SkillContentKey>({
      kept: keptSkillContents(dependencies),
      empty: NO_KEYS_HELD,
      path: ({ workspaceId, skillId }) => [workspaceId, skillId],
      gate,
      focus: dependencies.focus,
      fetch: ({ skillId }, held) =>
        Effect.map(
          gate()
            ? Effect.provideService(client.read(skillId), HttpClient.HttpClient, http)
            : Effect.succeed<InstalledSkillContentView>(UNANSWERED),
          (answer: InstalledSkillContentView) => contentOver(answer, held),
        ),
      denied: (view) =>
        "failure" in view && view.failure === INSTALLED_SKILL_CALL_FAILURE.NOT_FOUND,
      tell: liveTold(kernel.emit, INSTALLED_SKILL_FOLLOWS.INSTALLED_SKILL_CONTENT_FOLLOW),
    });

    return composed(dependencies, gate, http, skills, contents);
  });
}

function composed(
  dependencies: InstalledSkillsDependencies,
  gate: () => boolean,
  http: HttpClient.HttpClient,
  skills: HeldSlice<string>,
  contents: HeldFetch<SkillContentKey, InstalledSkillContentView>,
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
    // Note that a skill saved is read whole again wherever View holds it, so its words are never the ones from before the save.
    INSTALLED_SKILLS_UPDATE: ({ skillId, form }) =>
      Effect.tap(drawnWritten(asked(client.update(skillId, form))), (view) =>
        "failure" in view ? Effect.void : contents.wake((key) => key.skillId === skillId),
      ),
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
    INSTALLED_SKILL_CONTENT_FOLLOW: {
      hold: (key) => contents.hold(new SkillContentKey(key)),
      retry: (key) => contents.retry(new SkillContentKey(key)),
    },
  };

  return {
    methods: {},
    acts,
    lifetime: Effect.void,
    open: Effect.andThen(skills.open, contents.open),
    reset: Effect.andThen(skills.end, contents.end),
  };
}
