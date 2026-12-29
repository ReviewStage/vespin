import type { HostedInstalledSkillClient } from "@repo/features/installed-skill-client";
import { INSTALLED_SKILLS_READ } from "@repo/features/installed-skill-live";
import type {
  InstalledSkillCreateRequest,
  installedSkillInstallAnswerSchema,
  installedSkillWrittenAnswerSchema,
} from "@repo/features/installed-skill-route-wire";
import {
  INSTALLED_SKILL_CALL_FAILURE,
  type InstalledSkillContentView,
  type InstalledSkillInstallParams,
  type InstalledSkillLinkParams,
} from "@repo/features/installed-skill-view";
import type { LIVE_READ } from "@repo/features/live-wire";
import {
  type SkillListFields,
  skillDrawsAtOnce,
  skillListFields,
} from "@repo/features/pending-skills-model";
import { declaredWrite, type EntityPool, ephemeral, NOT_KEPT } from "@repo/sync";
import { Data, Effect, Option, type Scope } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import { gateOf } from "./account-gate.js";
import { NO_KEYS_HELD } from "./app-state.js";
import type { AccountComposer } from "./compose-account.js";
import type { Composer } from "./composer.js";
import { type INSTALLED_SKILL_ACTS, INSTALLED_SKILL_FOLLOWS } from "./contract/index.js";
import { type HeldFetch, heldFetch } from "./held-fetch.js";
import type { HeldKeptStore } from "./held-kept.js";
import { type HostActTable, liveTold } from "./host-acts.js";
import type { HostKernel } from "./host-kernel.js";
import {
  heldInstalledSkills,
  pendingSkillRow,
  SKILL_MADE,
  skillRemoved,
  skillRowOf,
  skillsAsked,
  skillUpdated,
  skillWorkspace,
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
  | "discover"
  | "link"
  | "remove"
>;

export interface InstalledSkillsDependencies {
  kernel: Pick<HostKernel, "emit" | "now" | "createId"> & {
    runMode: Pick<RunMode, "sendsNetwork">;
  };
  account: Pick<AccountComposer, "capabilitiesActive">;
  accountId: () => string | undefined;
  client: InstalledSkillsClient;
  pool: EntityPool;
  held?: HeldKeptStore | undefined;
  focus: WindowFocus;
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

class SkillContentKey extends Data.Class<{
  readonly workspaceId: string;
  readonly skillId: string;
}> {}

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
    const { kernel, client } = dependencies;
    const gate = gateOf(dependencies);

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
      kept: ephemeral(NOT_KEPT.PRIVATE),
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
  const { kernel, client, pool } = dependencies;

  const asked = <Answer>(
    call: Effect.Effect<Answer, never, HttpClient.HttpClient>,
  ): Effect.Effect<Answer | typeof UNANSWERED> =>
    gate() ? Effect.provideService(call, HttpClient.HttpClient, http) : Effect.succeed(UNANSWERED);

  const drawnWritten = <View extends Unmade>(write: Effect.Effect<View | InstalledSkillWritten>) =>
    Effect.gen(function* () {
      const view = yield* write;

      if (wroteSkill(view)) {
        yield* pool.write(SKILL_MADE, { row: skillRowOf(view.skill), txid: view.txid });
      }

      return view;
    });

  const pendingSkill = (
    { workspaceId, scope }: Pick<InstalledSkillInstallParams, "workspaceId" | "scope">,
    fields: SkillListFields,
  ) =>
    pendingSkillRow({
      id: kernel.createId(),
      workspaceId,
      scope,
      ...fields,
      readerId: dependencies.accountId() ?? null,
      now: kernel.now(),
    });

  const created = skillsAsked(
    pool,
    (request: InstalledSkillCreateRequest) => asked(client.create(request)),
    (view) => (wroteSkill(view) ? { skills: [view.skill], txid: view.txid } : undefined),
  );

  const installed = skillsAsked(
    pool,
    (request: InstalledSkillInstallParams) => asked(client.install(request)),
    (view) => (madeSkills(view) ? view : undefined),
  );

  const linked = skillsAsked(
    pool,
    ({ skills: picked, ...place }: InstalledSkillLinkParams) =>
      asked(client.link({ ...place, paths: picked.map((skill) => skill.path) })),
    (view) => (madeSkills(view) ? view : undefined),
  );

  const updated = skillUpdated(({ skillId, form }) => asked(client.update(skillId, form)));

  const savedAtOnce = (skillId: string) => skillWorkspace(pool, skillId) !== undefined;

  const acts: InstalledSkillsComposer["acts"] = {
    INSTALLED_SKILLS_READ: ({ skillId }) => asked(client.read(skillId)),
    INSTALLED_SKILLS_PREVIEW: ({ workspaceId, text }) => asked(client.preview(workspaceId, text)),
    INSTALLED_SKILLS_DRAFT: (draft) => asked(client.draft(draft)),
    INSTALLED_SKILLS_CREATE: declaredWrite(pool, created, {
      read: (request) =>
        Effect.sync(() => ({
          request,
          drawn: skillDrawsAtOnce(request.form)
            ? [pendingSkill(request, skillListFields(request.form))]
            : [],
        })),
    }),
    INSTALLED_SKILLS_UPDATE: (update) =>
      Effect.tap(
        Effect.suspend(() =>
          gate() && savedAtOnce(update.skillId)
            ? pool.write(updated, { ...update, drawn: skillDrawsAtOnce(update.form) })
            : drawnWritten(asked(client.update(update.skillId, update.form))),
        ),
        (view) =>
          "failure" in view ? Effect.void : contents.wake((key) => key.skillId === update.skillId),
      ),
    INSTALLED_SKILLS_INSTALL: declaredWrite(pool, installed, {
      read: (request) =>
        Effect.sync(() => ({
          request,
          drawn: (request.skills ?? []).map((name) =>
            pendingSkill(request, { name, description: "", userInvocable: true }),
          ),
        })),
    }),
    INSTALLED_SKILLS_DISCOVER: (place) => asked(client.discover(place)),
    INSTALLED_SKILLS_LINK: declaredWrite(pool, linked, {
      read: (request) =>
        Effect.sync(() => ({
          request,
          drawn: request.skills.map(({ name }) =>
            pendingSkill(request, { name, description: "", userInvocable: true }),
          ),
        })),
    }),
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
