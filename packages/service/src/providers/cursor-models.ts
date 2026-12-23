import type { CursorModelSelection } from "@repo/agent-runner/protocol";
import type { DatabaseServices } from "@repo/database/core/query";
import { PROVIDER_KEY_UNREADABLE } from "@repo/database/models/provider-key-seal";
import { CONTEXT_WINDOW, type ContextWindow } from "@repo/features/agent-wire";
import { modelIdAtSpeed } from "@repo/features/model-effort";
import { MODEL_PROVIDER, MODEL_SPEED, NO_EFFORT } from "@repo/features/models-wire";
import { PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import {
  Cache,
  Clock,
  Context,
  Data,
  Duration,
  Effect,
  Exit,
  Layer,
  Option,
  Predicate,
  type Redacted,
  Schema,
} from "effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import { ownApiKeyOf } from "../accounts/own-api-key.js";
import { HostedEnvironment } from "../environment.js";
import { afterResponse } from "../http/after-response.js";
import { logStoreFailure } from "../http/store-failure.js";
import { type OfferedModel, providerModelOf } from "./model-catalog.js";

const CURSOR_MODELS_URL = "https://api.cursor.com/v1/models";

const CURSOR_MODELS_TTL = Duration.minutes(10);

const CURSOR_MODELS_REFRESH_GRACE = Duration.minutes(1);

const CURSOR_KEY_REFUSED_STATUSES: readonly number[] = [401, 403];

export const CURSOR_PLAN_REQUIRED = "plan_required";

const CURSOR_MODELS_KEPT = 1_000;

const CURSOR_MODELS_TIMEOUT = Duration.seconds(5);

const CURSOR_PARAMETER = {
  EFFORT: "effort",
  REASONING_EFFORT: "reasoning_effort",
  REASONING: "reasoning",
  FAST: "fast",
  CONTEXT: "context",
} as const;

const EFFORT_PARAMETERS: readonly string[] = [
  CURSOR_PARAMETER.EFFORT,
  CURSOR_PARAMETER.REASONING_EFFORT,
  CURSOR_PARAMETER.REASONING,
];

const FAST_ON = "true";

const CURSOR_AUTO = { CURSOR_ID: "default", SLUG: "auto" } as const;

const TOKEN_SUFFIX = { k: 1_000, m: 1_000_000 } as const;

const CONTEXT_VALUE = /^(\d+(?:\.\d+)?)([km])$/u;

interface CursorParameterValue {
  readonly id: string;
  readonly value: string;
}

export interface CursorModel {
  readonly catalogId: string;
  readonly cursorId: string;
  readonly name: string;
  readonly effort: { readonly parameter: string; readonly values: readonly string[] } | undefined;
  readonly fast: boolean;
  readonly pinned: readonly CursorParameterValue[];
  readonly windows: { readonly standard?: CursorWindows; readonly fast?: CursorWindows };
  readonly maxModeOnly: readonly (readonly CursorParameterValue[])[];
  readonly outsideMaxMode: readonly (readonly CursorParameterValue[])[];
}

interface CursorWindows {
  readonly standardTokens: number;
  readonly longTokens: number;
  readonly longContext: string;
}

const PINNED_CURSOR_MODELS: readonly CursorModel[] = [
  {
    catalogId: "cursor/composer-2.5",
    cursorId: "composer-2.5",
    name: "Composer 2.5",
    effort: undefined,
    fast: true,
    pinned: [],
    windows: {},
    maxModeOnly: [],
    outsideMaxMode: [],
  },
  {
    catalogId: "cursor/auto",
    cursorId: CURSOR_AUTO.CURSOR_ID,
    name: "Auto",
    effort: undefined,
    fast: false,
    pinned: [],
    windows: {},
    maxModeOnly: [],
    outsideMaxMode: [],
  },
  {
    catalogId: "cursor/grok-4.7",
    cursorId: "grok-4.7",
    name: "Grok 4.7",
    effort: {
      parameter: CURSOR_PARAMETER.REASONING_EFFORT,
      values: ["low", "medium", "high", "xhigh"],
    },
    fast: true,
    pinned: [{ id: CURSOR_PARAMETER.CONTEXT, value: "256k" }],
    windows: {},
    maxModeOnly: [],
    outsideMaxMode: [],
  },
];

const ParameterValueSchema = Schema.Struct({ id: Schema.String, value: Schema.String });

const CursorListItemSchema = Schema.Struct({
  id: Schema.String,
  displayName: Schema.optionalKey(Schema.String),
  parameters: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        id: Schema.String,
        values: Schema.Array(Schema.Struct({ value: Schema.String })),
      }),
    ),
  ),
  variants: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        params: Schema.Array(ParameterValueSchema),
        isDefault: Schema.optionalKey(Schema.Boolean),
        isMaxMode: Schema.optionalKey(Schema.Boolean),
      }),
    ),
  ),
});

