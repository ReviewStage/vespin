import { appProcesses, readProcessTable } from "@repo/host";
import { MAC_PROCESS_KIND } from "@repo/host/contract";
import { expect, it } from "vitest";
import { macResourcesView } from "./mac-resources-view.js";

const TABLE = `
  10   1   5.0 204800 /Applications/Vespin.app/Contents/MacOS/Vespin
  11  10  10.0 307200 Vespin Helper (Renderer)
  12  10   0.5   2048 /bin/zsh
  20  10   0.0   2048 /bin/zsh
  21  20   1.0  10240 python3
  22  21 100.0  20480 ffmpeg
  30  10   0.0   2048 /bin/zsh
  31  30  50.0  10240 node
  99   1  80.0  10240 other-app
`;

function view(commands: readonly number[]) {
  const processes = appProcesses({
    table: readProcessTable(TABLE),
    main: 10,
    host: undefined,
    electron: new Map([[11, { kind: MAC_PROCESS_KIND.RENDERER, name: "Renderer" }]]),
    commands: new Set(commands),
  });

  return macResourcesView(processes);
}

const listed = (commands: readonly number[]) =>
  view(commands).groups.map(({ name, cpu, memory, rows }) => [
    [name, cpu, memory],
    ...rows.map((row) => [row.name, row.cpu, row.memory]),
  ]);

const VESPIN = [
  ["Vespin", "15.5%", "526 MB"],
  ["Window", "10.0%", "315 MB"],
  ["Background", "5.0%", "210 MB"],
  ["Graphics", "0.0%", "0 B"],
  ["Helpers", "0.5%", "2.1 MB"],
];

it("totals Vespin apart from agents' commands, and copies the whole process tree", () => {
  expect(listed([20, 30])).toEqual([
    VESPIN,
    [
      ["Agent commands", "151.0%", "46 MB"],
      ["ffmpeg", "100.0%", "21 MB"],
      ["node", "50.0%", "10 MB"],
      ["python3", "1.0%", "10 MB"],
      ["zsh", "0.0%", "2.1 MB"],
      ["zsh", "0.0%", "2.1 MB"],
    ],
  ]);

  expect(
    view([20, 30])
      .text.split("\n")
      .map((line) => line.split(" (pid")[0]),
  ).toEqual([
    "Vespin 15.5% 526 MB",
    "Renderer 10.0% 315 MB",
    "Main 5.0% 210 MB",
    "zsh 0.5% 2.1 MB",
    "Agent commands 151.0% 46 MB",
    "zsh 0.0% 2.1 MB",
    "python3 1.0% 10 MB",
    "ffmpeg 100.0% 21 MB",
    "zsh 0.0% 2.1 MB",
    "node 50.0% 10 MB",
  ]);
});

it("shows no Agent commands while none run", () => {
  expect(view([]).groups.map((group) => group.name)).toEqual(["Vespin"]);
});
