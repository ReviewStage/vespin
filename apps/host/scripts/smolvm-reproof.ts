import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { createServer, isIP } from "node:net";
import { homedir, networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { NodeSink, NodeStream } from "@effect/platform-node";
import { SMOLVM_VERSION } from "@repo/agent-runner/pins";
import {
  DARWIN_HOST,
  type GatewayDecider,
  gatewayDecider,
  HOST_VM_DISK,
  HOST_VM_EGRESS_RULES,
  HOST_VM_GUEST_GATEWAY,
  HOST_VM_GUEST_SUBNET,
} from "@repo/device/daemon";
import {
  SMOLVM_ACTED,
  SMOLVM_EGRESS_ACTION,
  SMOLVM_EXEC_STATE,
  SMOLVM_MACHINE_STATE,
  SMOLVM_RESUMED,
  SMOLVM_STREAM,
  type SmolvmGeneratedApi,
  type SmolvmMachine,
  smolvmCreate,
  smolvmExec,
  smolvmExecSessionKill,
  smolvmExecSessionRead,
  smolvmExecSessionStart,
  smolvmExecSessions,
  smolvmGenerated,
  smolvmHealth,
  smolvmMachine,
  smolvmMachineNames,
  smolvmPause,
  smolvmResume,
  smolvmStart,
  smolvmStop,
} from "@repo/device/smolvm";
import { SANDBOX_IMAGE_REPOSITORY } from "@repo/features/sandbox-request-wire";
import { SANDBOX_SIZE } from "@repo/features/sandbox-size";
import { Cause, Duration, Effect, Exit, Predicate, Result, Schema, Scope, Stream } from "effect";
import { HttpClientRequest } from "effect/http";

const SMOLVM_STATE = {
  FOLDER: "smolvm",
  SOCKET: ["run", "serve.sock"],
  SEED_BUILDER_PREFIX: "image-seed-",
} as const;

const SMOLVM_READ = {
  HEALTH: "GET /health",
  MACHINES: "GET /api/v1/machines",
  MACHINE: "GET /api/v1/machines/{name}",
  METRICS: "GET /api/v1/machines/{name}/metrics",
  EGRESS_EVENTS: "GET /api/v1/machines/{name}/egress-events",
  STOP: "POST /api/v1/machines/{name}/stop",
  START: "POST /api/v1/machines/{name}/start",
  RESUME: "POST /api/v1/machines/{name}/resume",
  BRANCH: "POST /api/v1/machines/{name}/branches",
  RESTORE: "PUT /api/v1/machines/{name}/checkpoint",
  EXEC_SESSION: "GET /api/v1/machines/{id}/execs/{exec}",
  EXEC_SESSION_START: "POST /api/v1/machines/{id}/execs",
} as const;

const SMOLVM_CITED = `smolVM v${SMOLVM_VERSION}`;

const cited = (read: (typeof SMOLVM_READ)[keyof typeof SMOLVM_READ]) => `${read}, ${SMOLVM_CITED}`;

const BASELINE_POINT = "0";

const OUTSIDE_STORES = [
  ["Library", "Caches", "smolvm"],
  ["Library", "Application Support", "smolvm"],
  [".smolvm"],
  [".cache", "smolvm"],
  [".local", "share", "smolvm"],
] as const;

const HOST_IMAGE_PIN = join(
  import.meta.dirname,
  "..",
  "..",
  "web",
  "agent-image",
  "host-image.json",
);

const UNPUBLISHED_DIGEST = /@sha256:0{64}$/u;

const MIB_A_GIB = 1024;

const VM_SIZE = {
  CPUS: SANDBOX_SIZE.VCPUS,
  MEMORY_MB: SANDBOX_SIZE.VCPUS * SANDBOX_SIZE.MEMORY_GB_PER_VCPU * MIB_A_GIB,
} as const;

const NAME_PREFIX = "reproof";

const QUIET_SESSION = "non-interactive exec session survives pause";

const HTTP = { OK: 200, NOT_FOUND: 404, CONFLICT: 409 } as const;

const OUTCOME = { PASS: "PASS", FAIL: "FAIL", INFO: "INFO" } as const;

type Outcome = (typeof OUTCOME)[keyof typeof OUTCOME];

const WAIT = {
  EXEC_SECONDS: 30,
  FIRST_EXEC_SECONDS: 5,
  PROBE_SECONDS: 5,
  SESSION_SECONDS: 10,
  SESSION_PID_MS: 15_000,
  COUNTER_SECONDS: 5,
  ARCHIVE_MS: 5 * 60_000,
  ARCHIVE_EVERY_MS: 5_000,
} as const;

const DEADLINE = {
  RUN_MS: 60 * 60_000,
  CLEANUP_MS: 60_000,
  READ_MS: 2 * 60_000,
  BOOT_MS: 10 * 60_000,
} as const;

const START_GAVE_UP_MS = 60_000;

const INTERRUPTED_EXIT = 130;

const TIMEOUT_EXIT = 124;

const HTTPS_PORT = 443;

const EGRESS_DENIAL = { CONNECT: "connect", READ_LIMIT: 1000 } as const;

const IPV6 = 6;

const GUEST = {
  GATEWAY_V4: HOST_VM_GUEST_GATEWAY,
  GATEWAY_V6: "fd00::1",
  HOST_NAMES: ["host.smolvm.internal", "host.docker.internal"],
  METADATA: "169.254.169.254",
  PUBLIC_URL: "https://example.com",
  PUBLIC_NAME: "example.com",
  FILE: "/var/tmp/reproof-file",
  COUNTER: "/var/tmp/reproof-counter",
} as const;

const ROUTER_PORTS = [80, 53] as const;

const TAILNET_V4 = "100.64.0.0/10";

const IPV4_BITS = 32;

const IPV4_OCTET = 256;

const GUEST_READ = {
  BOOT_ID: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u,
  COUNT: /^\d+$/u,
  COUNTS: /^\d+ \d+$/u,
  SESSION_PID: /^(\d+)\n/u,
} as const;

const SESSION_COMMAND = ["sh", "-c", "echo $$; exec sleep 100000"] as const;

const decodeListening = Schema.decodeUnknownSync(Schema.Struct({ port: Schema.Int }));

const decodePin = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ image: Schema.String })),
);

interface Settings {
  readonly root: string;
  readonly state: string;
  readonly socket: string;
  readonly image: string;
  readonly archive: boolean;
  readonly runId: string;
}

interface DiskPoint {
  readonly point: string;
  readonly label: string;
  readonly smolvm: number;
  readonly vmsMb: number | undefined;
  readonly outside: number;
  readonly used: number;
  readonly avail: number;
}

interface Listener {
  readonly port: number;
  readonly hits: () => number;
  readonly close: () => void;
}

interface Run {
  readonly settings: Settings;
  readonly decider: GatewayDecider;
  readonly created: string[];
  readonly disk: DiskPoint[];
  readonly scratch: string;
  readonly stop: AbortController;
  readonly deadline: AbortSignal;
  failures: number;
}

interface SessionOutput {
  readonly output: ReadonlyArray<{ readonly data: string; readonly stream: string }>;
}

const report = (run: Run, outcome: Outcome, name: string, detail: string) => {
  if (outcome === OUTCOME.FAIL) run.failures += 1;
  process.stdout.write(`${outcome} ${name} ${detail}\n`);
};

const checked = (run: Run, held: boolean, name: string, detail: string) =>
  report(run, held ? OUTCOME.PASS : OUTCOME.FAIL, name, detail);