type CursorListItem = typeof CursorListItemSchema.Type;

type CursorVariant = NonNullable<CursorListItem["variants"]>[number];

const CursorListSchema = Schema.Struct({ items: Schema.Array(Schema.Unknown) });

const readListItem = Schema.decodeUnknownOption(CursorListItemSchema);

function otherParams(variant: CursorVariant | undefined): readonly CursorParameterValue[] {
  return (variant?.params ?? []).filter(
    (param) => !EFFORT_PARAMETERS.includes(param.id) && param.id !== CURSOR_PARAMETER.FAST,
  );
}

function pinnedSpeed(variant: CursorVariant | undefined, offeredFast: boolean) {
  if (offeredFast) return [];

  return (variant?.params ?? []).filter((param) => param.id === CURSOR_PARAMETER.FAST);
}

function runsFast(variants: readonly CursorVariant[]): boolean {
  return variants.some((variant) =>
    variant.params.some((param) => param.id === CURSOR_PARAMETER.FAST && param.value === FAST_ON),
  );
}

function contextOf(variant: CursorVariant | undefined): string | undefined {
  return variant?.params.find((param) => param.id === CURSOR_PARAMETER.CONTEXT)?.value;
}

function tokensOf(value: string | undefined): number | undefined {
  const match = value === undefined ? null : CONTEXT_VALUE.exec(value.toLowerCase());

  if (match?.[1] === undefined) return undefined;
  const scale = match[2] === "m" ? TOKEN_SUFFIX.m : TOKEN_SUFFIX.k;

  return Math.round(Number(match[1]) * scale);
}

function windowsOf(
  base: CursorVariant | undefined,
  variants: readonly CursorVariant[],
): CursorWindows | undefined {
  const standardTokens = tokensOf(contextOf(base));

  if (standardTokens === undefined) return undefined;
  let windows: CursorWindows | undefined;

  for (const variant of variants) {
    const longContext = contextOf(variant);
    const longTokens = tokensOf(longContext);

    if (longContext === undefined || longTokens === undefined || longTokens <= standardTokens) {
      continue;
    }

    if (windows === undefined || longTokens > windows.longTokens) {
      windows = { standardTokens, longTokens, longContext };
    }
  }

  return windows;
}

function variantsAt(variants: readonly CursorVariant[], fast: boolean): readonly CursorVariant[] {
  return variants.filter((variant) => {
    const speed = variant.params.find((param) => param.id === CURSOR_PARAMETER.FAST)?.value;

    return speed === undefined || (speed === FAST_ON) === fast;
  });
}

function windowsAtSpeeds(
  base: CursorVariant | undefined,
  variants: readonly CursorVariant[],
): CursorModel["windows"] {
  const standard = windowsOf(base, variantsAt(variants, false));
  const fast = windowsOf(base, variantsAt(variants, true));

  return {
    ...(standard === undefined ? undefined : { standard }),
    ...(fast === undefined ? undefined : { fast }),
  };
}

function matchedParams(variant: CursorVariant): readonly CursorParameterValue[] {
  return variant.params.filter((param) => !EFFORT_PARAMETERS.includes(param.id));
}

