const LOGGED_NAME = {
  approval: "agent_approval",
  boot: "agent_boot",
  browser_tab: "agent_browser_tab",
  command_ask: "machine_command_ask",
  conversation: "conversations",
  delegation: "agent_delegation",
  draft: "composer_draft",
  experiment: "workspace_experiment",
  former_slug: "workspace_former_slug",
  page_version: "task_page_version",
  pull_request_chapter: "pull_request_chapters",
  queue: "agent_queue",
  run_action: "workspace_repository_run_action",
  section: "task_section",
  section_agent: "agent_section_entry",
  section_task: "task_section_entry",
  sound: "account_sound",
  sound_choice: "account_sound_choice",
  turn: "turns",
  view_choice: "account_view_choice",
} as const;

const LOGGED_NAMES: ReadonlyMap<string, string> = new Map(Object.entries(LOGGED_NAME));

const TABLE_NAMES: ReadonlyMap<string, string> = new Map(
  Object.entries(LOGGED_NAME).map(([table, logged]) => [logged, table]),
);

export function loggedNameOf(table: string): string {
  return LOGGED_NAMES.get(table) ?? table;
}

export function loggedNamesOf(tables: readonly string[]): readonly string[] {
  return [...new Set(tables.flatMap((table) => [table, loggedNameOf(table)]))];
}

export function tableNameOf(logged: string): string {
  return TABLE_NAMES.get(logged) ?? logged;
}