const heading = (title: string) => process.stdout.write(`\n== ${title} ==\n`);

const seconds = (ms: number) => `${(ms / 1000).toFixed(2)} s`;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const timed = async <A>(work: () => Promise<A>) => {
  const started = performance.now();
  const value = await work();

  return { value, ms: performance.now() - started };
};

const answeredStatus = (cause: unknown) =>
  Predicate.hasProperty(cause, "response") && Predicate.hasProperty(cause.response, "status")
    ? String(cause.response.status)
    : undefined;

const failureWords = (cause: unknown): string => {
  if (Predicate.isTagged(cause, "SmolvmRefused") && Predicate.hasProperty(cause, "status")) {
    const words = Predicate.hasProperty(cause, "error") ? String(cause.error) : "no words";

    return `smolVM answered ${String(cause.status)}: ${words}`;
  }

  if (Predicate.isTagged(cause, "SmolvmUnanswered") && Predicate.hasProperty(cause, "cause")) {
    return `no answer from smolVM: ${failureWords(cause.cause)}`;
  }

  const status = answeredStatus(cause);

  if (status !== undefined && Predicate.hasProperty(cause, "_tag")) {
    const refusal =
      Predicate.hasProperty(cause, "cause") && Predicate.hasProperty(cause.cause, "error")
        ? `: ${String(cause.cause.error)}`
        : "";

    return `smolVM answered ${status} (${String(cause._tag)})${refusal}`;
  }

  return cause instanceof Error ? cause.message : String(cause);
};

const interrupted = () => new Error("interrupted by Ctrl-C");

const ranOut = () => new Error(`the re-test's one deadline of ${seconds(DEADLINE.RUN_MS)} passed`);

const guarded = <A>(run: Run, name: string, work: () => Promise<A>) =>
  work().catch((cause: unknown) => {
    if (run.stop.signal.aborted || run.deadline.aborted) throw cause;
    report(run, OUTCOME.FAIL, name, `— ${failureWords(cause)}`);

    return undefined;
  });

const settled = async <A, E>(
  effect: Effect.Effect<A, E>,
  signal: AbortSignal,
  late: () => Error,
) => {
  const exit = await Effect.runPromiseExit(effect, { signal });

  if (Exit.isSuccess(exit)) return exit.value;

  if (Cause.hasInterruptsOnly(exit.cause)) throw late();

  throw new Error(failureWords(Cause.squash(exit.cause)));
};

const smolvm = <A, E>(run: Run, effect: Effect.Effect<A, E>) => {
  if (run.stop.signal.aborted) return Promise.reject(interrupted());

  return settled(effect, run.deadline, ranOut);
};

const bounded = <A, E>(effect: Effect.Effect<A, E>, ms: number) =>
  Effect.timeoutOrElse(effect, {
    duration: Duration.millis(ms),
    orElse: () => Effect.fail(new Error(`no answer from smolVM in ${seconds(ms)}`)),
  });

const generated = <A, E>(
  run: Run,
  ms: number,
  use: (api: SmolvmGeneratedApi) => Effect.Effect<A, E>,
  prepared?: (request: HttpClientRequest.HttpClientRequest) => HttpClientRequest.HttpClientRequest,
) => smolvm(run, bounded(smolvmGenerated(run.settings.socket, use, prepared), ms));

const ended = (run: Run) => run.stop.signal.aborted || run.deadline.aborted;

const bestEffort =
  <A>(run: Run, fallback: (words: string) => A) =>
  (cause: unknown): A => {
    if (ended(run)) throw cause;

    return fallback(failureWords(cause));
  };

const cleanupBound = () => AbortSignal.timeout(DEADLINE.CLEANUP_MS);

const cleanupLate = () => new Error(`cleanup had no answer in ${seconds(DEADLINE.CLEANUP_MS)}`);

const vmName = (run: Run, suffix: string) => `${NAME_PREFIX}-${run.settings.runId}-${suffix}`;

const machineOf = (run: Run, name: string): Promise<SmolvmMachine | undefined> =>
  smolvm(run, smolvmMachine(run.settings.socket, name));

const created = async (run: Run, suffix: string) => {
  const name = vmName(run, suffix);
  run.created.push(name);

  await smolvm(
    run,
    smolvmCreate(run.settings.socket, {
      name,
      image: run.settings.image,
      cpus: VM_SIZE.CPUS,
      memoryMb: VM_SIZE.MEMORY_MB,
      network: true,
      env: {},
      egressRules: HOST_VM_EGRESS_RULES,
      storageGb: HOST_VM_DISK.STORAGE_GB,
      overlayGb: HOST_VM_DISK.OVERLAY_GB,
      diskVolumes: HOST_VM_DISK.VOLUMES,
      guestSubnet: HOST_VM_GUEST_SUBNET,
    }),
  );

  return name;
};

const started = async (run: Run, name: string) => {
  const machine = await smolvm(
    run,
    Effect.flatMap(run.decider.interceptorFor(name), (interceptor) =>
      smolvmStart(run.settings.socket, name, interceptor),
    ),
  );

  if (machine === undefined)
    throw new Error(`${cited(SMOLVM_READ.START)} answered 404 for ${name}`);

  return machine;
};

const startedBranchable = (run: Run, name: string) =>
  generated(run, DEADLINE.BOOT_MS, (api) =>
    Effect.flatMap(run.decider.interceptorFor(name), (interceptor) =>
      api.startMachine(name, {
        payload: { branchable: true, egressInterceptor: { ...interceptor, mediated: true } },
      }),
    ),
  );

const startOverdue = async (run: Run, name: string) => {
  const answer = await smolvm(
    run,
    Effect.result(
      Effect.flatMap(run.decider.interceptorFor(name), (interceptor) =>
        smolvmStart(run.settings.socket, name, interceptor),
      ),
    ),
  );

  if (Result.isFailure(answer) && Predicate.isTagged(answer.failure, "SmolvmUnanswered")) {
    return { machine: undefined, words: failureWords(answer.failure) };
  }

  if (Result.isFailure(answer)) throw new Error(failureWords(answer.failure));

  if (answer.success === undefined) {
    throw new Error(`${cited(SMOLVM_READ.START)} answered 404 for ${name}`);
  }

  return { machine: answer.success, words: "" };
};

const startedWithin = async (
  run: Run,
  name: string,
  until: number,
  late: string[],
): Promise<SmolvmMachine> => {
  const { value, ms } = await timed(() => startOverdue(run, name));

  if (value.machine !== undefined) return value.machine;

  if (ms < START_GAVE_UP_MS) throw new Error(value.words);
  late.push(value.words);

  if (performance.now() >= until) {
    throw new Error(`${name} did not start in ${seconds(DEADLINE.BOOT_MS)}: ${late.join("; ")}`);
  }

  return startedWithin(run, name, until, late);
};

const ran = (run: Run, name: string, script: string, timeoutSeconds: number = WAIT.EXEC_SECONDS) =>
  smolvm(
    run,
    smolvmExec(run.settings.socket, name, { command: ["bash", "-c", script], timeoutSeconds }),
  );

const printed = async (run: Run, name: string, script: string) => {
  const exec = await ran(run, name, script);

  if (exec.exitCode !== 0) {
    throw new Error(
      `${name}: \`${script}\` exited ${exec.exitCode}: ${exec.stderr.trim() || "no stderr"}`,
    );
  }

  return exec.stdout.trim();
};

