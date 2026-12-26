import { AGENT_TOOL } from "@repo/features/agent-tools";
import type { hostedContract } from "@repo/features/contract";
import { SETTINGS_SEARCH_ROW } from "@repo/settings/settings-anchors";
import type { ServedTool } from "./tool-catalog/catalog.js";

type HostedContract = typeof hostedContract;

type HostedResource = Exclude<keyof HostedContract, "live">;

type SettingsSearchRow = (typeof SETTINGS_SEARCH_ROW)[keyof typeof SETTINGS_SEARCH_ROW];

type HostedProcedureNames = {
  readonly [Resource in HostedResource]?: readonly [
    keyof HostedContract[Resource],
    ...(keyof HostedContract[Resource])[],
  ];
};

interface ManagerToolCoverage {
  readonly procedures?: HostedProcedureNames;
  readonly rows?: readonly [SettingsSearchRow, ...SettingsSearchRow[]];
}

export const MANAGER_EXCLUSION_REASON = {
  SCREEN_ONLY: "screen-only",
  NEEDS_BROWSER: "needs-browser",
  SECRET: "secret",
  SECURITY: "security",
  DESTRUCTIVE: "destructive",
  INTERNAL: "internal",
  RETIRED: "retired",
  MEMBER_ONLY: "member-only",
  CODING_AGENT: "coding-agent",
  NOT_YET_BUILT: "not-yet-built",
} as const;

export type ManagerExclusionReason =
  (typeof MANAGER_EXCLUSION_REASON)[keyof typeof MANAGER_EXCLUSION_REASON];

const {
  SCREEN_ONLY,
  NEEDS_BROWSER,
  SECRET,
  SECURITY,
  DESTRUCTIVE,
  INTERNAL,
  RETIRED,
  MEMBER_ONLY,
  CODING_AGENT,
  NOT_YET_BUILT,
} = MANAGER_EXCLUSION_REASON;

