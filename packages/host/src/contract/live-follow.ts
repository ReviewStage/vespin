import { type AnyContractProcedure, eventIterator, type } from "@orpc/contract";
import type { LiveRead } from "@repo/features/live-wire";
import { Schema as EffectSchema } from "effect";
import type { AppHostRead, HostReadSlice } from "../app-state.js";
import { actProcedure, exactInput } from "./base.js";
import { panelOnlyMeta } from "./declared-act.js";
import { type ACT_USE, PORT_ACT_KIND, type PORT_ACT_USE } from "./kinds.js";

export const HOLD = { WINDOW: "window", ACCOUNT: "account" } as const;

export type Hold = (typeof HOLD)[keyof typeof HOLD];

type ReadActName = {
  [Name in keyof typeof PORT_ACT_USE]: (typeof PORT_ACT_USE)[Name] extends typeof ACT_USE.READ
    ? Name
    : never;
}[keyof typeof PORT_ACT_USE];

type FollowedSlice = LiveRead & HostReadSlice;

export interface LiveReadEvent {
  readonly slice: FollowedSlice;
  readonly read: AppHostRead<unknown> | undefined;
}

interface LiveFollowSpecBase<Slice extends FollowedSlice, Also extends FollowedSlice> {
  readonly slice: Slice;
  readonly alsoTold?: readonly Also[];
  readonly refusal: string;
  readonly panelOnly: boolean;
}

interface RetrySpec<Retry extends ReadActName> {
  readonly retry: { readonly name: Retry; readonly refusal: string };
}

interface NoRetrySpec {
  readonly retry?: never;
}

interface AccountFollowSpec<Slice extends FollowedSlice, Also extends FollowedSlice>
  extends LiveFollowSpecBase<Slice, Also> {
  readonly hold: typeof HOLD.ACCOUNT;
  readonly key?: never;
}

interface WindowFollowSpec<Slice extends FollowedSlice, Key, KeyEncoded, Also extends FollowedSlice>
  extends LiveFollowSpecBase<Slice, Also> {
  readonly hold: typeof HOLD.WINDOW;
  readonly key: EffectSchema.Codec<Key, KeyEncoded>;
}

function refusing(refusal: string, panelOnly: boolean) {
  const refused = actProcedure(refusal);

  return panelOnly ? refused.meta(panelOnlyMeta(true)) : refused;
}

function followProcedureOf<Key, KeyEncoded>(
  refusal: string,
  panelOnly: boolean,
  key: EffectSchema.Codec<Key, KeyEncoded>,
) {
  return refusing(refusal, panelOnly)
    .input(exactInput(key))
    .output(eventIterator(type<LiveReadEvent>()));
}

function retryProcedureOf<Key, KeyEncoded>(
  refusal: string,
  panelOnly: boolean,
  key: EffectSchema.Codec<Key, KeyEncoded>,
) {
  return refusing(refusal, panelOnly).input(exactInput(key)).output(EffectSchema.Void);
}

export interface LiveFollowDeclaration<
  Slice extends FollowedSlice,
  Held extends Hold,
  Key,
  KeyEncoded,
  Retry extends ReadActName,
  Also extends FollowedSlice = never,
> {
  readonly slice: Slice;
  readonly told: readonly (Slice | Also)[];
  readonly hold: Held;
  readonly key: EffectSchema.Codec<Key, KeyEncoded>;
  readonly panelOnly: boolean;
  readonly retryName?: Retry;
  readonly procedure: ReturnType<typeof followProcedureOf<Key, KeyEncoded>>;
  readonly retryProcedure?: ReturnType<typeof retryProcedureOf<Key, KeyEncoded>>;
}

export interface AnyLiveFollowDeclaration {
  readonly slice: FollowedSlice;
  readonly told: readonly FollowedSlice[];
  readonly hold: Hold;
  readonly key: EffectSchema.Top;
  readonly panelOnly: boolean;
  readonly retryName?: ReadActName;
  readonly procedure: AnyContractProcedure;
  readonly retryProcedure?: AnyContractProcedure;
}

type LiveFollow<
  Name extends ReadActName,
  Declaration extends AnyLiveFollowDeclaration,
> = Declaration & {
  readonly name: Name;
  readonly kind: (typeof PORT_ACT_KIND)[Name];
  readonly retryKind?: (typeof PORT_ACT_KIND)[NonNullable<Declaration["retryName"]>];
};

export type AnyLiveFollow = LiveFollow<ReadActName, AnyLiveFollowDeclaration>;

export type FollowKey<Follow extends AnyLiveFollowDeclaration> = Follow["key"]["Type"];

type NamedFollows<
  Declarations extends { readonly [Name in ReadActName]?: AnyLiveFollowDeclaration },