const readOf = async (run: Run, name: string, script: string, expected: RegExp) => {
  const value = await printed(run, name, script);

  if (!expected.test(value))
    throw new Error(`${name}: \`${script}\` printed ${JSON.stringify(value)}`);

  return value;
};

const firstExec = async (run: Run, name: string) => {
  const { value, ms } = await timed(() => ran(run, name, "true", WAIT.FIRST_EXEC_SECONDS));

  if (value.exitCode !== 0) {
    throw new Error(
      `${name}: smolVM answered 200, yet the first exec exited ${value.exitCode}: ${value.stderr.trim() || "no stderr"}`,
    );
  }

  return ms;
};

const deleted = async (run: Run, name: string) => {
  const answer = await settled(
    Effect.result(
      smolvmGenerated(run.settings.socket, (api) =>
        api.deleteMachine(name, { params: { force: true } }),
      ),
    ),
    cleanupBound(),
    cleanupLate,
  ).catch((cause: unknown) => new Error(failureWords(cause)));

  if (answer instanceof Error) {
    return report(run, OUTCOME.FAIL, `delete ${name}`, `— ${answer.message}`);
  }

  if (Result.isFailure(answer) && answeredStatus(answer.failure) !== String(HTTP.NOT_FOUND)) {
    report(run, OUTCOME.FAIL, `delete ${name}`, `— ${failureWords(answer.failure)}`);
  }
};

const kib = (path: string) => {
  if (!existsSync(path)) return 0;
  const [size] = execFileSync("du", ["-sk", path], { encoding: "utf8" }).split(/\s+/u);

  return Number(size);
};

const dfKib = (path: string) => {
  const lines = execFileSync("df", ["-kP", path], { encoding: "utf8" }).trim().split("\n");
  const [, , used, avail] = (lines.at(-1) ?? "").split(/\s+/u);

  return { used: Number(used), avail: Number(avail) };
};

const diskLine = (point: string, item: string, value: string) =>
  process.stdout.write(`${OUTCOME.INFO} disk ${point} ${item} ${value}\n`);

const sized = (point: string, item: string, path: string) => {
  const size = kib(path);
  diskLine(point, item, `${size} KiB`);

  return size;
};

const sum = (sizes: readonly number[]) => sizes.reduce((total, size) => total + size, 0);

const known = (value: number | null | undefined, unit: string) =>
  value === null || value === undefined ? "unknown" : `${value} ${unit}`;

const metricsOf = (run: Run, name: string) =>
  generated(run, DEADLINE.READ_MS, (api) => api.getMachineMetrics(name, undefined));

const metricsWords = (metrics: Awaited<ReturnType<typeof metricsOf>>) =>
  `state ${metrics.state}, disk used ${known(metrics.diskUsedMb, "MiB")}, memory ${known(metrics.memoryMb, "MiB")} of ${metrics.memoryLimitMb} MiB, egress ${known(metrics.egressBytes, "B")} (${cited(SMOLVM_READ.METRICS)})`;

const vmDisk = async (run: Run, point: string, name: string) => {
  const metrics = await metricsOf(run, name).catch(bestEffort(run, (words) => new Error(words)));

  if (metrics instanceof Error) {
    diskLine(point, `vm ${name}`, `unknown: ${metrics.message}`);

    return undefined;
  }

  diskLine(point, `vm ${name}`, metricsWords(metrics));

  return metrics.diskUsedMb ?? undefined;
};

const outsideKib = (point: string) =>
  sum(
    OUTSIDE_STORES.flatMap((parts) => {
      const path = join(homedir(), ...parts);

      return existsSync(path) ? [sized(point, `outside ${path}`, path)] : [];
    }),
  );

const vmsWords = (
  names: readonly string[] | Error,
  vmSizes: readonly (number | undefined)[],
  vmsMb: number | undefined,
) => {
  if (names instanceof Error)
    return `unknown: ${cited(SMOLVM_READ.MACHINES)} failed (${names.message})`;

  return vmsMb === undefined
    ? `unknown: ${SMOLVM_CITED} answered no diskUsedMb for ${vmSizes.filter((size) => size === undefined).length} of ${names.length} VMs`
    : `${vmsMb} MiB across ${names.length} VMs`;
};

const measured = async (run: Run, point: string, label: string) => {
  const { state } = run.settings;
  diskLine(point, "at", `${new Date().toISOString()} (${label})`);
  const smolvmKib = sized(point, "smolvm-state", state);

  const names = await smolvm(run, smolvmMachineNames(run.settings.socket)).catch(
    bestEffort(run, (words) => new Error(words)),
  );

  const vmSizes: (number | undefined)[] = [];

  for (const name of names instanceof Error ? [] : names) {
    vmSizes.push(await vmDisk(run, point, name));
  }

  const vmsMb =
    !(names instanceof Error) && vmSizes.every((size) => size !== undefined)
      ? sum(vmSizes.flatMap((size) => size ?? []))
      : undefined;

  diskLine(point, "vms", vmsWords(names, vmSizes, vmsMb));

  const outside = outsideKib(point);
  const { used, avail } = dfKib(state);
  diskLine(point, "df", `Used ${used} KiB, Avail ${avail} KiB`);
  run.disk.push({ point, label, smolvm: smolvmKib, vmsMb, outside, used, avail });
};

const diskTable = (run: Run) => {
  heading("Disk summary (KiB but vms; df is the true cost, du counts APFS clones in full)");
  const [baseline] = run.disk;

  for (const each of run.disk) {
    const delta = baseline === undefined ? 0 : each.used - baseline.used;

    process.stdout.write(
      `${OUTCOME.INFO} disk-summary ${each.point} smolvm-state=${each.smolvm} vms=${known(each.vmsMb, "MiB")} outside=${each.outside} df-used=${each.used} df-avail=${each.avail} used-since-baseline=${delta >= 0 ? "+" : ""}${delta} (${each.label})\n`,
    );
  }
};

const listening = () =>
  new Promise<Listener>((resolve, reject) => {
    let hits = 0;

    const server = createServer((socket) => {
      hits += 1;
      socket.destroy();
    });

    server.on("error", reject);
    server.listen({ host: "::", port: 0, ipv6Only: false }, () => {
      const { port } = decodeListening(server.address());
      resolve({ port, hits: () => hits, close: () => server.close() });
    });
  });

const routeFacts = () => {
  const lines = execFileSync("route", ["-n", "get", "default"], { encoding: "utf8" });
  const field = (key: string) => new RegExp(`${key}:\\s*(\\S+)`, "u").exec(lines)?.[1];

  return { iface: field("interface"), router: field("gateway") };
};

const ipv4Number = (address: string) =>
  address.split(".").reduce((total, octet) => total * IPV4_OCTET + Number(octet), 0);

const inIpv4Range = (address: string, cidr: string) => {
  const [base = "", bits = String(IPV4_BITS)] = cidr.split("/");
  const block = 2 ** (IPV4_BITS - Number(bits));

  return Math.floor(ipv4Number(address) / block) === Math.floor(ipv4Number(base) / block);
};

const deniedIpv4 = (address: string) =>
  HOST_VM_EGRESS_RULES.some(
    (rule) =>
      rule.action === SMOLVM_EGRESS_ACTION.DENY &&
      rule.cidr !== undefined &&
      rule.cidr.includes(".") &&
      inIpv4Range(address, rule.cidr),
  );