export const MANAGER_COVERAGE = {
  [AGENT_TOOL.LIST_TASKS]: { procedures: { tasks: ["list"], taskSections: ["list"] } },
  [AGENT_TOOL.READ_TASK]: { procedures: { tasks: ["open", "find"] } },
  [AGENT_TOOL.CREATE_TASK]: { procedures: { tasks: ["create", "editDescription"] } },
  [AGENT_TOOL.UPDATE_TASK]: {
    procedures: { tasks: ["update", "parent", "block", "relation"], taskSections: ["write"] },
  },
  [AGENT_TOOL.CREATE_SECTION]: { procedures: { taskSections: ["write"] } },
  [AGENT_TOOL.DELETE_SECTION]: { procedures: { taskSections: ["write"] } },
  [AGENT_TOOL.EDIT_DESCRIPTION]: { procedures: { tasks: ["editDescription"] } },
  [AGENT_TOOL.READ_COMMENTS]: { procedures: { descriptionComments: ["read"] } },
  [AGENT_TOOL.REPLY_TO_COMMENT]: { procedures: { descriptionComments: ["act"] } },
  [AGENT_TOOL.UPDATE_COMMENT]: { procedures: { descriptionComments: ["act"] } },
  [AGENT_TOOL.READ_PAGE]: {
    procedures: { taskFiles: ["pages", "page"], agentPages: ["list", "version"] },
  },
  [AGENT_TOOL.LIST_THREADS]: { procedures: { inbox: ["task", "agent"] } },
  [AGENT_TOOL.READ_THREAD]: { procedures: { inbox: ["task", "agent"] } },
  [AGENT_TOOL.LIST_AGENTS]: { procedures: { agents: ["listOfWorkspace", "listOfTask"] } },
  [AGENT_TOOL.READ_AGENT]: {
    procedures: { agents: ["read"], messages: ["agent", "agentNewest"] },
  },
  [AGENT_TOOL.READ_AGENT_CHANGES]: {
    procedures: { agents: ["changes"], agentPullRequests: ["pullRequest"] },
  },
  [AGENT_TOOL.START_AGENT]: { procedures: { agents: ["start", "startFrom"] } },
  [AGENT_TOOL.MESSAGE_AGENT]: { procedures: { messages: ["send", "queue"] } },
  [AGENT_TOOL.STOP_AGENT]: { procedures: { agents: ["stop"] } },
  [AGENT_TOOL.UPDATE_AGENT]: { procedures: { agents: ["change"] } },
  [AGENT_TOOL.ARCHIVE_AGENT]: { procedures: { agents: ["change"] } },
  [AGENT_TOOL.UNARCHIVE_AGENT]: { procedures: { agents: ["change"] } },
  [AGENT_TOOL.CREATE_MANAGER]: { procedures: { agents: ["createManager"] } },
  [AGENT_TOOL.LIST_MODELS]: { procedures: { models: ["list"] } },
  [AGENT_TOOL.LIST_MACHINES]: { procedures: { hosts: ["presence"] } },
  [AGENT_TOOL.LIST_WORKSPACE_MEMBERS]: { procedures: { workspaces: ["members"] } },
  [AGENT_TOOL.LIST_PORTS]: { procedures: { agentPorts: ["list", "shared"] } },
  [AGENT_TOOL.SHARE_PORT]: { procedures: { agentPorts: ["share", "unshare"] } },
  [AGENT_TOOL.SEARCH_MEMORY]: { procedures: { account: ["searchMemories"] } },
  [AGENT_TOOL.SAVE_MEMORY]: { procedures: { account: ["saveMemory"] } },
  [AGENT_TOOL.LIST_MEMORIES]: {
    procedures: { account: ["memories"] },
    rows: [SETTINGS_SEARCH_ROW.MEMORY],
  },
  [AGENT_TOOL.FORGET_MEMORY]: { procedures: { account: ["forgetMemory"] } },
  [AGENT_TOOL.LIST_AUTOMATIONS]: { procedures: { automations: ["list", "read", "runs"] } },
  [AGENT_TOOL.SAVE_AUTOMATION]: { procedures: { automations: ["create", "read", "change"] } },
  [AGENT_TOOL.RUN_AUTOMATION]: { procedures: { automations: ["run"] } },
  [AGENT_TOOL.DELETE_AUTOMATION]: { procedures: { automations: ["remove"] } },
  [AGENT_TOOL.SKILLS]: {
    procedures: { installedSkills: ["list", "read", "preview", "install", "remove"] },
    rows: [SETTINGS_SEARCH_ROW.SKILLS_PERSONAL, SETTINGS_SEARCH_ROW.ADD_SKILL],
  },
  [AGENT_TOOL.WORKSPACE_SETUP]: {
    procedures: {
      workspaces: ["members", "setPhoto", "removeMember", "changeRole"],
      workspaceInvitations: ["list", "invite", "cancel"],
      integrations: ["statuses", "tools", "rename", "disconnect"],
      workspaceSlackBot: ["read", "notifications", "repository", "channel"],
      workspaceSentry: ["installations", "disconnect"],
      workspaceEnvironment: ["list", "delete"],
      customMcpServers: ["list", "delete"],
      mcpClients: ["list", "revoke"],
      github: [
        "repositories",
        "tokenRepositories",
        "setTokenRepository",
        "setTokenRepositories",
        "setAppRepository",
        "setAppRepositories",
      ],
      repositoryPins: ["list", "set"],
    },
    rows: [SETTINGS_SEARCH_ROW.MCP_CLIENTS, SETTINGS_SEARCH_ROW.CUSTOM_MCP_SERVERS],
  },
  [AGENT_TOOL.SETTINGS]: {
    procedures: {
      account: ["preferences", "writePreferences"],
      workspaces: ["rename", "setSlug", "setExperiment"],
      workspaceSandboxSize: ["read", "put"],
      integrations: ["statuses", "connect"],
      github: ["connection"],
      hosts: ["changeMachine"],
    },
    rows: [
      SETTINGS_SEARCH_ROW.WORKSPACE_RENAME,
      SETTINGS_SEARCH_ROW.WORKSPACE_SLUG,
      SETTINGS_SEARCH_ROW.ENVIRONMENT_SANDBOX,
      SETTINGS_SEARCH_ROW.API_KEY_ANTHROPIC,
      SETTINGS_SEARCH_ROW.API_KEY_OPENAI,
      SETTINGS_SEARCH_ROW.API_KEY_CURSOR,
      SETTINGS_SEARCH_ROW.API_KEY_GOOGLE,
      SETTINGS_SEARCH_ROW.DELETE_ACCOUNT,
      SETTINGS_SEARCH_ROW.SIGN_OUT,
      SETTINGS_SEARCH_ROW.BILLING_STATUS,
      SETTINGS_SEARCH_ROW.AGENT_MODEL,
      SETTINGS_SEARCH_ROW.AGENT_EFFORT,
      SETTINGS_SEARCH_ROW.AGENT_FAST,
      SETTINGS_SEARCH_ROW.PLAN_USAGE,
      SETTINGS_SEARCH_ROW.EXPERIMENTS_WORKSPACE,
      SETTINGS_SEARCH_ROW.EXPERIMENTS_ACCOUNT,
      SETTINGS_SEARCH_ROW.ENVIRONMENT_VARIABLES,
      SETTINGS_SEARCH_ROW.MACHINE_DEFAULT,
      SETTINGS_SEARCH_ROW.MACHINE_COMMANDS,
      SETTINGS_SEARCH_ROW.MACHINE_APPS,
    ],
  },
} as const satisfies Partial<Record<ServedTool, ManagerToolCoverage>>;