function offeredOf(item: CursorListItem): readonly CursorModel[] {
  const slug = item.id === CURSOR_AUTO.CURSOR_ID ? CURSOR_AUTO.SLUG : item.id;
  const effortParameter = item.parameters?.find((param) => EFFORT_PARAMETERS.includes(param.id));

  const effort =
    effortParameter === undefined || effortParameter.values.length === 0
      ? undefined
      : {
          parameter: effortParameter.id,
          values: effortParameter.values.map((each) => each.value),
        };

  const variants = item.variants ?? [];
  const standard = variants.filter((variant) => variant.isMaxMode !== true);
  const maxOnly = variants.filter((variant) => variant.isMaxMode === true);
  const base = standard.find((variant) => variant.isDefault === true) ?? standard[0];

  if (base === undefined && variants.length > 0) return [];

  const fast =
    variants.length === 0
      ? (item.parameters?.some(
          (param) =>
            param.id === CURSOR_PARAMETER.FAST &&
            param.values.some((each) => each.value === FAST_ON),
        ) ?? false)
      : runsFast(variants);

  return [
    {
      catalogId: `${MODEL_PROVIDER.CURSOR}/${slug}`,
      cursorId: item.id,
      name: item.displayName ?? item.id,
      effort,
      fast,
      pinned: [...otherParams(base), ...pinnedSpeed(base, fast)],
      windows: windowsAtSpeeds(base, variants),
      maxModeOnly: maxOnly.map(matchedParams),
      outsideMaxMode: standard.map(matchedParams),
    },
  ];
}

function cursorModelsOf(items: readonly unknown[]): readonly CursorModel[] {
  const taken = new Set<string>();
  const named = new Set<string>();

  return items
    .flatMap((item) => Option.toArray(readListItem(item)))
    .flatMap(offeredOf)
    .flatMap((model) => {
      if (taken.has(model.catalogId)) return [];
      taken.add(model.catalogId);

      const name = named.has(model.name) ? `${model.name} (${model.cursorId})` : model.name;
      named.add(model.name);

      return [{ ...model, name }];
    });
}

export interface CursorModelReader {
  readonly forAccount: (
    userId: string,
    workspaceId: string,
  ) => Effect.Effect<readonly CursorModel[], never, DatabaseServices>;
}

export const CursorModelCatalog = Context.Reference<CursorModelReader>("CursorModelCatalog", {
  defaultValue: () => ({ forAccount: () => Effect.succeed(PINNED_CURSOR_MODELS) }),
});

function failureKind(failure: { readonly _tag: string }): string {
  const response = Predicate.hasProperty(failure, "response") ? failure.response : undefined;
  const status = Predicate.hasProperty(response, "status") ? ` ${String(response.status)}` : "";

  return `${failure._tag}${status}`;
}

const CURSOR_READ = { LIST: "list", REFUSED: "refused", UNAVAILABLE: "unavailable" } as const;

type CursorRead =
  | { readonly kind: typeof CURSOR_READ.LIST; readonly models: readonly CursorModel[] }
  | { readonly kind: typeof CURSOR_READ.REFUSED | typeof CURSOR_READ.UNAVAILABLE };

const KEY_REFUSED: CursorRead = { kind: CURSOR_READ.REFUSED };
const LIST_UNAVAILABLE: CursorRead = { kind: CURSOR_READ.UNAVAILABLE };

function keyRefused(failure: { readonly _tag: string }): boolean {
  const response = Predicate.hasProperty(failure, "response") ? failure.response : undefined;
  const status = Predicate.hasProperty(response, "status") ? response.status : undefined;

  return CURSOR_KEY_REFUSED_STATUSES.some((refused) => refused === status);
}

const CursorRefusalSchema = Schema.Struct({ error: Schema.Struct({ code: Schema.String }) });

function cursorModelsRequest(key: Redacted.Redacted) {
  return HttpClientRequest.get(CURSOR_MODELS_URL).pipe(
    HttpClientRequest.acceptJson,
    HttpClientRequest.bearerToken(key),
  );
}