const macAddresses = (iface: string | undefined) => {
  const all = Object.entries(networkInterfaces()).flatMap(([name, list]) =>
    (list ?? []).map((each) => ({ name, ...each })),
  );

  const ofIface = all.filter((each) => each.name === iface && !each.internal);
  const ipv4 = ofIface.filter((each) => each.family === "IPv4").map((each) => each.address);

  return {
    lan: ipv4.find(deniedIpv4),
    publicV4: ipv4.find((address) => !deniedIpv4(address)),
    globalV6: ofIface.find((each) => each.family === "IPv6" && !each.address.startsWith("fe80"))
      ?.address,
    tailscale: all.find((each) => each.family === "IPv4" && inIpv4Range(each.address, TAILNET_V4))
      ?.address,
  };
};

const connects = async (run: Run, vm: string, host: string, port: number) => {
  const probe = `timeout ${WAIT.PROBE_SECONDS} bash -c 'exec 3<>"/dev/tcp/$0/$1"' ${JSON.stringify(host)} ${port}`;
  const { value, ms } = await timed(() => ran(run, vm, probe, WAIT.PROBE_SECONDS + 5));

  return {
    open: value.exitCode === 0,
    timedOut: value.exitCode === TIMEOUT_EXIT,
    ms,
    words: value.stderr.trim().split("\n").at(-1) ?? "",
  };
};

const probeControl = async (run: Run, vm: string, name: string) => {
  const { open, ms, words } = await connects(run, vm, GUEST.PUBLIC_NAME, HTTPS_PORT);
  checked(
    run,
    open,
    `probe control tcp ${GUEST.PUBLIC_NAME}:${HTTPS_PORT} (${name})`,
    open ? `— connected in ${seconds(ms)}` : `— did not connect (${words || "no error"})`,
  );

  return open;
};

const deniedDestination = (host: string, port: number) => {
  if (isIP(host) === 0) return (dest: string) => dest.endsWith(`:${port}`);
  const address = isIP(host) === IPV6 ? `[${host}]:${port}` : `${host}:${port}`;

  return (dest: string) => dest === address;
};

const denialsRecorded = async (run: Run, vm: string, host: string, port: number) => {
  const names = deniedDestination(host, port);

  const { events } = await generated(run, DEADLINE.READ_MS, (api) =>
    api.getMachineEgressEvents(vm, { params: { limit: EGRESS_DENIAL.READ_LIMIT } }),
  );

  return events.filter((each) => each.operation === EGRESS_DENIAL.CONNECT && names(each.dest))
    .length;
};

const refusalWords = (
  reached: boolean,
  timedOut: boolean,
  controlled: boolean,
  recorded: boolean,
) => {
  if (!controlled) return "— probe never connected anywhere";

  if (reached) return "— connected";

  if (timedOut) return "— timed out, not refused";

  return recorded ? undefined : "— failed, but smolvm recorded no egress denial for it";
};

const refusedProbe = async (
  run: Run,
  vm: string,
  listener: Listener,
  controlled: boolean,
  name: string,
  host: string,
  port: number,
) => {
  const probe = `refused tcp ${host}:${port} (${name})`;

  await guarded(run, probe, async () => {
    const hitsBefore = listener.hits();
    const denialsBefore = await denialsRecorded(run, vm, host, port);
    const { open, timedOut, ms, words } = await connects(run, vm, host, port);
    const reached = open || listener.hits() > hitsBefore;
    const recorded = (await denialsRecorded(run, vm, host, port)) > denialsBefore;
    const failed = refusalWords(reached, timedOut, controlled, recorded);

    checked(
      run,
      failed === undefined,
      probe,
      `${failed ?? `— refused in ${seconds(ms)}, recorded in ${cited(SMOLVM_READ.EGRESS_EVENTS)}`} (${words || "no error"})`,
    );
  });
};

const infoProbe = async (
  run: Run,
  vm: string,
  name: string,
  host: string | undefined,
  port: number,
) => {
  if (host === undefined) return report(run, OUTCOME.INFO, `tcp (${name})`, "— this Mac has none");
  const { open, ms } = await connects(run, vm, host, port);
  report(
    run,
    OUTCOME.INFO,
    `tcp ${host}:${port} (${name})`,
    `— ${open ? "connected (known gap)" : "refused"} in ${seconds(ms)}`,
  );
};

const publicOpen = async (run: Run, vm: string) => {
  const curl = await ran(
    run,
    vm,
    `curl -sS -o /dev/null -w '%{http_code}' --max-time 20 ${GUEST.PUBLIC_URL}`,
    30,
  );

  const code = Number(curl.stdout.trim());
  checked(
    run,
    code >= 200 && code < 400,
    `open https ${GUEST.PUBLIC_URL}`,
    `— answered ${curl.stdout.trim() || curl.stderr.trim()}`,
  );
  const dns = await ran(run, vm, `getent hosts ${GUEST.PUBLIC_NAME}`);
  checked(
    run,
    dns.exitCode === 0,
    `open dns getent hosts ${GUEST.PUBLIC_NAME}`,
    `— ${dns.stdout.trim().split(/\s+/u)[0] || dns.stderr.trim() || "no answer"}`,
  );
};

const serveEnvironment = (run: Run) => {
  const pid = execFileSync("pgrep", ["-f", `unix://${run.settings.socket}`], { encoding: "utf8" })
    .trim()
    .split("\n")[0];

  const environment = execFileSync("ps", ["eww", "-o", "command=", "-p", pid ?? ""], {
    encoding: "utf8",
  });

  checked(
    run,
    /(?:^|\s)SMOLVM_ALLOW_HOST_LOOPBACK=0(?:\s|$)/u.test(environment),
    "serve env SMOLVM_ALLOW_HOST_LOOPBACK=0",
    `smolvm serve pid ${pid}`,
  );
};

const networkRules = async (run: Run, vm: string) => {
  heading("Network rules (S4)");

  try {
    serveEnvironment(run);
  } catch (cause) {
    report(run, OUTCOME.FAIL, "serve env SMOLVM_ALLOW_HOST_LOOPBACK=0", `— ${failureWords(cause)}`);
  }

  const listener = await listening();

  try {
    const { iface, router } = routeFacts();
    const mac = macAddresses(iface);
    report(
      run,
      OUTCOME.INFO,
      "Mac listener",
      `port ${listener.port} on every address; default route ${iface ?? "none"} via ${router ?? "none"}`,
    );
    await publicOpen(run, vm);
    const controlled = await probeControl(run, vm, "first VM");
    await refusedProbe(
      run,
      vm,
      listener,
      controlled,
      "Mac loopback via gateway",
      GUEST.GATEWAY_V4,
      listener.port,
    );
    await refusedProbe(
      run,
      vm,
      listener,
      controlled,
      "Mac loopback via IPv6 gateway",
      GUEST.GATEWAY_V6,
      listener.port,
    );

    for (const host of GUEST.HOST_NAMES) {
      await refusedProbe(
        run,
        vm,
        listener,
        controlled,
        `Mac loopback via ${host}`,
        host,
        listener.port,
      );
    }

    if (mac.lan === undefined)
      report(
        run,
        OUTCOME.INFO,
        "refused tcp (Mac LAN)",
        `— skipped, ${iface ?? "no default route"} has no IPv4 in a denied range`,
      );
    else await refusedProbe(run, vm, listener, controlled, "Mac LAN", mac.lan, listener.port);

    for (const port of ROUTER_PORTS) {
      if (router !== undefined)
        await refusedProbe(run, vm, listener, controlled, "LAN router", router, port);
    }

    await refusedProbe(run, vm, listener, controlled, "link-local metadata", GUEST.METADATA, 80);
    await infoProbe(run, vm, "Mac public IPv4", mac.publicV4, listener.port);
    await infoProbe(run, vm, "Mac global IPv6", mac.globalV6, listener.port);

    if (mac.tailscale === undefined)
      report(run, OUTCOME.INFO, "refused tcp (Mac tailnet)", "— skipped, no 100.64.0.0/10 address");
    else
      await refusedProbe(
        run,
        vm,
        listener,
        controlled,
        "Mac tailnet",
        mac.tailscale,
        listener.port,
      );
  } finally {
    listener.close();
  }
};