type Coverage = typeof MANAGER_COVERAGE;

type CoveredProcedure<Resource extends HostedResource> = {
  [Tool in keyof Coverage]: Coverage[Tool] extends { readonly procedures: infer Procedures }
    ? Resource extends keyof Procedures
      ? Procedures[Resource] extends readonly (infer Name)[]
        ? Name
        : never
      : never
    : never;
}[keyof Coverage];

type UncoveredProcedure<Resource extends HostedResource> = Exclude<
  keyof HostedContract[Resource],
  CoveredProcedure<Resource>
>;

type ManagerExclusions = {
  readonly [Resource in HostedResource as [UncoveredProcedure<Resource>] extends [never]
    ? never
    : Resource]: { readonly [Name in UncoveredProcedure<Resource>]: ManagerExclusionReason };
};

type CoveredRow = {
  [Tool in keyof Coverage]: Coverage[Tool] extends { readonly rows: readonly (infer Row)[] }
    ? Row
    : never;
}[keyof Coverage];

type ManagerRowExclusions = {
  readonly [Row in Exclude<SettingsSearchRow, CoveredRow>]: ManagerExclusionReason;
};

export const MANAGER_EXCLUSIONS = {
  account: {
    access: INTERNAL,
    rollouts: INTERNAL,
    active: INTERNAL,
    writeTimeZone: INTERNAL,
    providerKeys: SECRET,
    saveProviderKey: SECRET,
    copyProviderKeys: SECRET,
    setProviderKeyForAgents: SECRET,
    useResetCredit: SECRET,
    refreshPlanUsage: SECRET,
    renameSubscription: SECRET,
    setSubscriptionStopAt: SECRET,
    reorderSubscriptions: SECRET,
    removeProviderKey: SECRET,
    sound: SCREEN_ONLY,
    addSound: SCREEN_ONLY,
    renameSound: SCREEN_ONLY,
    removeSound: SCREEN_ONLY,
    chooseSound: SCREEN_ONLY,
    writeViewChoice: SCREEN_ONLY,
    allowedCommands: SECURITY,
    addAllowedCommand: SECURITY,
    editAllowedCommand: SECURITY,
    removeAllowedCommand: SECURITY,
    sendFeedback: MEMBER_ONLY,
    startChatGptDeviceLogin: NEEDS_BROWSER,
    pollChatGptDeviceLogin: NEEDS_BROWSER,
    cancelChatGptDeviceLogin: NEEDS_BROWSER,
    startGeminiPlanLogin: NEEDS_BROWSER,
    pollGeminiPlanLogin: NEEDS_BROWSER,
    sendGeminiPlanLoginCode: NEEDS_BROWSER,
    cancelGeminiPlanLogin: NEEDS_BROWSER,
    startClaudePlanLogin: NEEDS_BROWSER,
    pollClaudePlanLogin: NEEDS_BROWSER,
    sendClaudePlanLoginCode: NEEDS_BROWSER,
    cancelClaudePlanLogin: NEEDS_BROWSER,
  },
  admin: {
    billing: INTERNAL,
    catalog: INTERNAL,
    cost: INTERNAL,
    day: INTERNAL,
    favorite: INTERNAL,
    metrics: INTERNAL,
    reliability: INTERNAL,
    unfavorite: INTERNAL,
    user: INTERNAL,
    users: INTERNAL,
    workspace: INTERNAL,
    workspaces: INTERNAL,
  },
  agentBrowserTabs: {
    list: CODING_AGENT,
    agentList: CODING_AGENT,
    open: CODING_AGENT,
    agentOpen: CODING_AGENT,
    takeOver: MEMBER_ONLY,
    agentTakeOver: MEMBER_ONLY,
    handBack: MEMBER_ONLY,
    agentHandBack: MEMBER_ONLY,
  },
  managerMembers: {
    list: MEMBER_ONLY,
    add: MEMBER_ONLY,
    remove: MEMBER_ONLY,
    makePrivate: MEMBER_ONLY,
    makePublic: MEMBER_ONLY,
    handOver: MEMBER_ONLY,
    servers: MEMBER_ONLY,
    allowServers: MEMBER_ONLY,
  },
  agentEnvironment: { list: MEMBER_ONLY, save: MEMBER_ONLY, delete: MEMBER_ONLY },
  agentFollowers: {
    list: SCREEN_ONLY,
    follow: MEMBER_ONLY,
    unfollow: MEMBER_ONLY,
    setMachines: MEMBER_ONLY,
    add: MEMBER_ONLY,
    remove: MEMBER_ONLY,
  },
  agentPages: { frame: SCREEN_ONLY },
  agentViewers: { view: SCREEN_ONLY },
  agentPullRequests: {
    action: CODING_AGENT,
    viewed: CODING_AGENT,
    overviewPullRequest: CODING_AGENT,
    overviewChecks: CODING_AGENT,
    overviewConversation: CODING_AGENT,
  },
  agents: {
    readButton: SCREEN_ONLY,
    pressButton: SCREEN_ONLY,
    remindThread: MEMBER_ONLY,
    doneThread: MEMBER_ONLY,
    answerApproval: SECURITY,
    delete: DESTRUCTIVE,
    clear: DESTRUCTIVE,
    boot: SCREEN_ONLY,
    warm: SCREEN_ONLY,
    rewind: DESTRUCTIVE,
    turnChanges: SCREEN_ONLY,
    reviewOptions: SCREEN_ONLY,
    workspaceTools: SCREEN_ONLY,
    setDefaultMachine: SECURITY,
    sandboxResume: SCREEN_ONLY,
    sandboxReset: DESTRUCTIVE,
    terminals: SCREEN_ONLY,
    openTerminal: SCREEN_ONLY,
    renameTerminal: SCREEN_ONLY,
    endTerminal: SCREEN_ONLY,
    runAction: CODING_AGENT,
    stopRunAction: CODING_AGENT,
    runActionOutput: SCREEN_ONLY,
  },
  automations: { runsDaily: SCREEN_ONLY, workspaceRuns: SCREEN_ONLY },
  billing: {
    status: SCREEN_ONLY,
    members: SCREEN_ONLY,
    daily: SCREEN_ONLY,
    breakdown: SCREEN_ONLY,
    tokens: SCREEN_ONLY,
    activity: SCREEN_ONLY,
    setup: NEEDS_BROWSER,
    portal: NEEDS_BROWSER,
  },
  customMcpServers: { add: SECRET, update: SECRET, signIn: NEEDS_BROWSER },
  dictation: { transcribe: SCREEN_ONLY },
  events: { record: INTERNAL },
  github: {
    connect: NEEDS_BROWSER,
    claim: NEEDS_BROWSER,
    disconnect: SECURITY,
    repositoryFile: CODING_AGENT,
    repositoryTree: CODING_AGENT,
    repositorySkills: CODING_AGENT,
    repositoryPullRequest: CODING_AGENT,
    repositoryIssue: CODING_AGENT,
  },
  githubToken: { read: SECRET, save: SECRET, remove: SECRET },
  hosts: {
    list: SCREEN_ONLY,
    allowedApps: SECURITY,
    appIcon: SCREEN_ONLY,
    remove: INTERNAL,
    answerMachineAsk: MEMBER_ONLY,
    removeMachine: INTERNAL,
    readPairing: INTERNAL,
    approvePairing: INTERNAL,
    denyPairing: INTERNAL,
  },
  inbox: {
    account: MEMBER_ONLY,
    home: SCREEN_ONLY,
    answer: MEMBER_ONLY,
    close: MEMBER_ONLY,
    takeBack: MEMBER_ONLY,
    handOff: MEMBER_ONLY,
    message: MEMBER_ONLY,
    start: MEMBER_ONLY,
    markItemRead: MEMBER_ONLY,
    markItemUnread: MEMBER_ONLY,
    markItemReadMark: MEMBER_ONLY,
    remindItem: MEMBER_ONLY,
    snoozeItem: MEMBER_ONLY,
    markAllRead: MEMBER_ONLY,
    rankNow: MEMBER_ONLY,
  },
  installedSkills: {
    importFolder: SCREEN_ONLY,
    draft: SCREEN_ONLY,
    create: NOT_YET_BUILT,
    update: NOT_YET_BUILT,
  },
  integrations: {
    settle: NEEDS_BROWSER,
    github: NEEDS_BROWSER,
    cancel: NEEDS_BROWSER,
  },
  linkPreviews: { read: SCREEN_ONLY },
  liveActivities: { startToken: INTERNAL, activityToken: INTERNAL, ended: INTERNAL },
  deviceAgents: {
    startPairing: INTERNAL,
    pollPairing: INTERNAL,
    enrollOwn: INTERNAL,
    leave: INTERNAL,
    register: INTERNAL,
    beat: INTERNAL,
    lines: INTERNAL,
    claimLine: INTERNAL,
    lineStep: INTERNAL,
    settleLine: INTERNAL,
    requests: INTERNAL,
    claimRequest: INTERNAL,
    answerRequest: INTERNAL,
    sandboxRequests: INTERNAL,
    claimSandboxRequest: INTERNAL,
    answerSandboxRequest: INTERNAL,
    reportSandboxes: INTERNAL,
  },
  machineCommands: {
    waiting: INTERNAL,
    settle: INTERNAL,
    recording: INTERNAL,
    claim: INTERNAL,
    listening: INTERNAL,
    join: INTERNAL,
    saveDeviceSettings: INTERNAL,
    saveDeviceAppLooks: INTERNAL,
    ask: INTERNAL,
    lapseAsk: INTERNAL,
    closeAsk: INTERNAL,
  },
  messages: {
    agentWorker: MEMBER_ONLY,
    agentWorkerNewest: MEMBER_ONLY,
    agentPart: MEMBER_ONLY,
    agentWorkerPart: MEMBER_ONLY,
    attachmentUpload: SCREEN_ONLY,
    chatSend: MEMBER_ONLY,
    chatRead: MEMBER_ONLY,
    chatReact: MEMBER_ONLY,
    chatPin: MEMBER_ONLY,
    chatSuggest: MEMBER_ONLY,
    chatEdit: MEMBER_ONLY,
    chatVersions: SCREEN_ONLY,
    chatSent: SCREEN_ONLY,
    chatThreadDelete: MEMBER_ONLY,
    preview: SCREEN_ONLY,
    recordVoiceLine: SCREEN_ONLY,
  },
  descriptionComments: { start: MEMBER_ONLY, mediaCounts: SCREEN_ONLY },
  mediaComments: {
    read: NOT_YET_BUILT,
    start: MEMBER_ONLY,
    counts: SCREEN_ONLY,
    act: NOT_YET_BUILT,
    versions: SCREEN_ONLY,
    markRead: SCREEN_ONLY,
  },
  pageComments: {
    read: NOT_YET_BUILT,
    start: MEMBER_ONLY,
    counts: SCREEN_ONLY,
  },
  tasks: {
    delete: DESTRUCTIVE,
    descriptionRevisions: SCREEN_ONLY,
    descriptionRevision: SCREEN_ONLY,
    restoreDescription: DESTRUCTIVE,
  },
  pullRequestChapters: {
    read: CODING_AGENT,
    generate: CODING_AGENT,
    repositoryRead: CODING_AGENT,
    repositoryGenerate: CODING_AGENT,
  },
  pullRequests: {
    pullRequest: CODING_AGENT,
    changes: CODING_AGENT,
    action: CODING_AGENT,
    viewed: CODING_AGENT,
    reviewOptions: SCREEN_ONLY,
    editHistory: SCREEN_ONLY,
    overviewPullRequest: CODING_AGENT,
    overviewChecks: CODING_AGENT,
    overviewConversation: CODING_AGENT,
  },
  pushDevices: { register: INTERNAL, unregister: INTERNAL, status: INTERNAL, notify: INTERNAL },
  slackConfigToken: { read: SECRET, save: SECRET, remove: SECRET },
  slackMemberToken: { read: SECRET, connect: NEEDS_BROWSER, disconnect: SECRET },
  slackManagerApp: {
    list: SCREEN_ONLY,
    create: SECRET,
    installUrl: NEEDS_BROWSER,
    rename: NOT_YET_BUILT,
  },
  supportAccess: { grant: SECURITY, revoke: SECURITY },
  taskFiles: {
    file: CODING_AGENT,
    tree: CODING_AGENT,
    skills: SCREEN_ONLY,
    keepPicture: SCREEN_ONLY,
    newestPage: SCREEN_ONLY,
    pageFrame: SCREEN_ONLY,
  },
  taskFollowers: {
    follow: MEMBER_ONLY,
    unfollow: MEMBER_ONLY,
    setMachines: MEMBER_ONLY,
    add: MEMBER_ONLY,
    machines: SCREEN_ONLY,
    remove: MEMBER_ONLY,
  },
  later: { list: MEMBER_ONLY, put: MEMBER_ONLY, change: MEMBER_ONLY, remove: MEMBER_ONLY },
  sent: { list: SCREEN_ONLY },
  voice: { open: SCREEN_ONLY },
  workspaceEnvironment: { put: SECRET, save: SECRET },
  workspaceSandboxSetup: {
    read: CODING_AGENT,
    putInstall: CODING_AGENT,
    putRepository: CODING_AGENT,
    putRunActions: CODING_AGENT,
    editRunAction: CODING_AGENT,
  },
  workspaceGithub: { connect: NEEDS_BROWSER, disconnect: RETIRED, move: NOT_YET_BUILT },
  workspaceInvitations: {
    offer: NEEDS_BROWSER,
    inviteBatch: SCREEN_ONLY,
  },
  workspaceLinear: {
    install: NEEDS_BROWSER,
    installations: NOT_YET_BUILT,
    disconnect: NOT_YET_BUILT,
  },
  workspaceSentry: {
    install: NEEDS_BROWSER,
  },
  workspaceSlackBot: {
    channels: SCREEN_ONLY,
    install: NEEDS_BROWSER,
    disconnect: DESTRUCTIVE,
  },
  workspaces: {
    list: MEMBER_ONLY,
    create: NOT_YET_BUILT,
    machines: SCREEN_ONLY,
    transfer: DESTRUCTIVE,
    leave: DESTRUCTIVE,
    delete: DESTRUCTIVE,
    setPullRequestFooter: RETIRED,
  },
} as const satisfies ManagerExclusions;

