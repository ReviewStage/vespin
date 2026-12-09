import { describe, expect, it } from "vitest";

import { nodeDownloadProblems } from "./agent-pins.ts";

const X64 = {
  name: "NODE_LINUX_PINS.x64",
  stage: "node-amd64",
  archive: "https://nodejs.org/dist/v1/node-v1-linux-x64.tar.gz",
  sha256: "aaaa",
};
const ARM64 = {
  name: "NODE_LINUX_PINS.arm64",
  stage: "node-arm64",
  archive: "https://nodejs.org/dist/v1/node-v1-linux-arm64.tar.gz",
  sha256: "bbbb",
};

const stage = (name: string, node: typeof X64, from = "scratch"): string =>
  `FROM ${from} AS ${name}\nADD --checksum=sha256:${node.sha256} \\\n    ${node.archive} /node.tar.gz\n`;

describe("nodeDownloadProblems", () => {
  it("names each Node archive that its own architecture's stage doesn't download", () => {
    const swapped = `${stage("node-amd64", ARM64)}\n${stage("node-arm64", X64)}\nFROM node-\${TARGETARCH} AS node\n`;
    expect(nodeDownloadProblems(swapped, [X64, ARM64])).toEqual([
      `apps/web/agent-image/host.Dockerfile's node-amd64 stage downloads no NODE_LINUX_PINS.x64: ${X64.archive} at aaaa`,
      `apps/web/agent-image/host.Dockerfile's node-arm64 stage downloads no NODE_LINUX_PINS.arm64: ${ARM64.archive} at bbbb`,
    ]);
  });

  it("reads a stage whose FROM line carries flags before its image", () => {
    const flagged = `${stage("node-amd64", X64, "--platform=linux/amd64 scratch")}\n${stage("node-arm64", ARM64, "--platform=linux/arm64 scratch")}`;
    expect(nodeDownloadProblems(flagged, [X64, ARM64])).toEqual([]);
  });

  it("names a Node archive whose stage the Dockerfile lacks", () => {
    expect(nodeDownloadProblems(stage("node-amd64", X64), [X64, ARM64])).toEqual([
      "apps/web/agent-image/host.Dockerfile has no node-arm64 stage for NODE_LINUX_PINS.arm64",
    ]);
  });
});
