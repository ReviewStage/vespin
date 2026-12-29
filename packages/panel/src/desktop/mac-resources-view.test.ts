import { appProcesses, readProcessTable } from "@repo/host";
import { MAC_PROCESS_KIND } from "@repo/host/contract";
import { RESOURCE_SORT, type ResourceRow } from "@repo/ui";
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

const listed = (rows: readonly ResourceRow[] = []) =>
  rows.map(({ name, depth, cpu }) => [name, depth, cpu]);

it("keeps agents' commands out of the app's headline and rows, in a section with its own totals", () => {
  const { cpu, memory, rows, commands, text } = view([20, 30]);

  expect({ cpu, memory }).toEqual({ cpu: "15.5%", memory: "526 MB" });
  expect(listed(rows)).toEqual([
    ["Renderer", 0, "10.0%"],
    ["Main", 0, "5.0%"],
    ["zsh", 1, "0.5%"],
  ]);
  expect(commands).toMatchObject({ name: "Agent commands", cpu: "151.0%", memory: "46 MB" });
  expect(listed(commands?.rows)).toEqual([
    ["zsh", 0, "0.0%"],
    ["python3", 1, "1.0%"],
    ["ffmpeg", 2, "100.0%"],
    ["zsh", 0, "0.0%"],
    ["node", 1, "50.0%"],
  ]);
  expect(text).toContain("\nAgent commands 151.0% 46 MB\nzsh 0.0%");
});

it("shows no Agent commands section while none run", () => {
  expect(view([]).commands).toBeUndefined();
});
