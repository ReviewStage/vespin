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
    strategy:
      matrix:
        runner: [ubuntu-24.04, ubuntu-24.04-arm]
    with:
      runs-on: \${{ matrix.runner }}
      setup: ./scripts/bootstrap.sh
`;
    expect(runnerProblems(workflow)).toEqual([]);
  });

  it("names a larger runner in any form, a group, a list no one label, one a called workflow is handed, and an include no label can be read from can be read from", () => {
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
  called:
    uses: owner/repository/.github/workflows/fix.yml@v2
    with:
      runs-on: ubuntu-24.04-16core
  expanded:
    runs-on: \${{ matrix.runner }}
    strategy:
      matrix:
        runner: [ubuntu-latest]
        include: \${{ fromJSON(inputs.runners) }}
`;
    expect(runnerProblems(workflow)).toEqual([
      'large: runs-on "macos-15-xlarge"',
      'flow: runs-on "ubuntu-24.04-16core"',
      'grouped: runs-on {"group":"big"}',
      'listed: runs-on ["self-hosted","linux"]',
      'called: with.runs-on "ubuntu-24.04-16core"',
      `expanded: runs-on "\${{ fromJSON(inputs.runners) }}"`,
    ]);
  });
});