export const cursorPlanRequired = /* @__PURE__ */ Effect.fnUntraced(function* (
  key: Redacted.Redacted,
): Effect.fn.Return<boolean, never, HttpClient.HttpClient> {
  const client = yield* HttpClient.HttpClient;

  return yield* client.execute(cursorModelsRequest(key)).pipe(
    Effect.flatMap(HttpClientResponse.schemaBodyJson(CursorRefusalSchema)),
    Effect.scoped,
    Effect.timeout(CURSOR_MODELS_TIMEOUT),
    Effect.map(({ error }) => error.code === CURSOR_PLAN_REQUIRED),
    Effect.orElseSucceed(() => false),
  );
});

const readCursorList = Effect.fnUntraced(function* (
  client: HttpClient.HttpClient,
  key: Redacted.Redacted,
) {
  return yield* client.execute(cursorModelsRequest(key)).pipe(
    Effect.flatMap(HttpClientResponse.filterStatusOk),
    Effect.flatMap(HttpClientResponse.schemaBodyJson(CursorListSchema)),
    Effect.scoped,
    Effect.timeout(CURSOR_MODELS_TIMEOUT),
    Effect.map((answer): CursorRead => {
      const models = cursorModelsOf(answer.items);

      return models.length === 0 ? LIST_UNAVAILABLE : { kind: CURSOR_READ.LIST, models };
    }),
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(`Cursor's model list could not be read: ${failureKind(failure)}`),
        keyRefused(failure) ? KEY_REFUSED : LIST_UNAVAILABLE,
      ),
    ),
  );
});

class KeptListKey extends Data.Class<{
  readonly userId: string;
  readonly workspaceId: string;
}> {}

interface KeptList {
  readonly until: number;
  readonly models: readonly CursorModel[];
}

export const cursorModelCatalogLayer = Layer.effect(
  CursorModelCatalog,
  Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient;
    const environment = yield* HostedEnvironment;

    const kept = yield* Cache.makeWith(
      (_key: KeptListKey): Effect.Effect<Option.Option<KeptList>> => Effect.succeedNone,
      {
        capacity: CURSOR_MODELS_KEPT,
        timeToLive: (exit) =>
          Exit.isSuccess(exit) && Option.isSome(exit.value) ? Duration.infinity : Duration.zero,
      },
    );

    const readAndKeep = Effect.fnUntraced(function* (owner: KeptListKey) {
      const key = yield* ownApiKeyOf(
        owner.userId,
        owner.workspaceId,
        PROVIDER_KEY_PROVIDER.CURSOR,
        environment,
      ).pipe(
        Effect.tapError(logStoreFailure),
        Effect.catch(() => Effect.succeed(undefined)),
      );

      if (key === undefined || key === PROVIDER_KEY_UNREADABLE) {
        yield* Cache.invalidate(kept, owner);

        return Option.none<readonly CursorModel[]>();
      }

      const read = yield* readCursorList(client, key);

      if (read.kind === CURSOR_READ.REFUSED) yield* Cache.invalidate(kept, owner);

      if (read.kind !== CURSOR_READ.LIST) return Option.none<readonly CursorModel[]>();
      const now = yield* Clock.currentTimeMillis;

      yield* Cache.set(
        kept,
        owner,
        Option.some({ until: now + Duration.toMillis(CURSOR_MODELS_TTL), models: read.models }),
      );

      return Option.some(read.models);
    });

    const forAccount = Effect.fnUntraced(function* (userId: string, workspaceId: string) {
      const owner = new KeptListKey({ userId, workspaceId });
      const now = yield* Clock.currentTimeMillis;
      const standing = Option.flatten(yield* Cache.getOption(kept, owner));

      if (Option.isNone(standing)) {
        return Option.getOrElse(yield* readAndKeep(owner), () => PINNED_CURSOR_MODELS);
      }

      if (standing.value.until > now) return standing.value.models;

      yield* Cache.set(
        kept,
        owner,
        Option.some({
          until: now + Duration.toMillis(CURSOR_MODELS_REFRESH_GRACE),
          models: standing.value.models,
        }),
      );

      yield* afterResponse("Cursor's model list refresh", readAndKeep(owner));

      return standing.value.models;
    });

    return { forAccount } satisfies CursorModelReader;
  }),
);

