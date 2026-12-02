import { ADMIN_PAGE_PATH } from "@repo/features/admin-wire";
import type { CodeLines } from "@repo/features/tasks-view";
import { Effect } from "effect";
import { isWebAddress } from "../acts.js";
import { TASKS_ACT_KIND, TASKS_ACTS } from "../contract/index.js";
import type { HostActTable } from "../host-acts.js";
import { actPort, refuseUnlessPanel } from "./base.js";
import { declaredAnswer } from "./declared-acts.js";

export interface TasksProceduresDependencies {
  acts: Pick<HostActTable<typeof TASKS_ACTS>, "GITHUB_CONNECT">;
  colorCode: (language: string, code: string) => Effect.Effect<CodeLines>;
  openExternal: (url: string) => Promise<void>;
  serviceBaseUrl: string;
}

function isServicePage(url: string, serviceBaseUrl: string): boolean {
  return URL.canParse(url) && new URL(url).origin === new URL(serviceBaseUrl).origin;
}

function adminPage(serviceBaseUrl: string): string | undefined {
  if (!URL.canParse(ADMIN_PAGE_PATH, serviceBaseUrl)) return undefined;
  const page = new URL(ADMIN_PAGE_PATH, serviceBaseUrl).href;

  return isWebAddress(page) && isServicePage(page, serviceBaseUrl) ? page : undefined;
}

export function tasksProcedures(dependencies: TasksProceduresDependencies) {
  const { acts, openExternal } = dependencies;

  return {
    [TASKS_ACT_KIND.GITHUB_OPEN]: actPort[TASKS_ACT_KIND.GITHUB_OPEN].effect(function* ({
      input,
      context,
      errors,
    }) {
      yield* refuseUnlessPanel(context.actor, () => errors.REFUSED());
      yield* Effect.tryPromise({
        try: () => openExternal(input.url),
        catch: () => errors.REFUSED(),
      });
    }),
    [TASKS_ACT_KIND.WEB_OPEN]: actPort[TASKS_ACT_KIND.WEB_OPEN].effect(function* ({
      input,
      context,
      errors,
    }) {
      yield* refuseUnlessPanel(context.actor, () => errors.REFUSED());
      yield* Effect.tryPromise({
        try: () => openExternal(input.url),
        catch: () => errors.REFUSED(),
      });
    }),
    [TASKS_ACT_KIND.GITHUB_CONNECT]: actPort[TASKS_ACT_KIND.GITHUB_CONNECT].effect(function* ({
      errors,
    }) {
      const page = yield* declaredAnswer(TASKS_ACTS.GITHUB_CONNECT, acts.GITHUB_CONNECT, undefined);

      if (!("url" in page) || !isServicePage(page.url, dependencies.serviceBaseUrl)) {
        return yield* Effect.fail(errors.REFUSED());
      }

      const { url } = page;
      yield* Effect.tryPromise({ try: () => openExternal(url), catch: () => errors.REFUSED() });
    }),
    [TASKS_ACT_KIND.ADMIN_OPEN]: actPort[TASKS_ACT_KIND.ADMIN_OPEN].effect(function* ({
      context,
      errors,
    }) {
      yield* refuseUnlessPanel(context.actor, () => errors.REFUSED());
      const url = adminPage(dependencies.serviceBaseUrl);

      if (url === undefined) return yield* Effect.fail(errors.REFUSED());
      yield* Effect.tryPromise({ try: () => openExternal(url), catch: () => errors.REFUSED() });
    }),
    [TASKS_ACT_KIND.TASKS_COLOR_CODE]: actPort[TASKS_ACT_KIND.TASKS_COLOR_CODE].effect(function* ({
      input,
      context,
      errors,
    }) {
      yield* refuseUnlessPanel(context.actor, () => errors.REFUSED());

      return yield* dependencies.colorCode(input.language, input.code);
    }),
  };
}
