import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { request } from "node:http";
import { createServer } from "node:net";
import { homedir, networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { buffer } from "node:stream/consumers";
import { pipeline } from "node:stream/promises";
import { parseArgs } from "node:util";
import { SMOLVM_VERSION } from "@repo/agent-runner/pins";
import { SANDBOX_IMAGE_REPOSITORY } from "@repo/features/sandbox-request-wire";
import { SANDBOX_SIZE } from "@repo/features/sandbox-size";
import {
  DARWIN_HOST,
  GATEWAY_RELAY_PORTS,
  gatewayRelay,
  HOST_VM_EGRESS_RULES,
  HOST_VM_GUEST_HOST_NAME,
  SMOLVM_EGRESS_ACTION,
} from "@repo/host/daemon";
import { Effect, Schema } from "effect";

const SMOLVM_MACHINES = "/api/v1/machines";

const SMOLVM_STATE = {
  FOLDER: "smolvm",
  SOCKET: ["run", "serve.sock"],
  MACHINES: "machines",
  ROOTFS: "agent-rootfs",
  CACHES: [
    ["Library", "Caches", "smolvm"],
    [".cache", "smolvm"],
  ],
  VMS: "vms",
  SEEDS: "image-seeds",
  PAUSED_RESUME: ".paused-resume",
  EGRESS_DENIALS: "egress-denials.log",
  SEED_BUILDER_PREFIX: "image-seed-",
} as const;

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

const MACHINE_STATE = { RUNNING: "running", PAUSED: "paused", STOPPED: "stopped" } as const;

const SESSION_STATE = { RUNNING: "running" } as const;

const QUIET_SESSION = "non-interactive exec session survives pause";

const HTTP = { OK: 200, CREATED: 201, NO_CONTENT: 204, NOT_FOUND: 404 } as const;

const OUTCOME = { PASS: "PASS", FAIL: "FAIL", INFO: "INFO" } as const;

type Outcome = (typeof OUTCOME)[keyof typeof OUTCOME];

const WAIT = {
  EXEC_READY_MS: 180_000,
  EXEC_EVERY_MS: 250,
  ARCHIVE_MS: 5 * 60_000,
  ARCHIVE_EVERY_MS: 5_000,
  COUNTER_ADVANCE_MS: 2_500,
  SESSION_PID_MS: 15_000,
  PROBE_SECONDS: 5,
} as const;

const DEADLINE = {
  CALL_MS: 2 * 60_000,
  BOOT_MS: 10 * 60_000,
  EXEC_MARGIN_MS: 15_000,
  CLEANUP_MS: 60_000,
} as const;

const INTERRUPTED_EXIT = 130;

const TIMEOUT_EXIT = 124;

const HTTPS_PORT = 443;

const GUEST = {
  GATEWAY_V4: "100.96.0.1",
  GATEWAY_V6: "fd00::1",
  HOST_NAMES: ["host.smolvm.internal", "host.docker.internal"],
  METADATA: "169.254.169.254",
  PUBLIC_URL: "https://example.com",
  PUBLIC_NAME: "example.com",
  FILE: "/var/tmp/reproof-file",
  COUNTER: "/var/tmp/reproof-counter",
  SESSION_PID: "/var/tmp/reproof-session.pid",
  QUIET_SESSION_PID: "/var/tmp/reproof-quiet-session.pid",
} as const;

const ROUTER_PORTS = [80, 53] as const;

const MAC_LOOPBACK = "127.0.0.1";

const TAILNET_V4 = "100.64.0.0/10";

const IPV4_BITS = 32;

const IPV4_OCTET = 256;

const GUEST_READ = {
  BOOT_ID: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u,
  COUNT: /^\d+$/u,
} as const;

const MachineSchema = Schema.Struct({
  name: Schema.String,
  state: Schema.String,
  runtime: Schema.optionalKey(
    Schema.NullOr(
      Schema.Struct({
        pid: Schema.optionalKey(Schema.NullOr(Schema.Int)),
        startTime: Schema.optionalKey(Schema.NullOr(Schema.Union([Schema.String, Schema.Number]))),
      }),
    ),
  ),
});

type Machine = typeof MachineSchema.Type;

const decodeMachine = Schema.decodeUnknownSync(Schema.fromJsonString(MachineSchema));

const decodeMachines = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ machines: Schema.Array(MachineSchema) })),
);

const decodeExec = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({ exitCode: Schema.Int, stdout: Schema.String, stderr: Schema.String }),
  ),
);

const decodeSession = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      state: Schema.optionalKey(Schema.String),
      done: Schema.Boolean,
      exitCode: Schema.optionalKey(Schema.NullOr(Schema.Int)),
      error: Schema.optionalKey(Schema.NullOr(Schema.String)),
    }),
  ),
);

const decodeHealth = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ version: Schema.String })),
);

const decodeListening = Schema.decodeUnknownSync(Schema.Struct({ port: Schema.Int }));

