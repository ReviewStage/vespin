import { SANDBOX_PROVIDER } from "@repo/wire";
import {
  type CommandResult,
  type CreateInstanceOptions,
  defineProvider,
  type InstanceInfo,
  type Provider,
} from "computesdk";
import { Option, Schema } from "effect";

export interface HostVmCreate {
  readonly vcpus: number | undefined;
  readonly tags: Readonly<Record<string, string>>;
}

export interface HostVmRunAsk {
  readonly cwd?: string | undefined;
  readonly timeoutMs?: number | undefined;
}

export interface HostVmRan {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

export interface HostVmInfo {
  readonly running: boolean;
  readonly startedAt: Date;
  readonly tags: Readonly<Record<string, string>>;
}

export interface HostVmDriver {
  readonly create: (name: string, ask: HostVmCreate) => Promise<void>;
  readonly holds: (name: string) => Promise<boolean>;
  readonly names: () => Promise<readonly string[]>;
  readonly destroy: (name: string) => Promise<void>;
  readonly run: (name: string, command: string, ask: HostVmRunAsk) => Promise<HostVmRan>;
  readonly info: (name: string) => Promise<HostVmInfo>;
  readonly pause: (name: string) => Promise<void>;
  readonly resume: (name: string) => Promise<void>;
  readonly writeFile: (name: string, path: string, contents: Uint8Array) => Promise<void>;
  readonly unnamed: () => Error;
  readonly noPorts: () => Error;
}

interface HostVmHandle {
  readonly name: string;
}

const sizedOf = Schema.decodeUnknownOption(Schema.Struct({ vcpus: Schema.Number }));

const tagsOf = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.String));

const NO_TAGS: Readonly<Record<string, string>> = {};

function quoted(path: string): string {
  return `'${path.replaceAll("'", `'\\''`)}'`;
}

function handled(name: string) {
  return { instance: { name } satisfies HostVmHandle, instanceId: name };
}

export function hostVmProvider(driver: HostVmDriver): Provider {
  const created = async (options: CreateInstanceOptions | undefined) => {
    const name = options?.name;

    if (name === undefined || name === "") throw driver.unnamed();

    await driver.create(name, {
      vcpus: Option.getOrUndefined(sizedOf(options))?.vcpus,
      tags: Option.getOrElse(tagsOf(options?.metadata ?? {}), () => NO_TAGS),
    });

    return handled(name);
  };

  const ran = async (
    handle: HostVmHandle,
    command: string,
    options: HostVmRunAsk,
  ): Promise<CommandResult> => {
    const startedAt = Date.now();
    const read = await driver.run(handle.name, command, options);

    return { ...read, durationMs: Date.now() - startedAt };
  };

  const infoOf = async (handle: HostVmHandle): Promise<InstanceInfo> => {
    const read = await driver.info(handle.name);

    return {
      id: handle.name,
      provider: SANDBOX_PROVIDER.HOST,
      status: read.running ? "running" : "stopped",
      createdAt: read.startedAt,
      timeout: 0,
      metadata: { ...read.tags },
    };
  };

  return defineProvider<HostVmHandle>({
    name: SANDBOX_PROVIDER.HOST,
    sizes: (_config, profile) => ({ status: "supported", nativeOptions: { vcpus: profile.vcpus } }),
    methods: {
      instances: {
        create: (_config, options) => created(options),
        getById: async (_config, name) => ((await driver.holds(name)) ? handled(name) : null),
        list: async () => (await driver.names()).map(handled),
        destroy: (_config, name) => driver.destroy(name),
        runCommand: (handle, command, options) =>
          ran(handle, command, {
            ...(options?.cwd === undefined ? undefined : { cwd: options.cwd }),
            ...(options?.timeout === undefined ? undefined : { timeoutMs: options.timeout }),
          }),
        getInfo: infoOf,
        getUrl: () => Promise.reject(driver.noPorts()),
        pause: (handle) => driver.pause(handle.name),
        resume: (handle) => driver.resume(handle.name),
        pauseCapabilities: { memory: false },
        filesystem: {
          readFile: async (handle, path, runCommand) =>
            (await runCommand(handle, `cat -- ${quoted(path)}`)).stdout,
          writeFile: (handle, path, content) =>
            driver.writeFile(handle.name, path, new TextEncoder().encode(content)),
          mkdir: async (handle, path, runCommand) => {
            await runCommand(handle, `mkdir -p -- ${quoted(path)}`);
          },
          readdir: async () => [],
          exists: async (handle, path, runCommand) =>
            (await runCommand(handle, `test -e ${quoted(path)}`)).exitCode === 0,
          remove: async (handle, path, runCommand) => {
            await runCommand(handle, `rm -rf -- ${quoted(path)}`);
          },
        },
      },
    },
  })({});
}