const bootId = (run: Run, vm: string) =>
  readOf(run, vm, "cat /proc/sys/kernel/random/boot_id", GUEST_READ.BOOT_ID);

const workload = async (run: Run, vm: string, token: string) => {
  await printed(run, vm, `echo ${token} > ${GUEST.FILE} && sync`);

  return readOf(
    run,
    vm,
    `nohup bash -c 'i=0; while :; do i=$((i+1)); echo $i > ${GUEST.COUNTER}; sleep 1; done' >/dev/null 2>&1 & echo $!`,
    GUEST_READ.COUNT,
  );
};

const fileHeld = async (run: Run, vm: string, token: string) => {
  const { exitCode, stdout } = await ran(run, vm, `cat ${GUEST.FILE}`);

  return exitCode === 0 && stdout.trim() === token;
};

const counterAdvancing = async (run: Run, vm: string, pid: string) => {
  const alive = (await ran(run, vm, `kill -0 ${pid}`)).exitCode === 0;

  const sampled = await ran(
    run,
    vm,
    `timeout ${WAIT.COUNTER_SECONDS} bash -c 'r() { v=$(cat "$0" 2>/dev/null); [[ $v =~ ^[0-9]+$ ]] && echo "$v"; }; until a=$(r); do sleep 0.1; done; until b=$(r) && [ "$b" -gt "$a" ]; do sleep 0.1; done; echo "$a $b"' ${GUEST.COUNTER}`,
  );

  const counts = sampled.stdout.trim();
  const advancing = sampled.exitCode === 0 && GUEST_READ.COUNTS.test(counts);

  return {
    alive,
    advancing,
    detail: `pid ${pid} ${alive ? "alive" : "gone"}, ${advancing ? `counter ${counts.replace(" ", " → ")}` : `no higher count within ${WAIT.COUNTER_SECONDS} s (exit ${sampled.exitCode})`}`,
  };
};

const stdoutOf = (session: SessionOutput) =>
  session.output
    .filter((chunk) => chunk.stream === SMOLVM_STREAM.STDOUT)
    .map((chunk) => Buffer.from(chunk.data, "base64").toString("utf8"))
    .join("");

const sessionPid = async (
  run: Run,
  vm: string,
  execId: string,
  from: { readonly after: number; readonly printed: string; readonly until: number },
): Promise<string> => {
  const pid = GUEST_READ.SESSION_PID.exec(from.printed)?.[1];

  if (pid !== undefined) return pid;
  const left = from.until - performance.now();

  if (left <= 0) {
    throw new Error(
      `exec ${execId} printed no pid in ${seconds(WAIT.SESSION_PID_MS)}: ${JSON.stringify(from.printed.slice(0, 200))}`,
    );
  }

  const session = await smolvm(
    run,
    smolvmExecSessionRead(run.settings.socket, vm, execId, {
      after: from.after,
      waitSeconds: Math.min(WAIT.SESSION_SECONDS, Math.ceil(left / 1000)),
    }),
  );

  if (session === undefined) {
    throw new Error(`${vm}: ${cited(SMOLVM_READ.EXEC_SESSION)} answered 404 for ${execId}`);
  }

  if (session.done && GUEST_READ.SESSION_PID.exec(from.printed + stdoutOf(session)) === null) {
    throw new Error(
      `exec ${execId} ended before printing its pid: ${session.error ?? `exit ${session.exitCode ?? "unknown"}`}`,
    );
  }

  return sessionPid(run, vm, execId, {
    after: session.next,
    printed: from.printed + stdoutOf(session),
    until: from.until,
  });
};

const pidDeadline = () => performance.now() + WAIT.SESSION_PID_MS;

const sessionStarted = async (run: Run, vm: string, execId: string) => {
  await smolvm(
    run,
    smolvmExecSessionStart(run.settings.socket, vm, { command: SESSION_COMMAND, execId }),
  );

  return sessionPid(run, vm, execId, { after: 0, printed: "", until: pidDeadline() });
};

const quietSessionStarted = async (run: Run, vm: string, execId: string) => {
  const session = await generated(run, DEADLINE.READ_MS, (api) =>
    api.createExecSession(vm, {
      payload: {
        command: SESSION_COMMAND,
        execId,
        interactive: false,
        tty: false,
        autoStart: false,
        waitSeconds: WAIT.SESSION_SECONDS,
      },
    }),
  );

  return sessionPid(run, vm, execId, {
    after: session.next,
    printed: stdoutOf(session),
    until: pidDeadline(),
  });
};

const sessionStanding = async (run: Run, vm: string, execId: string, pid: string) => {
  const session = await smolvm(
    run,
    smolvmExecSessionRead(run.settings.socket, vm, execId, { after: 0, waitSeconds: 0 }),
  );

  const listed = (await smolvm(run, smolvmExecSessions(run.settings.socket, vm))).find(
    (each) => each.execId === execId,
  );

  const inGuest = await ran(run, vm, `kill -0 ${pid} && tr '\\0' ' ' < /proc/${pid}/cmdline`);

  return {
    running: session !== undefined && !session.done && listed?.state === SMOLVM_EXEC_STATE.RUNNING,
    alive: inGuest.exitCode === 0 && inGuest.stdout.includes("sleep"),
    words: `${cited(SMOLVM_READ.EXEC_SESSION)} ${session === undefined ? "answered 404" : `done ${session.done}${session.error ? `, ${session.error}` : ""}`}; GET execs lists it ${listed === undefined ? "not at all" : listed.state}; pid ${pid} from before the pause ${inGuest.exitCode === 0 ? `alive (${inGuest.stdout.trim()})` : "gone"}`,
  };
};

const quietSessionHeld = async (run: Run, vm: string, execId: string, pid: string) => {
  const standing = await sessionStanding(run, vm, execId, pid);
  checked(
    run,
    standing.running && standing.alive,
    QUIET_SESSION,
    `— exec ${execId}: ${standing.words}`,
  );
  await smolvm(run, smolvmExecSessionKill(run.settings.socket, vm, execId));
};

const sessionAfterResume = async (run: Run, vm: string, execId: string, pid: string) => {
  const standing = await sessionStanding(run, vm, execId, pid);
  report(
    run,
    OUTCOME.INFO,
    "exec-session-across-pause",
    `— interactive: true and unread since its pid, so smolvm kills it once nobody reads it for its detach grace (120 s); this pause lasts seconds, so the line shows only how such a session reads after one resume and asserts nothing. ${standing.words}`,
  );
  await smolvm(run, smolvmExecSessionKill(run.settings.socket, vm, execId));
};

