import { SANDBOX_VCPU_SIZES, type SandboxVcpus } from "@repo/features/sandbox-size";
import { Sailbox } from "@sailresearch/sdk";
import { Sandbox as VercelSandbox } from "@vercel/sandbox";
import { Option, Schema } from "effect";
import type { SandboxVcpusReader } from "../compute-sandbox.js";

const instaboxReported = Schema.decodeUnknownOption(Schema.Struct({ vcpus: Schema.Number }));

function offeredOf(vcpus: number | undefined): SandboxVcpus | undefined {
  return SANDBOX_VCPU_SIZES.find((size) => size === vcpus);
}

export const vercelVcpusOf: SandboxVcpusReader = (instance) => {
  const sandbox: unknown = instance.getInstance();

  return sandbox instanceof VercelSandbox ? offeredOf(sandbox.vcpus) : undefined;
};

export const sailVcpusOf: SandboxVcpusReader = (instance) => {
  const sailbox: unknown = instance.getInstance();

  return sailbox instanceof Sailbox ? offeredOf(sailbox.vcpuCount) : undefined;
};

export const instaboxVcpusOf: SandboxVcpusReader = (_instance, info) =>
  offeredOf(
    Option.getOrUndefined(Option.map(instaboxReported(info.metadata), ({ vcpus }) => vcpus)),
  );
