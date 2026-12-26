import { randomUUID } from "node:crypto";
import { argv } from "node:process";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { ConfigProvider, Console, Data, Duration, Effect, Redacted, Schedule } from "effect";
import {
  cloudSandboxEntries,
  NATIVE_PERCENT_CONFIG,
} from "../src/provider/cloud-sandbox-entries.js";
import { sandboxRegistry } from "../src/registry.js";
import { type OpenedSandbox, SANDBOX_ROUTED_PORT, SANDBOX_STATUS } from "../src/vocabulary.js";

const SETTING_OF = new Map<string, string>([
  [SANDBOX_PROVIDER.VERCEL, NATIVE_PERCENT_CONFIG.VERCEL],
  [SANDBOX_PROVIDER.INSTABOX, NATIVE_PERCENT_CONFIG.INSTABOX],
]);

const ROUNDS = 3;

const LIFETIME = Duration.minutes(10);

const FILE = {
  path: "/tmp/native-smoke/bytes",
  contents: new Uint8Array([0, 255, 10, 13, 128, 65]),
  mode: 0o640,
};

const SERVED = "native smoke";

const SERVER = `require("http").createServer((_, answer) => answer.end("${SERVED}")).listen(${SANDBOX_ROUTED_PORT}, "0.0.0.0")`;

class SmokeFailed extends Data.TaggedError("SmokeFailed")<{ readonly message: string }> {}

const checked = (said: string, holds: boolean, saw = String(holds)) =>
  holds
    ? Console.log(`ok    ${said}`)
    : Effect.fail(new SmokeFailed({ message: `${said}: saw ${saw}` }));

const timed = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.timed(effect), ([took, value]) => ({
    value,
    ms: Math.round(Duration.toMillis(took)),
  }));

const placeOf = ({ name, running }: OpenedSandbox) => ({ name, running });

const smoke = Effect.gen(function* () {
  const provider = argv[2] ?? "";
  const setting = SETTING_OF.get(provider);

  if (setting === undefined) {
    return yield* new SmokeFailed({
      message: `name a provider: ${[...SETTING_OF.keys()].join(" or ")}`,
    });
  }

  const servedAt = (percent: string) =>
    Effect.gen(function* () {
      const entries = yield* cloudSandboxEntries.pipe(
        Effect.provideService(
          ConfigProvider.ConfigProvider,
          ConfigProvider.orElse(
            ConfigProvider.fromUnknown({ [setting]: percent }),
            ConfigProvider.fromEnv(),
          ),
        ),
      );

      const entry = entries.find(({ key }) => key === provider);

      if (entry === undefined) {
        return yield* new SmokeFailed({ message: `${provider} has no credential here` });
      }

      const registry = yield* sandboxRegistry(entries, {
        deploymentDefault: entry.key,
        unextendedCap: LIFETIME,
      });

      return yield* registry.cloud(entry.key);
    });

  const wrapped = yield* servedAt("0");
  const native = yield* servedAt("100");

  const ask = () => ({
    label: `native-smoke-${randomUUID()}`,
    from: { blank: true } as const,
    tags: {},
    env: { FROM_CREATE: "created" },
    lifetime: LIFETIME,
  });

  const madeBy = (service: typeof native) =>
    Effect.acquireRelease(service.create(ask()), ({ name }) =>
      native
        .delete(name)
        .pipe(
          Effect.catch((failure) =>
            Console.error(`left behind: ${name} (${failure._tag}), delete it by hand`),
          ),
        ),
    );

  yield* Effect.scoped(
    Effect.gen(function* () {
      const made = yield* madeBy(wrapped);
      const found = yield* native.get(made.name);

      yield* checked(
        "native finds the sandbox ComputeSDK made, running the same",
        found?.running === made.running,
        `${made.running} then ${found?.running}`,
      );

      const place = placeOf(made);

      const ran = yield* native.run(place, {
        command: "sh",
        args: ["-c", 'printf "$FROM_CREATE"; printf err >&2; exit 3'],
      });

      yield* checked(
        "native runs a command and reads its output and exit",
        ran.exitCode === 3 && ran.stdout === "created" && ran.stderr === "err",
        JSON.stringify(ran),
      );

      const absent = yield* native.run(place, { command: "no-such-program", args: [] });
      yield* checked(
        "a missing program exits 127",
        absent.exitCode === 127,
        String(absent.exitCode),
      );

      const ownedAs = (path: string) =>
        native.run(place, { command: "stat", args: ["-c", "%a %U", path] });

      yield* native.writeFiles(place, [FILE]);
      const nativeFile = yield* ownedAs(FILE.path);
      const wrappedPath = `${FILE.path}-wrapped`;
      yield* wrapped.writeFiles(place, [{ ...FILE, path: wrappedPath }]);
      const wrappedFile = yield* ownedAs(wrappedPath);
      yield* checked(
        "a file has the mode and owner ComputeSDK gives it",
        nativeFile.exitCode === 0 && nativeFile.stdout === wrappedFile.stdout,
        `${nativeFile.stdout} beside ${wrappedFile.stdout}`,
      );

      yield* native.start(place, { command: "node", args: ["-e", SERVER], sudo: false });
      const route = yield* native.route(place, SANDBOX_ROUTED_PORT);

      const body = yield* Effect.tryPromise(async () => {
        const answer = await fetch(route.url, {
          headers:
            route.token === undefined
              ? {}
              : { authorization: `Bearer ${Redacted.value(route.token)}` },
          signal: AbortSignal.timeout(5000),
        });

        const text = await answer.text();

        if (text !== SERVED) throw new Error(`the port answered ${answer.status}`);

        return text;
      }).pipe(Effect.retry({ times: 10, schedule: Schedule.spaced("1 second") }));

      yield* checked("a port opened natively reaches the server in the sandbox", body === SERVED);

      yield* native.pause(place);
      const stopped = yield* native.get(made.name);
      yield* checked(
        "a sandbox stopped natively reads as stopped",
        stopped?.status === SANDBOX_STATUS.STOPPED,
        stopped?.status,
      );

      const woken = yield* native.getOrCreate({ ...ask(), id: made.name });
      yield* checked(
        "it wakes natively as the same sandbox",
        !woken.created && woken.sandbox.name === made.name,
      );
      const kept = yield* native.readFile(placeOf(woken.sandbox), FILE.path, 1024);
      yield* checked(
        "its file is still there",
        kept !== undefined && Buffer.from(kept).equals(Buffer.from(FILE.contents)),
      );

      yield* native.delete(made.name);
      yield* checked(
        "a sandbox destroyed natively is gone from ComputeSDK too",
        (yield* wrapped.get(made.name)) === undefined,
      );
    }),
  );

  const timesOf = (service: typeof native) =>
    Effect.scoped(
      Effect.gen(function* () {
        const cold = yield* timed(madeBy(service));
        yield* service.pause(placeOf(cold.value));
        const warm = yield* timed(service.getOrCreate({ ...ask(), id: cold.value.name }));

        if (warm.value.created) return yield* new SmokeFailed({ message: "a wake made another" });

        return { coldMs: cold.ms, warmMs: warm.ms };
      }),
    );

  for (let round = 1; round <= ROUNDS; round += 1) {
    yield* Console.log(`times ${round} computesdk ${JSON.stringify(yield* timesOf(wrapped))}`);
    yield* Console.log(`times ${round} native     ${JSON.stringify(yield* timesOf(native))}`);
  }
});

await Effect.runPromise(smoke);
