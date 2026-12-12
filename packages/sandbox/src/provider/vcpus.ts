import { Sailbox } from "@sailresearch/sdk";
import { Sandbox as VercelSandbox } from "@vercel/sandbox";
import { Option, Schema } from "effect";
import type { SandboxVcpusReader } from "../compute-sandbox.js";

const instaboxReported = Schema.decodeUnknownOption(Schema.Struct({ vcpus: Schema.Number }));

export const vercelVcpusOf: SandboxVcpusReader = (instance) => {
  const sandbox: unknown = instance.getInstance();

  return sandbox instanceof VercelSandbox ? sandbox.vcpus : undefined;
};

export const sailVcpusOf: SandboxVcpusReader = (instance) => {
  const sailbox: unknown = instance.getInstance();

  return sailbox instanceof Sailbox ? sailbox.vcpuCount : undefined;
};

export const instaboxVcpusOf: SandboxVcpusReader = (_instance, info) =>
  Option.getOrUndefined(Option.map(instaboxReported(info.metadata), ({ vcpus }) => vcpus));
