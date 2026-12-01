import { describe, expect, it } from "vitest";

import { runnerProblems } from "./standard-runners.ts";

describe("runnerProblems", () => {
  it("passes standard labels however the matrix spells them, and step text never counts as a label", () => {
    const workflow = `
jobs:
  plain:
    runs-on: ubuntu-slim
  matrixed:
    runs-on: "\${{ matrix.runner }}"
    strategy:
      matrix:
        include:
          - target: linux
            runner: ubuntu-24.04
          - { target: mac, runner: macos-15 }
    steps:
      - run: |
          echo "Build runner: $RUNNER_OS"
  called:
    uses: ./.github/workflows/other.yml
`;
    expect(runnerProblems(workflow)).toEqual([]);
  });

  it("names a larger runner in any form, a group, and a list no one label can be read from", () => {
    const workflow = `
jobs:
  large:
    runs-on: macos-15-xlarge
  flow:
    runs-on: \${{ matrix.runner }}
    strategy:
      matrix:
        runner: [ubuntu-24.04]
        include:
          - { target: arm, runner: ubuntu-24.04-16core }
  grouped:
    runs-on:
      group: big
  listed:
    runs-on: [self-hosted, linux]
`;
    expect(runnerProblems(workflow)).toEqual([
      'large: "macos-15-xlarge"',
      'flow: "ubuntu-24.04-16core"',
      'grouped: {"group":"big"}',
      'listed: ["self-hosted","linux"]',
    ]);
  });
});