> = {
  readonly [Name in keyof Declarations & ReadActName]: LiveFollow<
    Name,
    NonNullable<Declarations[Name]>
  >;
};

type FollowsContract<Follows extends Readonly<Record<string, AnyLiveFollow>>> = {
  readonly [Name in keyof Follows as Follows[Name]["kind"]]: Follows[Name]["procedure"];
} & {
  readonly [Name in keyof Follows as NonNullable<Follows[Name]["retryKind"]>]: NonNullable<
    Follows[Name]["retryProcedure"]
  >;
};

export function liveFollow<
  const Slice extends FollowedSlice,
  const Retry extends ReadActName,
  Key,
  KeyEncoded,
  const Also extends FollowedSlice = never,
>(
  spec: WindowFollowSpec<Slice, Key, KeyEncoded, Also> & RetrySpec<Retry>,
): LiveFollowDeclaration<Slice, typeof HOLD.WINDOW, Key, KeyEncoded, Retry, Also>;
export function liveFollow<
  const Slice extends FollowedSlice,
  Key,
  KeyEncoded,
  const Also extends FollowedSlice = never,
>(
  spec: WindowFollowSpec<Slice, Key, KeyEncoded, Also> & NoRetrySpec,
): LiveFollowDeclaration<Slice, typeof HOLD.WINDOW, Key, KeyEncoded, never, Also>;
export function liveFollow<
  const Slice extends FollowedSlice,
  const Retry extends ReadActName,
  const Also extends FollowedSlice = never,
>(
  spec: AccountFollowSpec<Slice, Also> & RetrySpec<Retry>,
): LiveFollowDeclaration<Slice, typeof HOLD.ACCOUNT, undefined, undefined, Retry, Also>;
export function liveFollow<
  const Slice extends FollowedSlice,
  const Also extends FollowedSlice = never,
>(
  spec: AccountFollowSpec<Slice, Also> & NoRetrySpec,
): LiveFollowDeclaration<Slice, typeof HOLD.ACCOUNT, undefined, undefined, never, Also>;
export function liveFollow<
  Slice extends FollowedSlice,
  Retry extends ReadActName,
  Key,
  KeyEncoded,
  Also extends FollowedSlice,
>(
  spec: (WindowFollowSpec<Slice, Key, KeyEncoded, Also> | AccountFollowSpec<Slice, Also>) &
    (RetrySpec<Retry> | NoRetrySpec),
): LiveFollowDeclaration<Slice, Hold, Key | undefined, KeyEncoded | undefined, Retry, Also> {
  const key: EffectSchema.Codec<Key | undefined, KeyEncoded | undefined> =
    spec.hold === HOLD.WINDOW ? spec.key : EffectSchema.Undefined;

  const declared = {
    slice: spec.slice,
    told: [spec.slice, ...(spec.alsoTold ?? [])],
    hold: spec.hold,
    key,
    panelOnly: spec.panelOnly,
    procedure: followProcedureOf(spec.refusal, spec.panelOnly, key),
  };

  return spec.retry === undefined
    ? declared
    : {
        ...declared,
        retryName: spec.retry.name,
        retryProcedure: retryProcedureOf(spec.retry.refusal, spec.panelOnly, key),
      };
}

export function liveFollows<
  const Declarations extends { readonly [Name in ReadActName]?: AnyLiveFollowDeclaration },
>(declarations: Declarations): NamedFollows<Declarations> {
  const named: Record<string, AnyLiveFollow> = {};

  for (const [name, declaration] of Object.entries(declarations)) {
    // SAFETY: the declarations' keys are read act names, by their type.
    const key = name as ReadActName;
    const { retryName } = declaration;
    named[name] = {
      ...declaration,
      name: key,
      kind: PORT_ACT_KIND[key],
      ...(retryName === undefined ? undefined : { retryKind: PORT_ACT_KIND[retryName] }),
    };
  }

  // SAFETY: the loop above named every declaration under its own key.
  return named as NamedFollows<Declarations>;
}

export function isLiveFollow<Act extends object>(act: Act): act is Act & AnyLiveFollow {
  return "slice" in act;
}

export function followsContractOf<const Follows extends Readonly<Record<string, AnyLiveFollow>>>(
  follows: Follows,
): FollowsContract<Follows> {
  const procedures = Object.fromEntries(
    Object.values(follows).flatMap((follow) =>
      follow.retryKind === undefined
        ? [[follow.kind, follow.procedure]]
        : [
            [follow.kind, follow.procedure],
            [follow.retryKind, follow.retryProcedure],
          ],
    ),
  );

  // SAFETY: each procedure is keyed by its own follow's kind, or its Try again's, as the type maps them.
  return procedures as FollowsContract<Follows>;
}
