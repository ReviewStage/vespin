import { COMPUTER_BOUNDS } from "@repo/features/machine-command-wire";
import { DateTime, Duration, Effect, Option, Schema } from "effect";
import type { StoreFailure } from "../core/query.js";
import { Redis, type RedisFailure } from "../core/redis.js";
import type { MemberDatabase } from "../core/scoped-db.js";

type IconEffect<A> = Effect.Effect<A, StoreFailure, Redis>;

export const MAC_APP_ICON_STANDING = {
  DRAWN: "drawn",
  MISSING: "missing",
  UNHEARD: "unheard",
} as const;

const ICONS_KEPT = Duration.days(30);

const ReadAtSchema = Schema.DateFromMillis;

const KeptIconSchema = Schema.Union([
  Schema.Struct({
    standing: Schema.Literal(MAC_APP_ICON_STANDING.DRAWN),
    iconPng: Schema.String.check(Schema.isMaxLength(COMPUTER_BOUNDS.MAX_ICON_CHARS)),
    readAt: ReadAtSchema,
  }),
  Schema.Struct({
    standing: Schema.Literals([MAC_APP_ICON_STANDING.MISSING, MAC_APP_ICON_STANDING.UNHEARD]),
    readAt: ReadAtSchema,
  }),
]);

export type KeptMacAppIcon = typeof KeptIconSchema.Type;

type MacAppIconToKeep = KeptMacAppIcon extends infer Kept
  ? Kept extends KeptMacAppIcon
    ? Omit<Kept, "readAt">
    : never
  : never;

const encodeIcon = Schema.encodeEffect(KeptIconSchema);

const decodeIcon = Schema.decodeUnknownEffect(KeptIconSchema);

const iconsKey = (userId: string) => `mac-app-icon:${userId}`;

const KEEP_UNLESS_MOVED = `
local kept = redis.call("HGET", KEYS[1], ARGV[1])
local readAt = kept and cjson.decode(kept).readAt or nil
if readAt ~= tonumber(ARGV[2]) then return 0 end
redis.call("HSET", KEYS[1], ARGV[1], ARGV[3])
redis.call("EXPIRE", KEYS[1], ARGV[4])
return 1
`;

const iconReadNow = (kept: MacAppIconToKeep) =>
  Effect.flatMap(DateTime.nowAsDate, (readAt) => encodeIcon({ ...kept, readAt }));

export function keepMacAppIcon(
  userId: string,
  app: string,
  kept: MacAppIconToKeep,
): IconEffect<void> {
  return Effect.gen(function* () {
    const { use } = yield* Redis;
    const icon = yield* iconReadNow(kept);
    const key = iconsKey(userId);

    yield* use((client) =>
      client
        .multi()
        .hset(key, { [app]: icon })
        .expire(key, Duration.toSeconds(ICONS_KEPT))
        .exec(),
    );
  });
}

export function keepMacAppIconUnlessMoved(
  userId: string,
  app: string,
  kept: MacAppIconToKeep,
  found: Date | undefined,
): IconEffect<void> {
  return Effect.gen(function* () {
    const { use } = yield* Redis;
    const icon = yield* iconReadNow(kept);

    yield* use((client) =>
      client.eval(
        KEEP_UNLESS_MOVED,
        [iconsKey(userId)],
        [app, found?.getTime() ?? "", JSON.stringify(icon), Duration.toSeconds(ICONS_KEPT)],
      ),
    );
  });
}

export function readMacAppIcon(
  userId: string,
  app: string,
): IconEffect<Option.Option<KeptMacAppIcon>> {
  return Effect.gen(function* () {
    const { use } = yield* Redis;
    const kept = yield* use((client) => client.hget(iconsKey(userId), app));

    return kept === null ? Option.none() : Option.some(yield* decodeIcon(kept));
  });
}

export function forgetMacAppIcons({
  userId,
}: MemberDatabase): Effect.Effect<void, RedisFailure, Redis> {
  return Redis.use(({ use }) => Effect.asVoid(use((client) => client.del(iconsKey(userId)))));
}