const decodePin = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ image: Schema.String })),
);

type Exec = ReturnType<typeof decodeExec>;

type SmolvmField = string | number | boolean | readonly string[] | typeof HOST_VM_EGRESS_RULES;

type SmolvmBody = Readonly<Record<string, SmolvmField>>;

interface Ask {
  readonly body?: SmolvmBody;
  readonly within?: number;
  readonly whileStopping?: boolean;
}

interface Answer {
  readonly status: number;
  readonly body: string;
}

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
  readonly rootfs: number;
  readonly seeds: number | undefined;
  readonly vms: number | undefined;
  readonly pausedRam: number | undefined;
  readonly rest: number | undefined;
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
  readonly created: string[];
  readonly disk: DiskPoint[];
  readonly scratch: string;
  readonly stop: AbortController;
  failures: number;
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

const failureWords = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

const interrupted = () => new Error("interrupted by Ctrl-C");

const guarded = <A>(run: Run, name: string, work: () => Promise<A>) =>
  work().catch((cause: unknown) => {
    if (run.stop.signal.aborted) throw cause;
    report(run, OUTCOME.FAIL, name, `— ${failureWords(cause)}`);

    return undefined;
  });

const deadlineOf = (run: Run, method: string, path: string, ask: Ask) => {
  if (run.stop.signal.aborted && ask.whileStopping !== true) throw interrupted();
  const within = Math.max(1, Math.ceil(ask.within ?? DEADLINE.CALL_MS));
  const signal = AbortSignal.timeout(within);

  return {
    signal,
    late: (cause: unknown) =>
      signal.aborted ? new Error(`${method} ${path} had no answer in ${seconds(within)}`) : cause,
  };
};

const called = (run: Run, method: string, path: string, ask: Ask = {}) =>
  new Promise<Answer>((resolve, reject) => {
    const { signal, late } = deadlineOf(run, method, path, ask);
    const payload = ask.body === undefined ? undefined : JSON.stringify(ask.body);

    const headers =
      payload === undefined
        ? undefined
        : { "content-type": "application/json", "content-length": Buffer.byteLength(payload) };

    const sent = request(
      { socketPath: run.settings.socket, path, method, headers, signal },
      (response) =>
        buffer(response).then(
          (bytes) => resolve({ status: response.statusCode ?? 0, body: bytes.toString("utf8") }),
          (cause: unknown) => reject(late(cause)),
        ),
    );

    sent.on("error", (cause) => reject(late(cause)));
    sent.end(payload);
  });

const answeredOk = async (run: Run, method: string, path: string, ask: Ask = {}) => {
  const answer = await called(run, method, path, ask);

  if (answer.status !== HTTP.OK && answer.status !== HTTP.CREATED) {
    throw new Error(`${method} ${path} answered ${answer.status}: ${answer.body.trim()}`);
  }

  return answer.body;
};

const machinePath = (name: string, action?: string) =>
  `${SMOLVM_MACHINES}/${encodeURIComponent(name)}${action === undefined ? "" : `/${action}`}`;

const machineOf = async (run: Run, name: string): Promise<Machine | undefined> => {
  const answer = await called(run, "GET", machinePath(name));

  return answer.status === HTTP.NOT_FOUND ? undefined : decodeMachine(answer.body);
};

const machinesListed = async (run: Run, ask: Ask = {}) =>
  decodeMachines(await answeredOk(run, "GET", SMOLVM_MACHINES, ask)).machines;

const created = async (run: Run, suffix: string) => {
  const name = `${NAME_PREFIX}-${run.settings.runId}-${suffix}`;
  run.created.push(name);

  await answeredOk(run, "POST", SMOLVM_MACHINES, {
    body: {
      name,
      image: run.settings.image,
      cpus: VM_SIZE.CPUS,
      memoryMb: VM_SIZE.MEMORY_MB,
      network: true,
      egressRules: HOST_VM_EGRESS_RULES,
    },
    within: DEADLINE.BOOT_MS,
  });

  return name;
};

const started = (run: Run, name: string, branchable: boolean) =>
  answeredOk(run, "POST", `${machinePath(name, "start")}${branchable ? "?branchable=true" : ""}`, {
    within: DEADLINE.BOOT_MS,
  });