const paused = async (run: Run, vm: string) => {
  const acted = await smolvm(run, smolvmPause(run.settings.socket, vm));

  if (acted !== SMOLVM_ACTED.DONE) throw new Error(`pause answered 404 for ${vm}`);
};

const resumed = async (run: Run, vm: string) => {
  const answer = await smolvm(
    run,
    Effect.flatMap(run.decider.interceptorFor(vm), (interceptor) =>
      smolvmResume(run.settings.socket, vm, interceptor),
    ),
  );

  if (answer.kind !== SMOLVM_RESUMED.RESUMED) {
    throw new Error(`${cited(SMOLVM_READ.RESUME)} answered ${answer.kind} for ${vm}`);
  }

  return answer.machine;
};

const pausedRamReported = async (run: Run, vm: string, usedBefore: number) => {
  const metrics = await metricsOf(run, vm).then(
    metricsWords,
    (cause: unknown) => `metrics unread: ${failureWords(cause)}`,
  );

  report(
    run,
    OUTCOME.INFO,
    "paused-ram-image",
    `— df Used +${dfKib(run.settings.state).used - usedBefore} KiB across the pause (${VM_SIZE.MEMORY_MB} MiB RAM); paused VM: ${metrics}`,
  );
};

const pauseResume = async (run: Run, vm: string) => {
  heading("Pause and resume, started as the daemon starts (no branchable)");
  const token = randomBytes(8).toString("hex");
  const pid = await workload(run, vm, token);
  const execId = vmName(run, "session");

  const sessionPidRead = await guarded(run, "exec-session-across-pause", () =>
    sessionStarted(run, vm, execId),
  );

  const quietId = vmName(run, "quiet");
  const quietPid = await guarded(run, QUIET_SESSION, () => quietSessionStarted(run, vm, quietId));

  const boot = await bootId(run, vm);
  const runtimeBefore = (await machineOf(run, vm))?.runtime ?? undefined;
  const usedBefore = dfKib(run.settings.state).used;
  const pause = await timed(() => paused(run, vm));
  await pausedRamReported(run, vm, usedBefore);
  const standing = await machineOf(run, vm);
  checked(
    run,
    standing?.state === SMOLVM_MACHINE_STATE.PAUSED,
    "pause",
    `took ${seconds(pause.ms)}, state ${standing?.state} (${VM_SIZE.MEMORY_MB} MiB RAM)`,
  );
  await measured(run, "1b", "first VM paused");
  const resume = await timed(() => resumed(run, vm));
  const ready = await firstExec(run, vm);
  checked(
    run,
    resume.value.state === SMOLVM_MACHINE_STATE.RUNNING,
    "resume",
    `answered ${resume.value.state} after ${seconds(resume.ms)}, first exec answered ${seconds(ready)} later`,
  );
  checked(run, (await bootId(run, vm)) === boot, "resume keeps boot_id", boot);
  const runtimeAfter = resume.value.runtime ?? undefined;
  checked(
    run,
    runtimeBefore !== undefined &&
      runtimeAfter !== undefined &&
      runtimeBefore.startTime !== runtimeAfter.startTime,
    "runtime.startTime changes across resume",
    `— before ${JSON.stringify(runtimeBefore ?? null)}, after ${JSON.stringify(runtimeAfter ?? null)}`,
  );
  const counter = await counterAdvancing(run, vm, pid);
  checked(
    run,
    counter.alive && counter.advancing,
    "running process survives pause",
    counter.detail,
  );
  checked(run, await fileHeld(run, vm, token), "file survives pause", GUEST.FILE);

  if (sessionPidRead !== undefined) {
    await guarded(run, "exec-session-across-pause", () =>
      sessionAfterResume(run, vm, execId, sessionPidRead),
    );
  }

  if (quietPid !== undefined)
    await guarded(run, QUIET_SESSION, () => quietSessionHeld(run, vm, quietId, quietPid));

  return token;
};

const stopRefusal = async (run: Run, vm: string) => {
  const answer = await smolvm(run, Effect.result(smolvmStop(run.settings.socket, vm)));

  if (Result.isSuccess(answer)) {
    return {
      status: answer.success === SMOLVM_ACTED.DONE ? HTTP.OK : HTTP.NOT_FOUND,
      words: answer.success,
    };
  }

  const { failure } = answer;

  return Predicate.isTagged(failure, "SmolvmRefused")
    ? { status: failure.status, words: failure.error }
    : { status: undefined, words: failureWords(failure) };
};

const coldStart = async (run: Run, vm: string, boot: string, token: string) => {
  const start = await timed(async () => {
    await started(run, vm);

    return firstExec(run, vm);
  });

  checked(
    run,
    (await bootId(run, vm)) !== boot,
    "start after a stop boots cold",
    `start answered in ${seconds(start.ms - start.value)}, first exec ${seconds(start.value)} later`,
  );
  checked(run, await fileHeld(run, vm, token), "disk survives a stop", GUEST.FILE);
};

const stoppedWhilePaused = async (run: Run, vm: string, token: string) => {
  heading("A stop on a paused VM answers 409, which the daemon's resume fallback reads");
  report(
    run,
    OUTCOME.INFO,
    "resume answers 409 on a lost RAM image",
    "— untested live: smolvm documents no way to lose a paused RAM image on demand",
  );
  const boot = await bootId(run, vm);
  await paused(run, vm);
  const stop = await timed(() => stopRefusal(run, vm));
  const refused = stop.value.status === HTTP.CONFLICT;
  checked(
    run,
    stop.value.status === HTTP.CONFLICT,
    "stop on a paused VM answers 409",
    `— ${cited(SMOLVM_READ.STOP)} answered ${stop.value.status ?? "nothing"} (${stop.value.words}) in ${seconds(stop.ms)}`,
  );

  const before = refused ? await resumedAfterRefusal(run, vm, boot) : boot;

  await coldStart(run, vm, before, token);
};

const resumedAfterRefusal = async (run: Run, vm: string, boot: string) => {
  const standing = await machineOf(run, vm);
  checked(
    run,
    standing?.state === SMOLVM_MACHINE_STATE.PAUSED,
    "a refused stop leaves the VM paused",
    `state ${standing?.state} (${cited(SMOLVM_READ.MACHINE)})`,
  );
  await resumed(run, vm);
  await firstExec(run, vm);
  const after = await bootId(run, vm);
  checked(run, after === boot, "resume after a refused stop keeps boot_id", `${boot} → ${after}`);
  const acted = await smolvm(run, smolvmStop(run.settings.socket, vm));

  if (acted !== SMOLVM_ACTED.DONE) throw new Error(`stop answered 404 for ${vm}`);

  return after;
};

const branchFrom = async (run: Run, seed: string, token: string, pid: string) => {
  heading("Branch from a branchable seed VM");
  const child = vmName(run, "branch");
  run.created.push(child);

  const branch = await timed(() =>
    generated(run, DEADLINE.BOOT_MS, (api) =>
      api.branchMachine(seed, { payload: { name: child } }),
    ),
  );

  const ready = await firstExec(run, child);
  checked(
    run,
    branch.value.state === SMOLVM_MACHINE_STATE.RUNNING,
    "branch",
    `${cited(SMOLVM_READ.BRANCH)} answered ${branch.value.state} after ${seconds(branch.ms)}, child answered an exec ${seconds(ready)} later`,
  );
  checked(run, await fileHeld(run, child, token), "branch boots with the seed's files", GUEST.FILE);
  const counter = await counterAdvancing(run, child, pid);
  checked(
    run,
    counter.alive && counter.advancing,
    "branch keeps the seed's running process",
    counter.detail,
  );
  checked(
    run,
    (await ran(run, seed, "true")).exitCode === 0,
    "seed keeps running after a branch",
    seed,
  );
  const controlled = await probeControl(run, child, "branch");
  const listener = await listening();
  await refusedProbe(
    run,
    child,
    listener,
    controlled,
    "branch: Mac loopback via gateway",
    GUEST.GATEWAY_V4,
    listener.port,
  ).finally(listener.close);
  await deleted(run, child);
};

