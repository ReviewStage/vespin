import {
  ACCOUNT_ACT_KIND,
  type ActPortClient,
  AGENT_ACT_KIND,
  MACHINE_COMMAND_ACTS,
  MACHINE_COMMAND_FOLLOWS,
  PLATFORM_PORT_ACT_KIND,
  PORT_FORWARD_ACTS,
  SETTINGS_ACT_KIND,
  TASKS_ACT_KIND,
} from "../contract/index.js";

const SHELL_ACTS: ReadonlySet<PropertyKey> = new Set<PropertyKey>([
  ...Object.values(PLATFORM_PORT_ACT_KIND),
  ...Object.values(ACCOUNT_ACT_KIND),
  ...Object.values(MACHINE_COMMAND_ACTS).map((act) => act.kind),
  ...Object.values(MACHINE_COMMAND_FOLLOWS).flatMap(({ kind, retryKind }) =>
    retryKind === undefined ? [kind] : [kind, retryKind],
  ),
  ...Object.values(PORT_FORWARD_ACTS).map((act) => act.kind),
  SETTINGS_ACT_KIND.SETTING_UPDATE,
  SETTINGS_ACT_KIND.EXPERIMENT_SET,
  AGENT_ACT_KIND.HOSTS_THIS_MAC_SET,
  TASKS_ACT_KIND.TASKS_COLOR_CODE,
  TASKS_ACT_KIND.GITHUB_OPEN,
  TASKS_ACT_KIND.WEB_OPEN,
  TASKS_ACT_KIND.ADMIN_OPEN,
]);

type HeardByBoth = Pick<
  ActPortClient,
  | typeof AGENT_ACT_KIND.AGENTS_SHOWN
  | typeof AGENT_ACT_KIND.AGENTS_SEEN
  | typeof SETTINGS_ACT_KIND.SETTINGS_WORKSPACE_SHOW
>;

export function shellClientActs(shell: ActPortClient, client: ActPortClient): ActPortClient {
  const { AGENTS_SHOWN, AGENTS_SEEN } = AGENT_ACT_KIND;
  const { SETTINGS_WORKSPACE_SHOW } = SETTINGS_ACT_KIND;

  const answered = async <Answer>(own: Promise<Answer>, told: Promise<Answer>): Promise<Answer> => {
    const [answer] = await Promise.all([own, told]);

    return answer;
  };

  const both: HeardByBoth = {
    [AGENTS_SHOWN]: (...asked) =>
      answered(client[AGENTS_SHOWN](...asked), shell[AGENTS_SHOWN](...asked)),
    [AGENTS_SEEN]: (...asked) =>
      answered(client[AGENTS_SEEN](...asked), shell[AGENTS_SEEN](...asked)),
    [SETTINGS_WORKSPACE_SHOW]: (...asked) =>
      answered(client[SETTINGS_WORKSPACE_SHOW](...asked), shell[SETTINGS_WORKSPACE_SHOW](...asked)),
  };

  return new Proxy(client, {
    get: (_client, kind) => {
      const heardBy = Object.hasOwn(both, kind) ? both : SHELL_ACTS.has(kind) ? shell : client;

      // SAFETY: a port's client is asked by its contract's own kinds, and each of the three answers those sent to it.
      return heardBy[kind as keyof typeof heardBy];
    },
  });
}