const ran = async (
  run: Run,
  name: string,
  script: string,
  timeoutSeconds = 30,
  within = timeoutSeconds * 1000 + DEADLINE.EXEC_MARGIN_MS,
): Promise<Exec> =>
  decodeExec(
    await answeredOk(run, "POST", machinePath(name, "exec"), {
      body: { command: ["bash", "-c", script], autoStart: false, timeoutSeconds },
      within,
    }),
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

const answersExec = async (run: Run, name: string) => {
  const deadline = performance.now() + WAIT.EXEC_READY_MS;

  while (performance.now() < deadline) {
    if (run.stop.signal.aborted) throw interrupted();

    const answered = await ran(run, name, "true", 5, deadline - performance.now()).then(
      (exec) => exec.exitCode === 0,
      () => false,
    );

    if (answered) return;
    await sleep(Math.max(0, Math.min(WAIT.EXEC_EVERY_MS, deadline - performance.now())));
  }

  throw new Error(`${name} did not answer an exec in ${seconds(WAIT.EXEC_READY_MS)}`);
};

const deleted = async (run: Run, name: string) => {
  const answer = await called(run, "DELETE", `${machinePath(name)}?force=true`, {
    within: DEADLINE.CLEANUP_MS,
    whileStopping: true,
  }).catch((cause: unknown) => ({ status: 0, body: failureWords(cause) }));

  if (answer.status !== HTTP.OK && answer.status !== HTTP.NOT_FOUND) {
    report(run, OUTCOME.FAIL, `delete ${name}`, `answered ${answer.status}: ${answer.body}`);
  }
};

const vmDirHash = (name: string) => createHash("sha256").update(name).digest("hex").slice(0, 16);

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

const smolvmCache = (state: string) =>
  SMOLVM_STATE.CACHES.map((parts) => join(state, SMOLVM_STATE.MACHINES, ...parts)).find((path) =>
    existsSync(join(path, SMOLVM_STATE.VMS)),
  );

const entries = (path: string) => (existsSync(path) ? readdirSync(path) : []);

const pausedHash = (entry: string) =>
  entry.startsWith(".") && entry.endsWith(SMOLVM_STATE.PAUSED_RESUME)
    ? entry.slice(1, -SMOLVM_STATE.PAUSED_RESUME.length)
    : undefined;

const pausedRamDir = (cache: string, vm: string) =>
  join(cache, SMOLVM_STATE.VMS, `.${vmDirHash(vm)}${SMOLVM_STATE.PAUSED_RESUME}`);

const diskLine = (point: string, item: string, value: string) =>
  process.stdout.write(`${OUTCOME.INFO} disk ${point} ${item} ${value}\n`);

const sized = (point: string, item: string, path: string) => {
  const size = kib(path);
  diskLine(point, item, `${size} KiB`);

  return size;
};

const sum = (sizes: readonly number[]) => sizes.reduce((total, size) => total + size, 0);

const sizedIn = (
  point: string,
  folder: string | undefined,
  label: (entry: string) => string | undefined,
) =>
  folder === undefined
    ? undefined
    : sum(
        entries(folder).flatMap((entry) => {
          const item = label(entry);

          return item === undefined ? [] : [sized(point, item, join(folder, entry))];
        }),
      );

const knownNames = async (run: Run) => {
  const listed = await machinesListed(run).catch(() => []);
  const names = [...new Set([...listed.map((machine) => machine.name), ...run.created])];

  return new Map(names.map((name) => [vmDirHash(name), name]));
};

const outsideKib = (point: string) =>
  sum(
    OUTSIDE_STORES.flatMap((parts) => {
      const path = join(homedir(), ...parts);

      return existsSync(path) ? [sized(point, `outside ${path}`, path)] : [];
    }),
  );

const measured = async (run: Run, point: string, label: string) => {
  const { state } = run.settings;
  const cache = smolvmCache(state);
  const vmFolder = cache === undefined ? undefined : join(cache, SMOLVM_STATE.VMS);
  const names = await knownNames(run);
  diskLine(point, "at", `${new Date().toISOString()} (${label})`);
  const rootfs = sized(point, "agent-rootfs", join(state, SMOLVM_STATE.ROOTFS));

  const seeds = sizedIn(
    point,
    cache === undefined ? undefined : join(cache, SMOLVM_STATE.SEEDS),
    (entry) => `seed ${entry}`,
  );

  const vms = sizedIn(point, vmFolder, (entry) =>
    pausedHash(entry) === undefined ? `vm ${names.get(entry) ?? `unknown ${entry}`}` : undefined,
  );

  const pausedRam = sizedIn(point, vmFolder, (entry) => {
    const hash = pausedHash(entry);

    return hash === undefined ? undefined : `paused-ram ${names.get(hash) ?? `unknown ${hash}`}`;
  });

  const rest =
    seeds === undefined || vms === undefined || pausedRam === undefined
      ? undefined
      : kib(state) - rootfs - seeds - vms - pausedRam;

  diskLine(point, "rest-of-smolvm", rest === undefined ? "unknown" : `${rest} KiB`);

  if (cache === undefined) {
    const where = `no ${SMOLVM_STATE.VMS} folder in ${SMOLVM_STATE.CACHES.map((parts) => join(state, SMOLVM_STATE.MACHINES, ...parts)).join(" or ")}`;
    diskLine(point, "vm-storage", `unknown: ${where}`);

    if (point !== BASELINE_POINT) {
      report(
        run,
        OUTCOME.FAIL,
        "vm-storage",
        `— point ${point}: smolvm's cache was not found (${where}), so seeds, VMs and paused RAM are unknown`,
      );
    }
  }

  const outside = outsideKib(point);
  const { used, avail } = dfKib(state);
  diskLine(point, "df", `Used ${used} KiB, Avail ${avail} KiB`);
  run.disk.push({ point, label, rootfs, seeds, vms, pausedRam, rest, outside, used, avail });
};

const knownKib = (size: number | undefined) => (size === undefined ? "unknown" : String(size));

const diskTable = (run: Run) => {
  heading("Disk summary (KiB; df is the true cost, du counts APFS clones in full)");
  const [baseline] = run.disk;

  for (const each of run.disk) {
    const delta = baseline === undefined ? 0 : each.used - baseline.used;

    process.stdout.write(
      `${OUTCOME.INFO} disk-summary ${each.point} rootfs=${each.rootfs} seeds=${knownKib(each.seeds)} vms=${knownKib(each.vms)} paused-ram=${knownKib(each.pausedRam)} rest=${knownKib(each.rest)} outside=${each.outside} df-used=${each.used} df-avail=${each.avail} used-since-baseline=${delta >= 0 ? "+" : ""}${delta} (${each.label})\n`,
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

const echoing = () =>
  new Promise<Listener>((resolve, reject) => {
    let hits = 0;

    const server = createServer((socket) => {
      hits += 1;
      socket.on("error", () => socket.destroy());
      socket.pipe(socket);
    });

    server.on("error", reject);
    server.listen({ host: MAC_LOOPBACK, port: 0 }, () => {
      const { port } = decodeListening(server.address());
      resolve({ port, hits: () => hits, close: () => server.close() });
    });
  });

const freeOnMac = (port: number) =>
  new Promise<boolean>((resolve) => {
    const server = createServer();
    server.once("error", () => resolve(false));
    server.listen({ host: MAC_LOOPBACK, port, exclusive: true }, () =>
      server.close(() => resolve(true)),
    );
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

const deniedLogged = async (run: Run, vm: string, address: string) => {
  const cache = smolvmCache(run.settings.state);

  if (cache === undefined) return "no smolvm cache found";
  const log = join(cache, SMOLVM_STATE.VMS, vmDirHash(vm), SMOLVM_STATE.EGRESS_DENIALS);

  if (!existsSync(log)) return "no egress-denials.log";

  return readFileSync(log, "utf8").includes(address) ? "logged by smolvm" : "not in the log";
};

const refusalWords = (reached: boolean, timedOut: boolean, controlled: boolean) => {
  if (!controlled) return "— probe never connected anywhere";

  if (reached) return "— connected";

  return timedOut ? "— timed out, not refused" : undefined;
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
  const before = listener.hits();
  const { open, timedOut, ms, words } = await connects(run, vm, host, port);
  const reached = open || listener.hits() > before;
  const logged = await deniedLogged(run, vm, host);
  const failed = refusalWords(reached, timedOut, controlled);

  checked(
    run,
    failed === undefined,
    `refused tcp ${host}:${port} (${name})`,
    failed ?? `— refused in ${seconds(ms)} (${words || "no error"}; ${logged})`,
  );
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

const roundTrip = async (run: Run, vm: string, port: number) => {
  const sent = `vespin-relay-${randomBytes(8).toString("hex")}`;
  const probe = `timeout ${WAIT.PROBE_SECONDS + 2} bash -c 'exec 3<>"/dev/tcp/$0/$1" && printf %s "$2" >&3 && timeout ${WAIT.PROBE_SECONDS} head -c "\${#2}" <&3' ${HOST_VM_GUEST_HOST_NAME} ${port} ${sent}`;
  const { value, ms } = await timed(() => ran(run, vm, probe, WAIT.PROBE_SECONDS + 5));

  return {
    echoed: value.stdout === sent,
    ms,
    words: value.stderr.trim().split("\n").at(-1) || `exit ${value.exitCode}`,
  };
};

const unboundRelayPort = async (bound: number) => {
  for (let port = GATEWAY_RELAY_PORTS.start; port <= GATEWAY_RELAY_PORTS.end; port += 1) {
    if (port !== bound && (await freeOnMac(port))) return port;
  }

  return undefined;
};

const relayProbed = async (
  run: Run,
  vm: string,
  controlled: boolean,
  bind: (port: number) => Promise<{ readonly port: number } | { readonly refused: string }>,
) => {
  const origin = await echoing();

  try {
    const relayed = await bind(origin.port);

    if ("refused" in relayed) {
      return report(
        run,
        OUTCOME.FAIL,
        "relay bound",
        `— the relay took no port: ${relayed.refused}`,
      );
    }

    const bound = relayed.port;

    const through = await roundTrip(run, vm, bound);
    checked(
      run,
      through.echoed && origin.hits() > 0,
      `relay round-trip ${HOST_VM_GUEST_HOST_NAME}:${bound} → Mac ${MAC_LOOPBACK}:${origin.port}`,
      through.echoed
        ? `— echoed in ${seconds(through.ms)}`
        : `— no echo (${through.words}; origin saw ${origin.hits()} connections)`,
    );
    const unbound = await unboundRelayPort(bound);

    if (unbound === undefined) {
      report(
        run,
        OUTCOME.FAIL,
        "refused relay port (unbound)",
        `— every other relay port is in use on this Mac`,
      );
    } else {
      const before = origin.hits();
      const stray = await roundTrip(run, vm, unbound);
      const failed = refusalWords(stray.echoed || origin.hits() > before, false, through.echoed);
      checked(
        run,
        failed === undefined,
        `refused relay port ${HOST_VM_GUEST_HOST_NAME}:${unbound} (unbound)`,
        failed ?? `— no echo, closed in ${seconds(stray.ms)} (${stray.words})`,
      );
    }

    await refusedProbe(
      run,
      vm,
      origin,
      controlled && through.echoed,
      "Mac loopback port beside the relay",
      GUEST.GATEWAY_V4,
      origin.port,
    );
  } finally {
    origin.close();
  }
};

const gatewayRelayed = (run: Run, vm: string, controlled: boolean) =>
  Effect.runPromise(
    Effect.scoped(
      Effect.flatMap(gatewayRelay(), (relay) =>
        Effect.promise(() =>
          relayProbed(run, vm, controlled, (port) =>
            Effect.runPromise(
              relay.portOf({ host: MAC_LOOPBACK, port }).pipe(
                Effect.map((bound) => ({ port: bound })),
                Effect.catchTag("GatewayRefused", ({ reason }) =>
                  Effect.succeed({ refused: reason }),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  );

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
  checked(
    run,
    !/(?:^|\s)SMOLVM_(?:PUBLISH_ADDR|EGRESS_FLOOR|EGRESS_ALLOW_PRIVATE)=/u.test(environment),
    "serve env sets no egress floor of its own",
    `smolvm serve pid ${pid}: no SMOLVM_PUBLISH_ADDR, SMOLVM_EGRESS_FLOOR or SMOLVM_EGRESS_ALLOW_PRIVATE`,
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
    await gatewayRelayed(run, vm, controlled);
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

const counterSample = async (run: Run, vm: string) =>
  Number(await readOf(run, vm, `cat ${GUEST.COUNTER}`, GUEST_READ.COUNT));

const counterAdvancing = async (run: Run, vm: string, pid: string) => {
  const alive = (await ran(run, vm, `kill -0 ${pid}`)).exitCode === 0;
  const first = await counterSample(run, vm);
  await sleep(WAIT.COUNTER_ADVANCE_MS);
  const second = await counterSample(run, vm);

  return {
    alive,
    advancing: second > first,
    detail: `pid ${pid} ${alive ? "alive" : "gone"}, counter ${first} → ${second}`,
  };
};

const execPath = (vm: string, execId: string) =>
  machinePath(vm, `execs/${encodeURIComponent(execId)}`);

const sessionStarted = async (
  run: Run,
  vm: string,
  execId: string,
  interactive: boolean,
  pidFile: string,
) =>
  answeredOk(run, "POST", machinePath(vm, "execs"), {
    body: {
      command: ["sh", "-c", `echo $$ > ${pidFile}; exec sleep 100000`],
      execId,
      interactive,
      tty: false,
      autoStart: false,
    },
  });

const sessionRead = async (run: Run, vm: string, execId: string) => {
  const answer = await called(run, "GET", `${execPath(vm, execId)}?after=0&wait=0`);

  return { answer, session: answer.status === HTTP.OK ? decodeSession(answer.body) : undefined };
};

const sessionPid = async (run: Run, vm: string, pidFile: string) => {
  const deadline = performance.now() + WAIT.SESSION_PID_MS;

  while (performance.now() < deadline) {
    const { exitCode, stdout } = await ran(run, vm, `cat ${pidFile}`);

    if (exitCode === 0 && GUEST_READ.COUNT.test(stdout.trim())) return stdout.trim();
    await sleep(WAIT.EXEC_EVERY_MS);
  }

  throw new Error(`${vm}: ${pidFile} held no pid after ${seconds(WAIT.SESSION_PID_MS)}`);
};

const quietSessionStarted = async (run: Run, vm: string, execId: string) => {
  await sessionStarted(run, vm, execId, false, GUEST.QUIET_SESSION_PID);

  return sessionPid(run, vm, GUEST.QUIET_SESSION_PID);
};

const quietSessionHeld = async (run: Run, vm: string, execId: string, pid: string) => {
  const { answer, session } = await sessionRead(run, vm, execId);
  const listed = await called(run, "GET", machinePath(vm, "execs"));
  const inGuest = await ran(run, vm, `kill -0 ${pid} && tr '\\0' ' ' < /proc/${pid}/cmdline`);
  const sessionRunning = session?.state === SESSION_STATE.RUNNING && !session.done;
  const processAlive = inGuest.exitCode === 0 && inGuest.stdout.includes("sleep");
  checked(
    run,
    sessionRunning && processAlive && listed.body.includes(execId),
    QUIET_SESSION,
    `— exec ${execId}: ${session === undefined ? `GET answered ${answer.status}` : JSON.stringify(session)}; ${listed.body.includes(execId) ? "listed" : "not listed"} in GET execs; pid ${pid} from before the pause ${processAlive ? `alive (${inGuest.stdout.trim()})` : "gone"}`,
  );
  await called(run, "DELETE", execPath(vm, execId));
};

const sessionAfterResume = async (run: Run, vm: string, execId: string) => {
  const { answer, session } = await sessionRead(run, vm, execId);

  const read = session === undefined ? `answered ${answer.status}` : JSON.stringify(session);

  const listed = await called(run, "GET", machinePath(vm, "execs"));
  const alive = (await ran(run, vm, `kill -0 "$(cat ${GUEST.SESSION_PID})"`)).exitCode === 0;
  report(
    run,
    OUTCOME.INFO,
    "exec-session-across-pause",
    `— interactive: true and unread, so smolvm kills it once nobody reads it for its detach grace (120 s); this pause lasts seconds, so the line shows only how such a session reads after one resume and asserts nothing. Process ${alive ? "ALIVE" : "gone"} after resume; GET execs/${execId} ${read}; GET execs ${listed.status} ${listed.body.trim().slice(0, 300)}`,
  );
  await called(run, "DELETE", execPath(vm, execId));
};

const runtimeOf = async (run: Run, vm: string) => (await machineOf(run, vm))?.runtime ?? undefined;

const pauseResume = async (run: Run, vm: string) => {
  heading("Pause and resume, started as the daemon starts (no branchable)");
  const token = randomBytes(8).toString("hex");
  const pid = await workload(run, vm, token);
  const execId = `${NAME_PREFIX}-${run.settings.runId}-session`;
  await sessionStarted(run, vm, execId, true, GUEST.SESSION_PID);
  const quietId = `${NAME_PREFIX}-${run.settings.runId}-quiet`;
  const quietPid = await guarded(run, QUIET_SESSION, () => quietSessionStarted(run, vm, quietId));
  const boot = await bootId(run, vm);
  const runtimeBefore = await runtimeOf(run, vm);

  const usedBefore = dfKib(run.settings.state).used;

  const pause = await timed(() => answeredOk(run, "POST", machinePath(vm, "pause")));

  const cache = smolvmCache(run.settings.state);
  report(
    run,
    OUTCOME.INFO,
    "paused-ram-image",
    `— ${cache === undefined ? "no smolvm cache found" : `${kib(pausedRamDir(cache, vm))} KiB du`}, df Used +${dfKib(run.settings.state).used - usedBefore} KiB across the pause (${VM_SIZE.MEMORY_MB} MiB RAM)`,
  );

  const paused = await machineOf(run, vm);
  checked(
    run,
    paused?.state === MACHINE_STATE.PAUSED,
    "pause",
    `took ${seconds(pause.ms)}, state ${paused?.state} (${VM_SIZE.MEMORY_MB} MiB RAM)`,
  );
  await measured(run, "1b", "first VM paused");

  const resume = await timed(() => answeredOk(run, "POST", machinePath(vm, "resume")));

  const ready = await timed(() => answersExec(run, vm));
  checked(
    run,
    true,
    "resume",
    `200 after ${seconds(resume.ms)}, first exec answered ${seconds(ready.ms)} later`,
  );
  checked(run, (await bootId(run, vm)) === boot, "resume keeps boot_id", boot);
  const runtimeAfter = await runtimeOf(run, vm);
  const startBefore = runtimeBefore?.startTime ?? undefined;
  const startAfter = runtimeAfter?.startTime ?? undefined;
  checked(
    run,
    startBefore !== undefined &&
      startAfter !== undefined &&
      String(startBefore) !== String(startAfter),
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
  await sessionAfterResume(run, vm, execId);

  if (quietPid !== undefined)
    await guarded(run, QUIET_SESSION, () => quietSessionHeld(run, vm, quietId, quietPid));

  return token;
};

const stoppedWhilePaused = async (run: Run, vm: string, token: string) => {
  heading("Paused VM stopped, then started: the second half of the daemon's 409 fallback");
  report(
    run,
    OUTCOME.INFO,
    "resume answers 409 on a lost RAM image",
    "— untested live: smolvm documents no way to lose a paused RAM image on demand",
  );
  const boot = await bootId(run, vm);
  await answeredOk(run, "POST", machinePath(vm, "pause"));
  const stop = await timed(() => answeredOk(run, "POST", machinePath(vm, "stop")));
  checked(run, true, "stop a paused VM", `took ${seconds(stop.ms)}`);

  const start = await timed(async () => {
    await started(run, vm, false);
    await answersExec(run, vm);
  });

  checked(
    run,
    (await bootId(run, vm)) !== boot,
    "start after a paused stop boots cold",
    `first exec answered ${seconds(start.ms)} after start`,
  );
  checked(run, await fileHeld(run, vm, token), "disk survives a paused stop", GUEST.FILE);
};

const branchFrom = async (run: Run, seed: string, token: string, pid: string) => {
  heading("Branch from a branchable seed VM");
  const child = `${NAME_PREFIX}-${run.settings.runId}-branch`;
  run.created.push(child);

  const branch = await timed(() =>
    answeredOk(run, "POST", machinePath(seed, "branches"), {
      body: { name: child },
      within: DEADLINE.BOOT_MS,
    }),
  );

  const ready = await timed(() => answersExec(run, child));
  checked(
    run,
    true,
    "branch",
    `200 after ${seconds(branch.ms)}, child answered an exec ${seconds(ready.ms)} later`,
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

const checkpointCaptured = async (run: Run, seed: string, file: string) =>
  new Promise<void>((resolve, reject) => {
    const path = machinePath(seed, "checkpoint");
    const { signal, late } = deadlineOf(run, "POST", path, { within: DEADLINE.BOOT_MS });

    const sent = request(
      { socketPath: run.settings.socket, path, method: "POST", signal },
      (response) => {
        if (response.statusCode !== HTTP.OK) {
          reject(new Error(`checkpoint answered ${response.statusCode}`));
          response.resume();

          return;
        }

        pipeline(response, createWriteStream(file)).then(resolve, (cause: unknown) =>
          reject(late(cause)),
        );
      },
    );

    sent.on("error", (cause) => reject(late(cause)));
    sent.end();
  });

const checkpointRestored = async (run: Run, name: string, file: string) =>
  new Promise<void>((resolve, reject) => {
    const path = machinePath(name, "checkpoint");
    const { signal, late } = deadlineOf(run, "PUT", path, { within: DEADLINE.BOOT_MS });

    const sent = request(
      {
        socketPath: run.settings.socket,
        path,
        method: "PUT",
        signal,
        headers: {
          "content-type": "application/octet-stream",
          "content-length": statSync(file).size,
        },
      },
      (response) =>
        buffer(response).then(
          (answered) =>
            response.statusCode === HTTP.OK
              ? resolve()
              : reject(
                  new Error(
                    `restore answered ${response.statusCode}: ${answered.toString("utf8")}`,
                  ),
                ),
          (cause: unknown) => reject(late(cause)),
        ),
    );

    sent.on("error", (cause) => reject(late(cause)));
    pipeline(createReadStream(file), sent).catch((cause: unknown) => reject(late(cause)));
  });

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
  const restoredName = `${NAME_PREFIX}-${run.settings.runId}-restored`;
  run.created.push(restoredName);
  const restore = await timed(() => checkpointRestored(run, restoredName, file));
  const ready = await timed(() => answersExec(run, restoredName));
  checked(
    run,
    true,
    "restore",
    `took ${seconds(restore.ms)}, first exec ${seconds(ready.ms)} later`,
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

const appMachines = async (run: Run, within: number) =>
  (await machinesListed(run, { within }))
    .map((machine) => machine.name)
    .filter(
      (name) =>
        !name.startsWith(`${NAME_PREFIX}-`) && !name.startsWith(SMOLVM_STATE.SEED_BUILDER_PREFIX),
    );

const vmFolders = (run: Run, name: string) => {
  const cache = smolvmCache(run.settings.state);

  return cache === undefined
    ? undefined
    : [join(cache, SMOLVM_STATE.VMS, vmDirHash(name)), pausedRamDir(cache, name)];
};

const archiveWatched = async (run: Run, before: readonly string[]) => {
  const started = performance.now();
  const left = () => started + WAIT.ARCHIVE_MS - performance.now();
  let gone: { names: readonly string[]; ms: number } | undefined;

  while (left() > 0) {
    if (gone === undefined) {
      const now = await appMachines(run, left());
      const names = before.filter((name) => !now.includes(name));
      gone = names.length === 0 ? undefined : { names, ms: performance.now() - started };
    }

    const [only] = gone?.names ?? [];
    const folders = gone?.names.length === 1 && only !== undefined ? vmFolders(run, only) : [];

    if (gone !== undefined && !(folders ?? []).some((folder) => existsSync(folder))) {
      return { gone, ms: performance.now() - started };
    }

    await sleep(Math.max(0, Math.min(WAIT.ARCHIVE_EVERY_MS, left())));
  }

  return { gone, ms: performance.now() - started };
};

const archiveDiskReported = (run: Run, name: string, kibBefore: number | undefined) => {
  const folders = vmFolders(run, name);

  if (folders === undefined || kibBefore === undefined) {
    return report(
      run,
      OUTCOME.FAIL,
      "archive frees the VM's disk",
      `— unknown, smolvm's cache folder was not found under ${run.settings.state}`,
    );
  }

  const standing = folders.filter((folder) => existsSync(folder));

  checked(
    run,
    standing.length === 0,
    "archive frees the VM's disk",
    standing.length === 0
      ? `${name}'s folders are gone (${kibBefore} KiB by du before the archive)`
      : `still on disk: ${standing.join(", ")}`,
  );
};

const archiveStep = async (run: Run) => {
  heading("Archive in the app deletes its VM");
  const before = await appMachines(run, DEADLINE.CALL_MS);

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

  const kibBefore = new Map(
    before.map((name) => {
      const folders = vmFolders(run, name);

      return [name, folders === undefined ? undefined : sum(folders.map(kib))];
    }),
  );

  process.stdout.write(`The app's VMs now: ${before.join(", ")}\n`);
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  prompt.on("SIGINT", () => interruptedBy(run));

  const answer = await prompt
    .question(
      "Archive exactly one host agent in the app and nothing else, then press Enter at once (s then Enter skips): ",
      { signal: run.stop.signal },
    )
    .catch(() => {
      throw interrupted();
    })
    .finally(() => prompt.close());

  if (answer.trim() === "s") return report(run, OUTCOME.INFO, "archive", "— skipped at the prompt");
  const { gone, ms } = await archiveWatched(run, before);
  const dfAfter = dfKib(run.settings.state);
  const [only] = gone?.names ?? [];

  if (gone === undefined || only === undefined) {
    report(
      run,
      OUTCOME.FAIL,
      "archive deletes the VM within 5 minutes",
      `— no VM left smolvm's list in ${seconds(ms)}`,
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
      `${only} left smolvm's list ${seconds(gone.ms)} after Enter`,
    );
    archiveDiskReported(run, only, kibBefore.get(only));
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

  const listed = await machinesListed(run, {
    within: DEADLINE.CLEANUP_MS,
    whileStopping: true,
  }).then(
    (machines) => machines.map((machine) => machine.name),
    (cause: unknown) => new Error(failureWords(cause)),
  );

  if (listed instanceof Error) {
    return report(
      run,
      OUTCOME.FAIL,
      "cleanup",
      `— unconfirmed, smolvm's machine list failed (${listed.message}); still owned: ${run.created.join(", ")}`,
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
  const { version } = decodeHealth(await answeredOk(run, "GET", "/health"));
  checked(
    run,
    version.replace(/^v/u, "") === SMOLVM_VERSION,
    "smolvm serve version",
    `${version} at ${run.settings.socket} (the host app pins ${SMOLVM_VERSION})`,
  );
  report(run, OUTCOME.INFO, "image", run.settings.image);
  report(run, OUTCOME.INFO, "VM size", `${VM_SIZE.CPUS} vCPU, ${VM_SIZE.MEMORY_MB} MiB`);
};

const firstVm = async (run: Run) => {
  heading("First VM");
  const create = await timed(() => created(run, "first"));
  const vm = create.value;
  const start = await timed(() => started(run, vm, false));
  const ready = await timed(() => answersExec(run, vm));
  checked(
    run,
    true,
    "first VM",
    `create ${seconds(create.ms)}, start ${seconds(start.ms)} (pulls the image if new), first exec ${seconds(ready.ms)} later`,
  );
  await measured(run, "1", "first VM pulled the image and ran");

  return vm;
};

const seedVm = async (run: Run) => {
  heading("Second VM, a branchable seed");
  const create = await timed(() => created(run, "seed"));
  const seed = create.value;
  const start = await timed(() => started(run, seed, true));
  await answersExec(run, seed);
  checked(
    run,
    true,
    "seed VM",
    `create ${seconds(create.ms)}, branchable start ${seconds(start.ms)}`,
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

  const run: Run = {
    settings,
    created: [],
    disk: [],
    scratch: mkdtempSync(join(tmpdir(), "vespin-reproof-")),
    stop: new AbortController(),
    failures: 0,
  };

  process.on("SIGINT", () => interruptedBy(run));

  try {
    await steps(run);
  } catch (cause) {
    report(run, OUTCOME.FAIL, "stopped early", failureWords(cause));
  } finally {
    await cleanedUp(run).catch((cause: unknown) =>
      report(run, OUTCOME.FAIL, "cleanup", failureWords(cause)),
    );
    rmSync(run.scratch, { recursive: true, force: true });
  }

  diskTable(run);
  process.stdout.write(`\n${run.failures === 0 ? "ALL PASSED" : `${run.failures} FAILED`}\n`);

  if (run.stop.signal.aborted) process.exitCode = INTERRUPTED_EXIT;
  else process.exitCode = run.failures === 0 ? 0 : 1;
};

await main();
