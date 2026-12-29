import { formatBytes } from "@repo/features/number-format";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { MAC_PROCESS_KIND, type MacProcess, type MacProcessKind } from "@repo/host/contract";
import type { ResourceGroup, ResourceRow } from "@repo/ui";

const KIND_NAME: Partial<Record<MacProcessKind, string>> = {
  [MAC_PROCESS_KIND.MAIN]: "Main",
  [MAC_PROCESS_KIND.RENDERER]: "Renderer",
  [MAC_PROCESS_KIND.GPU]: "GPU",
  [MAC_PROCESS_KIND.HOST]: "Host",
};

const VESPIN_PARTS: readonly { name: string; kinds: readonly MacProcessKind[] }[] = [
  { name: "Window", kinds: [MAC_PROCESS_KIND.RENDERER] },
  { name: "Background", kinds: [MAC_PROCESS_KIND.MAIN, MAC_PROCESS_KIND.HOST] },
  { name: "Graphics", kinds: [MAC_PROCESS_KIND.GPU] },
  { name: "Helpers", kinds: [MAC_PROCESS_KIND.UTILITY, MAC_PROCESS_KIND.CHILD] },
];

export interface MacResourcesView {
  readonly groups: readonly ResourceGroup[];
  readonly text: string;
}

function figures(processes: readonly MacProcess[]) {
  return {
    cpu: `${processes.reduce((sum, each) => sum + each.cpu, 0).toFixed(1)}%`,
    memory: formatBytes(processes.reduce((sum, each) => sum + each.memory, 0)),
  };
}

function group(
  name: string,
  processes: readonly MacProcess[],
  rows: readonly ResourceRow[],
): ResourceGroup {
  return { name, ...figures(processes), rows };
}

function treeLines(processes: readonly MacProcess[]): string[] {
  const answered = new Set(processes.map((each) => each.pid));
  const children = new Map<number | undefined, MacProcess[]>();

  for (const each of processes) {
    const parent = each.parent !== undefined && answered.has(each.parent) ? each.parent : undefined;
    const siblings = children.get(parent);

    if (siblings === undefined) children.set(parent, [each]);
    else siblings.push(each);
  }

  const lines: string[] = [];

  const walk = (parent: number | undefined) => {
    const siblings = children.get(parent) ?? [];

    for (const each of [...siblings].sort((a, b) => b.memory - a.memory)) {
      const { cpu, memory } = figures([each]);
      const name = KIND_NAME[each.kind] ?? each.name;

      lines.push(
        `${name} ${cpu} ${memory} (pid=${each.pid} ppid=${each.ppid} cmd=${each.command})`,
      );
      walk(each.pid);
    }
  };

  walk(undefined);

  return lines;
}

export function macResourcesView(processes: readonly MacProcess[]): MacResourcesView {
  if (processes.length === 0) return { groups: [], text: "" };

  const own = processes.filter((each) => each.kind !== MAC_PROCESS_KIND.COMMAND);
  const commands = processes.filter((each) => each.kind === MAC_PROCESS_KIND.COMMAND);

  const vespin = group(
    PRODUCT_NAME,
    own,
    VESPIN_PARTS.map(({ name, kinds }) => ({
      key: name,
      name,
      ...figures(own.filter((each) => kinds.includes(each.kind))),
    })),
  );

  const agents = group(
    "Agent commands",
    commands,
    [...commands]
      .sort((a, b) => b.cpu - a.cpu)
      .map((each) => ({ key: String(each.pid), name: each.name, ...figures([each]) })),
  );

  const sections = [
    { group: vespin, processes: own },
    ...(commands.length === 0 ? [] : [{ group: agents, processes: commands }]),
  ];

  return {
    groups: sections.map((each) => each.group),
    text: sections
      .flatMap(({ group: { name, cpu, memory }, processes: listed }) => [
        `${name} ${cpu} ${memory}`,
        ...treeLines(listed),
      ])
      .join("\n"),
  };
}
