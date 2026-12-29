import { formatBytes } from "@repo/features/number-format";
import { MAC_PROCESS_KIND, type MacProcess, type MacProcessKind } from "@repo/host/contract";
import { RESOURCE_SORT, type ResourceRow, type ResourceSection, type ResourceSort } from "@repo/ui";

const KIND_NAME: Partial<Record<MacProcessKind, string>> = {
  [MAC_PROCESS_KIND.MAIN]: "Main",
  [MAC_PROCESS_KIND.RENDERER]: "Renderer",
  [MAC_PROCESS_KIND.GPU]: "GPU",
  [MAC_PROCESS_KIND.HOST]: "Host",
};

const COMMANDS_NAME = "Agent commands";

export interface MacResourcesView {
  readonly rows: readonly ResourceRow[];
  readonly commands: ResourceSection | undefined;
  readonly cpu: string;
  readonly memory: string;
  readonly text: string;
}

function cpuWords(percent: number): string {
  return `${percent.toFixed(1)}%`;
}

function compare(sort: ResourceSort): (a: MacProcess, b: MacProcess) => number {
  if (sort === RESOURCE_SORT.NAME) return (a, b) => nameOf(a).localeCompare(nameOf(b));

  if (sort === RESOURCE_SORT.CPU) return (a, b) => b.cpu - a.cpu;

  return (a, b) => b.memory - a.memory;
}

function nameOf(each: MacProcess): string {
  return KIND_NAME[each.kind] ?? each.name;
}

function section(processes: readonly MacProcess[], sort: ResourceSort) {
  const answered = new Set(processes.map((each) => each.pid));
  const children = new Map<number | undefined, MacProcess[]>();

  for (const each of processes) {
    const parent = each.parent !== undefined && answered.has(each.parent) ? each.parent : undefined;
    const siblings = children.get(parent);

    if (siblings === undefined) children.set(parent, [each]);
    else siblings.push(each);
  }

  const order = compare(sort);
  const rows: ResourceRow[] = [];
  const lines: string[] = [];

  const walk = (parent: number | undefined, depth: number) => {
    for (const each of [...(children.get(parent) ?? [])].sort(order)) {
      const row = {
        key: String(each.pid),
        name: nameOf(each),
        depth,
        cpu: cpuWords(each.cpu),
        memory: formatBytes(each.memory),
      };

      rows.push(row);
      lines.push(
        `${row.name} ${row.cpu} ${row.memory} (pid=${each.pid} ppid=${each.ppid} cmd=${each.command})`,
      );
      walk(each.pid, depth + 1);
    }
  };

  walk(undefined, 0);

  return {
    rows,
    lines,
    cpu: cpuWords(processes.reduce((sum, each) => sum + each.cpu, 0)),
    memory: formatBytes(processes.reduce((sum, each) => sum + each.memory, 0)),
  };
}

export function macResourcesView(
  processes: readonly MacProcess[],
  sort: ResourceSort,
): MacResourcesView {
  const isCommand = (each: MacProcess) => each.kind === MAC_PROCESS_KIND.COMMAND;

  const own = section(
    processes.filter((each) => !isCommand(each)),
    sort,
  );

  const commands = section(processes.filter(isCommand), sort);
  const lines = [`CPU ${own.cpu} Memory ${own.memory}`, ...own.lines];
  const { rows, cpu, memory } = own;

  if (commands.rows.length === 0) {
    return { rows, cpu, memory, commands: undefined, text: lines.join("\n") };
  }

  lines.push(`${COMMANDS_NAME} ${commands.cpu} ${commands.memory}`, ...commands.lines);

  return {
    rows,
    cpu,
    memory,
    commands: {
      name: COMMANDS_NAME,
      cpu: commands.cpu,
      memory: commands.memory,
      rows: commands.rows,
    },
    text: lines.join("\n"),
  };
}