function offeredWindows(model: CursorModel, windows: CursorWindows | undefined) {
  if (windows !== undefined) {
    return {
      contextWindows: { standardTokens: windows.standardTokens, longTokens: windows.longTokens },
      contextWindow: windows.longTokens,
    };
  }

  const one = tokensOf(model.pinned.find((param) => param.id === CURSOR_PARAMETER.CONTEXT)?.value);

  return one === undefined ? undefined : { contextWindow: one };
}

function catalogEntriesOf(model: CursorModel): readonly OfferedModel[] {
  const own: OfferedModel = {
    id: model.catalogId,
    name: model.name,
    provider: MODEL_PROVIDER.CURSOR,
    efforts: model.effort?.values ?? [NO_EFFORT],
  };

  const standard = { ...own, ...offeredWindows(model, model.windows.standard) };

  if (!model.fast) return [standard];

  return [
    standard,
    {
      ...own,
      id: modelIdAtSpeed(model.catalogId, MODEL_SPEED.FAST),
      name: `${model.name} (Fast)`,
      ...offeredWindows(model, model.windows.fast),
    },
  ];
}

export function withCursorModels(
  models: readonly OfferedModel[],
  cursorModels: readonly CursorModel[],
): readonly OfferedModel[] {
  return [...models, ...cursorModels.flatMap(catalogEntriesOf)];
}

function cursorModelAt(
  cursorModels: readonly CursorModel[],
  catalogId: string,
): { readonly model: CursorModel; readonly fast: boolean } | undefined {
  for (const model of cursorModels) {
    if (model.catalogId === catalogId) return { model, fast: false };

    if (model.fast && modelIdAtSpeed(model.catalogId, MODEL_SPEED.FAST) === catalogId) {
      return { model, fast: true };
    }
  }

  return undefined;
}

function matches(
  variant: readonly CursorParameterValue[],
  chosen: readonly CursorParameterValue[],
): boolean {
  return variant.every((param) =>
    chosen.some((each) => each.id === param.id && each.value === param.value),
  );
}

function unlistedSelectionOf(catalogId: string): CursorModelSelection | undefined {
  const model = providerModelOf(catalogId);

  if (model?.provider !== MODEL_PROVIDER.CURSOR) return undefined;
  const id = model.modelId === CURSOR_AUTO.SLUG ? CURSOR_AUTO.CURSOR_ID : model.modelId;

  if (model.speed !== MODEL_SPEED.FAST) return { id };

  return { id, params: [{ id: CURSOR_PARAMETER.FAST, value: FAST_ON }] };
}

export function cursorModelSelectionOf(
  cursorModels: readonly CursorModel[],
  catalogId: string,
  effort: string,
  contextWindow?: ContextWindow,
): CursorModelSelection | undefined {
  const found = cursorModelAt(cursorModels, catalogId);

  if (found === undefined) return unlistedSelectionOf(catalogId);
  const { model } = found;
  const windows = found.fast ? model.windows.fast : model.windows.standard;
  const longContext = contextWindow === CONTEXT_WINDOW.STANDARD ? undefined : windows?.longContext;

  const pinned = model.pinned.map((param) =>
    longContext !== undefined && param.id === CURSOR_PARAMETER.CONTEXT
      ? { ...param, value: longContext }
      : param,
  );

  const effortParam =
    model.effort?.values.includes(effort) === true
      ? [{ id: model.effort.parameter, value: effort }]
      : [];

  const fastParam = model.fast ? [{ id: CURSOR_PARAMETER.FAST, value: String(found.fast) }] : [];
  const params = [...pinned, ...effortParam, ...fastParam];

  const maxMode =
    model.maxModeOnly.some((variant) => matches(variant, params)) &&
    !model.outsideMaxMode.some((variant) => matches(variant, params));

  return {
    id: model.cursorId,
    ...(params.length === 0 ? undefined : { params }),
    ...(maxMode ? { maxMode: true } : undefined),
  };
}
