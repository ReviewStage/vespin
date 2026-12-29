import { appProcesses, readProcessTable } from "@repo/host";
import { MAC_PROCESS_KIND } from "@repo/host/contract";
import { RESOURCE_SORT } from "@repo/ui";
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

  return macResourcesView(processes, RESOURCE_SORT.CPU);
}

it("totals agents' commands under their own row, apart from the app's headline", () => {
  const { cpu, memory, rows, text } = view([20, 30]);

  expect({ cpu, memory }).toEqual({ cpu: "15.5%", memory: "526 MB" });
  expect(rows.map(({ name, depth, cpu }) => [name, depth, cpu])).toEqual([
    ["Agent commands", 0, "151.0%"],
    ["zsh", 1, "0.0%"],
    ["python3", 2, "1.0%"],
    ["ffmpeg", 3, "100.0%"],
    ["zsh", 1, "0.0%"],
    ["node", 2, "50.0%"],
    ["Renderer", 0, "10.0%"],
    ["Main", 0, "5.0%"],
    ["zsh", 1, "0.5%"],
  ]);
  expect(text).toContain("Agent commands 151.0% 46 MB\n");
});

it("shows no Agent commands row while none run", () => {
  expect(view([]).rows.map(({ name }) => name)).not.toContain("Agent commands");
});