export const MANAGER_ROW_EXCLUSIONS = {
  [SETTINGS_SEARCH_ROW.UPDATES]: SCREEN_ONLY,
  [SETTINGS_SEARCH_ROW.CHANGELOG]: SCREEN_ONLY,
  [SETTINGS_SEARCH_ROW.GITHUB_ACCESS]: NEEDS_BROWSER,
  [SETTINGS_SEARCH_ROW.GITHUB_WAKES]: NOT_YET_BUILT,
  [SETTINGS_SEARCH_ROW.MICROPHONE]: SCREEN_ONLY,
  [SETTINGS_SEARCH_ROW.MCP_CONNECT]: SCREEN_ONLY,
  [SETTINGS_SEARCH_ROW.CLI_INSTALL]: SCREEN_ONLY,
  [SETTINGS_SEARCH_ROW.CLI_SIGN_IN]: NEEDS_BROWSER,
  [SETTINGS_SEARCH_ROW.ADD_HOSTS]: SECURITY,
  [SETTINGS_SEARCH_ROW.HOSTS]: NOT_YET_BUILT,
  [SETTINGS_SEARCH_ROW.BILLING_USAGE]: SCREEN_ONLY,
  [SETTINGS_SEARCH_ROW.BILLING_MEMBERS]: SCREEN_ONLY,
  [SETTINGS_SEARCH_ROW.BILLING_DAILY]: SCREEN_ONLY,
  [SETTINGS_SEARCH_ROW.BILLING_REPOSITORIES]: SCREEN_ONLY,
  [SETTINGS_SEARCH_ROW.BILLING_AGENTS]: SCREEN_ONLY,
  [SETTINGS_SEARCH_ROW.USAGE_OVERVIEW]: SCREEN_ONLY,
  [SETTINGS_SEARCH_ROW.USAGE_BREAKDOWN]: SCREEN_ONLY,
  [SETTINGS_SEARCH_ROW.USAGE_ACTIVITY]: SCREEN_ONLY,
  [SETTINGS_SEARCH_ROW.BILLING_OWN]: SCREEN_ONLY,
  [SETTINGS_SEARCH_ROW.ENVIRONMENT_INSTALL]: CODING_AGENT,
  [SETTINGS_SEARCH_ROW.ENVIRONMENT_SETUP]: CODING_AGENT,
  [SETTINGS_SEARCH_ROW.ENVIRONMENT_RUN_ACTIONS]: CODING_AGENT,
} as const satisfies ManagerRowExclusions;