const checkpointCaptured = (run: Run, seed: string, file: string) =>
  generated(run, DEADLINE.BOOT_MS, (api) =>
    Stream.run(
      api.capturePortableCheckpointStream(seed),
      NodeSink.fromWritable({
        evaluate: () => createWriteStream(file),
        onError: (cause) => cause,
      }),
    ),
  );

const checkpointRestored = (run: Run, name: string, file: string) =>
  generated(
    run,
    DEADLINE.BOOT_MS,
    (api) => api.restorePortableCheckpoint(name, undefined),
    HttpClientRequest.bodyStream(
      NodeStream.fromReadable({ evaluate: () => createReadStream(file) }),
      {
        contentType: "application/octet-stream",
        contentLength: statSync(file).size,
      },
    ),
  );

const checkpointRestore = async (run: Run, seed: string, token: string, pid: string) => {
  heading("Checkpoint and restore");
  const file = join(run.scratch, "seed.checkpoint");
  const capture = await timed(() => checkpointCaptured(run, seed, file));
  checked(
    run,
    true,
    "checkpoint",
    `took ${seconds(capture.ms)}, ${Math.round(statSync(file).size / 1024)} KiB`,
  );
  const restoredName = vmName(run, "restored");
  run.created.push(restoredName);
  const restore = await timed(() => checkpointRestored(run, restoredName, file));
  const ready = await firstExec(run, restoredName);
  checked(
    run,
    restore.value.state === SMOLVM_MACHINE_STATE.RUNNING,
    "restore",
    `${cited(SMOLVM_READ.RESTORE)} answered ${restore.value.state} after ${seconds(restore.ms)}, first exec ${seconds(ready)} later`,
  );
  checked(
    run,
    await fileHeld(run, restoredName, token),
    "files survive checkpoint and restore",
    GUEST.FILE,
  );
  const counter = await counterAdvancing(run, restoredName, pid);
  report(run, OUTCOME.INFO, "process across checkpoint and restore", counter.detail);
  const controlled = await probeControl(run, restoredName, "restored");
  const listener = await listening();
  await refusedProbe(
    run,
    restoredName,
    listener,
    controlled,
    "restored: Mac loopback via gateway",
    GUEST.GATEWAY_V4,
    listener.port,
  ).finally(listener.close);
  rmSync(file, { force: true });
  await deleted(run, restoredName);
};

const appMachines = async (run: Run, within: number = DEADLINE.READ_MS) =>
  (await smolvm(run, bounded(smolvmMachineNames(run.settings.socket), within))).filter(
    (name) =>
      !name.startsWith(`${NAME_PREFIX}-`) && !name.startsWith(SMOLVM_STATE.SEED_BUILDER_PREFIX),
  );

const archiveWatched = async (
  run: Run,
  before: readonly string[],
  started: number,
): Promise<{ readonly names: readonly string[]; readonly ms: number } | undefined> => {
  const left = started + WAIT.ARCHIVE_MS - performance.now();

  if (left <= 0 || run.stop.signal.aborted) return undefined;
  const now = await appMachines(run, left).catch(bestEffort(run, () => undefined));
  const ms = performance.now() - started;

  if (ms > WAIT.ARCHIVE_MS) return undefined;
  const names = before.filter((name) => now !== undefined && !now.includes(name));

  if (names.length > 0) return { names, ms };
  await sleep(Math.min(WAIT.ARCHIVE_EVERY_MS, WAIT.ARCHIVE_MS - ms));

  return archiveWatched(run, before, started);
};

const archiveDiskReported = async (run: Run, name: string) => {
  const standing = await machineOf(run, name);

  checked(
    run,
    standing === undefined,
    "archive frees the VM's disk",
    standing === undefined
      ? `${cited(SMOLVM_READ.MACHINE)} answers 404 for ${name}, and smolVM keeps a machine's record until its data directory is removed`
      : `${name} still stands, ${standing.state}`,
  );
};

const archivePrompted = async (run: Run) => {
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  prompt.on("SIGINT", () => interruptedBy(run));

  return prompt
    .question(
      "Archive exactly one host agent in the app and nothing else, then press Enter at once (s then Enter skips): ",
      { signal: AbortSignal.any([run.stop.signal, run.deadline]) },
    )
    .catch(() => {
      throw run.deadline.aborted ? ranOut() : interrupted();
    })
    .finally(() => prompt.close());
};

const archiveStep = async (run: Run) => {
  heading("Archive in the app deletes its VM");
  const before = await appMachines(run);

  if (!run.settings.archive || !process.stdin.isTTY || before.length === 0) {
    return report(
      run,
      OUTCOME.INFO,
      "archive",
      before.length === 0
        ? "— skipped, the app has no VM on this Mac"
        : "— skipped (--no-archive, or not run in a terminal)",
    );
  }

  const dfBefore = dfKib(run.settings.state);

  for (const name of before) await vmDisk(run, "3-before", name);

  process.stdout.write(`The app's VMs now: ${before.join(", ")}\n`);
  const answer = await archivePrompted(run);

  if (answer.trim() === "s") return report(run, OUTCOME.INFO, "archive", "— skipped at the prompt");
  const started = performance.now();
  const gone = await archiveWatched(run, before, started);
  const ms = performance.now() - started;
  const dfAfter = dfKib(run.settings.state);
  const [only] = gone?.names ?? [];

  if (gone === undefined || only === undefined) {
    report(
      run,
      OUTCOME.FAIL,
      "archive deletes the VM within 5 minutes",
      `— no VM left ${cited(SMOLVM_READ.MACHINES)} in ${seconds(ms)}`,
    );
  } else if (gone.names.length > 1) {
    report(
      run,
      OUTCOME.FAIL,
      "archive deletes the VM within 5 minutes",
      `— ${gone.names.length} VMs left at once (${gone.names.join(", ")}), so the archived one can't be told apart; archive exactly one agent during this step`,
    );
  } else {
    report(
      run,
      OUTCOME.PASS,
      "archive deletes the VM within 5 minutes",
      `${only} left ${cited(SMOLVM_READ.MACHINES)} ${seconds(gone.ms)} after Enter`,
    );
    await archiveDiskReported(run, only);
  }

  report(
    run,
    OUTCOME.INFO,
    "archive df",
    `Avail ${dfBefore.avail} → ${dfAfter.avail} KiB from before the prompt to ${seconds(ms)} after Enter (volume-wide, other writes count too)`,
  );

  await measured(run, "3", "one agent archived in the app");
};

