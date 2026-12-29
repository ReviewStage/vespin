import { formatBytes } from "@repo/features/number-format";
import { MAC_PROCESS_KIND, type MacProcess, type MacProcessKind } from "@repo/host/contract";
import { RESOURCE_SORT, type ResourceRow, type ResourceSort } from "@repo/ui";

const KIND_NAME: Partial<Record<MacProcessKind, string>> = {
  [MAC_PROCESS_KIND.MAIN]: "Main",
  [MAC_PROCESS_KIND.RENDERER]: "Renderer",
  [MAC_PROCESS_KIND.GPU]: "GPU",
  [MAC_PROCESS_KIND.HOST]: "Host",
};

const COMMANDS_NAME = "Agent commands";

const COMMANDS_KEY = 0;

interface Listed extends Pick<MacProcess, "name" | "cpu" | "memory"> {
  readonly key: number;
  readonly copied: string;
}

export interface MacResourcesView {
  readonly rows: readonly ResourceRow[];
  readonly cpu: string;
  readonly memory: string;
  readonly text: string;
}

function cpuWords(percent: number): string {
  return `${percent.toFixed(1)}%`;
}

function compare(sort: ResourceSort): (a: Listed, b: Listed) => number {
  if (sort === RESOURCE_SORT.NAME) return (a, b) => a.name.localeCompare(b.name);

  if (sort === RESOURCE_SORT.CPU) return (a, b) => b.cpu - a.cpu;

  return (a, b) => b.memory - a.memory;
}

function totals(processes: readonly MacProcess[]): Pick<MacProcess, "cpu" | "memory"> {
  return {
    cpu: processes.reduce((sum, each) => sum + each.cpu, 0),
    memory: processes.reduce((sum, each) => sum + each.memory, 0),
  };
}

export function macResourcesView(
  processes: readonly MacProcess[],
  sort: ResourceSort,
): MacResourcesView {
  const answered = new Set(processes.map((each) => each.pid));
  const own = processes.filter((each) => each.kind !== MAC_PROCESS_KIND.COMMAND);
  const commands = processes.filter((each) => each.kind === MAC_PROCESS_KIND.COMMAND);
  const children = new Map<number | undefined, Listed[]>();
  const order = compare(sort);
  const rows: ResourceRow[] = [];
  const lines: string[] = [];

  const list = (parent: number | undefined, each: Listed) => {
    const siblings = children.get(parent);

    if (siblings === undefined) children.set(parent, [each]);
    else siblings.push(each);
  };

  for (const each of processes) {
    const under = each.kind === MAC_PROCESS_KIND.COMMAND ? COMMANDS_KEY : undefined;
    const parent = each.parent !== undefined && answered.has(each.parent) ? each.parent : under;
    list(parent, {
      key: each.pid,
      name: KIND_NAME[each.kind] ?? each.name,
      cpu: each.cpu,
      memory: each.memory,
      copied: ` (pid=${each.pid} ppid=${each.ppid} cmd=${each.command})`,
    });
  }

  if (commands.length > 0) {
    list(undefined, { key: COMMANDS_KEY, name: COMMANDS_NAME, ...totals(commands), copied: "" });
  }

  const walk = (parent: number | undefined, depth: number) => {
    for (const each of [...(children.get(parent) ?? [])].sort(order)) {
      const row = {
        key: String(each.key),
        name: each.name,
        depth,
        cpu: cpuWords(each.cpu),
        memory: formatBytes(each.memory),
      };

      rows.push(row);
      lines.push(`${row.name} ${row.cpu} ${row.memory}${each.copied}`);
      walk(each.key, depth + 1);
    }
  };

  walk(undefined, 0);
  const headline = totals(own);
  const cpu = cpuWords(headline.cpu);
  const memory = formatBytes(headline.memory);

  return { rows, cpu, memory, text: [`CPU ${cpu} Memory ${memory}`, ...lines].join("\n") };
}
