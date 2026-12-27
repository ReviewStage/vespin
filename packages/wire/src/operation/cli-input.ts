export const CLI_INPUT = {
  TASK: {
    name: "task",
    description: "The task, by its id, its number, or its key such as ACME-42",
  },
  EFFORT: { name: "effort", description: "The reasoning effort, with --model" },
  AGENT: { name: "agent", description: "The agent's id" },
  MANAGER: { name: "manager", description: "The Manager's id" },
  VARIABLE: { name: "name", description: "The variable's name, such as DATABASE_URL" },
  REPO: { name: "repo", description: "The GitHub repository, owner/name" },
  NUMBER: { name: "number", description: "The pull request's number" },
  REPOSITORY: { name: "repository", description: "The GitHub repository, owner/name" },
  THREAD: { name: "thread", description: "The thread's id, as inbox list prints it" },
  AUTOMATION: {
    name: "automation",
    description: "The automation's id, as automation list prints it",
  },
  PROVIDER: { name: "provider", description: "The provider, such as notion or linear" },
  CONNECTION: {
    name: "connection",
    description: "The account, by its connection name as list prints it, such as notion",
  },
  KEY_PROVIDER: { name: "provider", description: "anthropic, openai, google, or cursor" },
} as const;