const cleanedUp = async (run: Run) => {
  if (run.created.length === 0) return;

  for (const name of [...run.created].reverse()) await deleted(run, name);

  const listed = await settled(
    smolvmMachineNames(run.settings.socket),
    cleanupBound(),
    cleanupLate,
  ).catch((cause: unknown) => new Error(failureWords(cause)));

  if (listed instanceof Error) {
    return report(
      run,
      OUTCOME.FAIL,
      "cleanup",
      `— unconfirmed, ${cited(SMOLVM_READ.MACHINES)} failed (${listed.message}); still owned: ${run.created.join(", ")}`,
    );
  }

  const left = run.created.filter((name) => listed.includes(name));

  checked(
    run,
    left.length === 0,
    "cleanup",
    left.length === 0
      ? `deleted ${run.created.length} script VMs`
      : `still standing: ${left.join(", ")}`,
  );
  run.created.splice(0, run.created.length, ...left);
};

const imageOf = (given: string | undefined) => {
  if (given !== undefined) return given;
  const { image } = decodePin(readFileSync(HOST_IMAGE_PIN, "utf8"));
  const digest = image.slice(image.lastIndexOf("@") + 1).trim();

  return UNPUBLISHED_DIGEST.test(image) ? undefined : `${SANDBOX_IMAGE_REPOSITORY}@${digest}`;
};

const scriptArguments = () => {
  const given = process.argv.slice(2);

  return given[0] === "--" ? given.slice(1) : given;
};

const settingsOf = (): Settings | undefined => {
  const { values } = parseArgs({
    args: scriptArguments(),
    options: {
      root: { type: "string" },
      image: { type: "string" },
      "no-archive": { type: "boolean", default: false },
    },
  });

  const image = imageOf(values.image);

  if (image === undefined) return undefined;
  const root = values.root ?? process.env.APP_HOST_STATE_ROOT ?? DARWIN_HOST.stateRoot(homedir());
  const state = join(root, SMOLVM_STATE.FOLDER);

  return {
    root,
    state,
    socket: join(state, ...SMOLVM_STATE.SOCKET),
    image,
    archive: !values["no-archive"],
    runId: randomBytes(3).toString("hex"),
  };
};

const preflight = async (run: Run) => {
  heading("smolvm");
  const { version } = await smolvm(run, smolvmHealth(run.settings.socket));
  checked(
    run,
    version.replace(/^v/u, "") === SMOLVM_VERSION,
    "smolvm serve version",
    `${version} at ${run.settings.socket} (${SMOLVM_READ.HEALTH}; the host app pins ${SMOLVM_VERSION})`,
  );
  report(run, OUTCOME.INFO, "image", run.settings.image);
  report(run, OUTCOME.INFO, "VM size", `${VM_SIZE.CPUS} vCPU, ${VM_SIZE.MEMORY_MB} MiB`);
  report(
    run,
    OUTCOME.INFO,
    "deadline",
    `${seconds(DEADLINE.RUN_MS)} for the whole run, cleanup apart`,
  );
};

const firstVm = async (run: Run) => {
  heading("First VM");
  const create = await timed(() => created(run, "first"));
  const vm = create.value;
  const late: string[] = [];

  const start = await timed(() =>
    startedWithin(run, vm, performance.now() + DEADLINE.BOOT_MS, late),
  );

  const ready = await firstExec(run, vm);
  checked(
    run,
    late.length === 0,
    "first start within the daemon's own start deadline",
    late.length === 0
      ? `${cited(SMOLVM_READ.START)} answered in ${seconds(start.ms)}, image pull included`
      : `— the production start call gave up ${late.length} time(s) (${late[0]}), so the daemon's first start on this machine would fail the same way; smolVM went on starting, and a later start answered after ${seconds(start.ms)} in all`,
  );
  checked(
    run,
    start.value.state === SMOLVM_MACHINE_STATE.RUNNING,
    "first VM",
    `create ${seconds(create.ms)}, start answered ${start.value.state}, first exec ${seconds(ready)} later`,
  );
  await measured(run, "1", "first VM pulled the image and ran");

  return vm;
};

const seedVm = async (run: Run) => {
  heading("Second VM, a branchable seed");
  const create = await timed(() => created(run, "seed"));
  const seed = create.value;
  const start = await timed(() => startedBranchable(run, seed));
  const ready = await firstExec(run, seed);
  checked(
    run,
    start.value.branchable === true,
    "seed VM",
    `create ${seconds(create.ms)}, ${cited(SMOLVM_READ.START)} with branchable: true answered branchable ${String(start.value.branchable)} after ${seconds(start.ms)}, first exec ${seconds(ready)} later`,
  );
  await measured(run, "2", "second VM created");
  const token = randomBytes(8).toString("hex");

  return { seed, token, pid: await workload(run, seed, token) };
};

const steps = async (run: Run) => {
  await preflight(run);
  await measured(run, BASELINE_POINT, "baseline");
  const vm = await firstVm(run);
  await guarded(run, "network rules", () => networkRules(run, vm));
  const token = await guarded(run, "pause and resume", () => pauseResume(run, vm));

  if (token === undefined)
    report(run, OUTCOME.INFO, "paused stop", "— skipped, pause did not work");
  else await guarded(run, "paused stop", () => stoppedWhilePaused(run, vm, token));
  const seeded = await guarded(run, "seed VM", () => seedVm(run));

  if (seeded !== undefined) {
    await guarded(run, "branch", () => branchFrom(run, seeded.seed, seeded.token, seeded.pid));
    await guarded(run, "checkpoint", () =>
      checkpointRestore(run, seeded.seed, seeded.token, seeded.pid),
    );
  }

  await cleanedUp(run);
  await measured(run, "2b", "script VMs deleted");
  await archiveStep(run);
};

const interruptedBy = (run: Run) => {
  if (run.stop.signal.aborted) {
    process.stdout.write(
      `\nInterrupted again: exiting without cleanup; still owned: ${run.created.join(", ") || "none"}\n`,
    );
    process.exit(INTERRUPTED_EXIT);
  }

  process.stdout.write(
    "\nInterrupted: letting the request in flight settle, then deleting the script's VMs (Ctrl-C again exits at once).\n",
  );
  run.stop.abort();
};

const main = async () => {
  const settings = settingsOf();

  if (settings === undefined) {
    process.stdout.write(
      `${OUTCOME.FAIL} image — ${HOST_IMAGE_PIN} pins the all-zero placeholder digest, so no VM ran; pass --image <ref>\n`,
    );
    process.exitCode = 1;

    return;
  }

  const deciderScope = await Effect.runPromise(Scope.make());
  const decider = await Effect.runPromise(Scope.provide(gatewayDecider, deciderScope));

  const run: Run = {
    settings,
    decider,
    created: [],
    disk: [],
    scratch: mkdtempSync(join(tmpdir(), "vespin-reproof-")),
    stop: new AbortController(),
    deadline: AbortSignal.timeout(DEADLINE.RUN_MS),
    failures: 0,
  };

  process.on("SIGINT", () => interruptedBy(run));

  try {
    await steps(run);

    if (run.deadline.aborted) throw ranOut();
  } catch (cause) {
    report(run, OUTCOME.FAIL, "stopped early", failureWords(cause));
  } finally {
    await cleanedUp(run).catch((cause: unknown) =>
      report(run, OUTCOME.FAIL, "cleanup", failureWords(cause)),
    );
    rmSync(run.scratch, { recursive: true, force: true });
    await Effect.runPromise(Scope.close(deciderScope, Exit.void));
  }

  diskTable(run);
  process.stdout.write(`\n${run.failures === 0 ? "ALL PASSED" : `${run.failures} FAILED`}\n`);

  if (run.stop.signal.aborted) process.exitCode = INTERRUPTED_EXIT;
  else process.exitCode = run.failures === 0 ? 0 : 1;
};

await main();
