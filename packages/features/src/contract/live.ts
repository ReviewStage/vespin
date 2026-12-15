import { ACCOUNT_PREFERENCES_READ } from "../account-preferences-live.js";
import { AGENT_FOLLOWERS_READ } from "../agent-followers-live.js";
import { AGENT_ORIGIN_READ } from "../agent-origin-live.js";
import { AGENT_SUGGESTION_READ } from "../agent-suggestion-live.js";
import { AGENT_TRANSCRIPT_READ } from "../agent-transcript-live.js";
import {
  AUTOMATION_RUNS_READ,
  AUTOMATION_WORKSPACE_RUNS_READ,
  AUTOMATIONS_READ,
} from "../automation-live.js";
import { AGENT_BROWSER_TABS_READ, TASK_BROWSER_TABS_READ } from "../browser-tabs-live.js";
import { COMPOSER_DRAFTS_READ } from "../composer-draft-live.js";
import {
  MEDIA_COMMENTS_READ,
  PAGE_COMMENTS_READ,
  TASK_COMMENTS_READ,
} from "../description-comment-live.js";
import { HOSTS_READ } from "../host-live.js";
import {
  ACCOUNT_INBOX_READ,
  INBOX_ITEMS_READ,
  INBOX_OLDER_READ,
  INBOX_SEARCH_READ,
  INBOX_THREAD_READ,
  TASK_INBOX_READ,
} from "../inbox-live.js";
import { INSTALLED_SKILLS_READ } from "../installed-skill-live.js";
import { INTEGRATION_STATUSES_READ } from "../integration-live.js";
import { LATER_READ } from "../later-live.js";
import { liveProcedure } from "../live-read.js";
import { MACHINE_ASKS_READ } from "../machine-ask-live.js";
import { MACHINE_COMMANDS_READ } from "../machine-command-live.js";
import { MACHINES_READ } from "../machine-live.js";
import { MANAGER_CHAT_READ, MANAGER_CHAT_THREAD_READ } from "../manager-chat-live.js";
import { MANAGER_CHAT_PINS_READ, MANAGER_THREADS_READ } from "../manager-threads-live.js";
import { WORKSPACE_MEMORIES_READ } from "../memory-live.js";
import { MESSAGE_SEARCH_READ } from "../message-search-live.js";
import {
  MANAGER_CHAT_PIN_ROWS_READ,
  MANAGER_THREAD_ROWS_READ,
  MESSAGES_READ,
} from "../messages-live.js";
import {
  PULL_REQUEST_CHAPTERS_READ,
  REPOSITORY_PULL_REQUEST_CHAPTERS_READ,
} from "../pull-request-chapters-live.js";
import { REPOSITORY_PULL_REQUEST_MOVED_READ } from "../pull-request-moved-live.js";
import { SIDEBAR_READ } from "../sidebar-live.js";
import { TASK_HISTORY_READ } from "../task-history-live.js";
import {
  PERSON_PAGE_READ,
  TASK_LIST_READ,
  TASK_PAGE_READ,
  TASK_RELATIONS_READ,
  TASK_ROWS_READ,
  TASK_SEARCH_READ,
} from "../task-list-live.js";
import { AGENT_PAGES_READ, TASK_PAGES_READ } from "../task-pages-live.js";
import { TASK_RECORD_READ } from "../task-record-live.js";
import { VIEW_CHOICES_READ } from "../view-choice-live.js";
import { WORKSPACE_ENVIRONMENT_READ } from "../workspace-environment-live.js";
import { WORKSPACE_INTEGRATIONS_READ } from "../workspace-integrations-live.js";
import {
  WORKSPACE_INVITATIONS_READ,
  WORKSPACE_MEMBERS_READ,
  WORKSPACES_READ,
} from "../workspace-live.js";
import { WORKSPACE_SANDBOX_MOVED_READ } from "../workspace-sandbox-moved-live.js";

export const liveContract = {
  [ACCOUNT_INBOX_READ.name]: liveProcedure(ACCOUNT_INBOX_READ),
  [INBOX_ITEMS_READ.name]: liveProcedure(INBOX_ITEMS_READ),
  [INBOX_OLDER_READ.name]: liveProcedure(INBOX_OLDER_READ),
  [INBOX_SEARCH_READ.name]: liveProcedure(INBOX_SEARCH_READ),
  [MESSAGE_SEARCH_READ.name]: liveProcedure(MESSAGE_SEARCH_READ),
  [INBOX_THREAD_READ.name]: liveProcedure(INBOX_THREAD_READ),
  [TASK_RECORD_READ.name]: liveProcedure(TASK_RECORD_READ),
  [TASK_PAGES_READ.name]: liveProcedure(TASK_PAGES_READ),
  [AGENT_PAGES_READ.name]: liveProcedure(AGENT_PAGES_READ),
  [AGENT_ORIGIN_READ.name]: liveProcedure(AGENT_ORIGIN_READ),
  [AGENT_SUGGESTION_READ.name]: liveProcedure(AGENT_SUGGESTION_READ),
  [TASK_HISTORY_READ.name]: liveProcedure(TASK_HISTORY_READ),
  [TASK_COMMENTS_READ.name]: liveProcedure(TASK_COMMENTS_READ),
  [MEDIA_COMMENTS_READ.name]: liveProcedure(MEDIA_COMMENTS_READ),
  [PAGE_COMMENTS_READ.name]: liveProcedure(PAGE_COMMENTS_READ),
  [MANAGER_CHAT_READ.name]: liveProcedure(MANAGER_CHAT_READ),
  [MANAGER_CHAT_THREAD_READ.name]: liveProcedure(MANAGER_CHAT_THREAD_READ),
  [MANAGER_CHAT_PINS_READ.name]: liveProcedure(MANAGER_CHAT_PINS_READ),
  [MANAGER_THREADS_READ.name]: liveProcedure(MANAGER_THREADS_READ),
  [MESSAGES_READ.name]: liveProcedure(MESSAGES_READ),
  [MANAGER_THREAD_ROWS_READ.name]: liveProcedure(MANAGER_THREAD_ROWS_READ),
  [MANAGER_CHAT_PIN_ROWS_READ.name]: liveProcedure(MANAGER_CHAT_PIN_ROWS_READ),
  [AGENT_FOLLOWERS_READ.name]: liveProcedure(AGENT_FOLLOWERS_READ),
  [TASK_BROWSER_TABS_READ.name]: liveProcedure(TASK_BROWSER_TABS_READ),
  [AGENT_BROWSER_TABS_READ.name]: liveProcedure(AGENT_BROWSER_TABS_READ),
  [TASK_LIST_READ.name]: liveProcedure(TASK_LIST_READ),
  [TASK_ROWS_READ.name]: liveProcedure(TASK_ROWS_READ),
  [TASK_SEARCH_READ.name]: liveProcedure(TASK_SEARCH_READ),
  [TASK_PAGE_READ.name]: liveProcedure(TASK_PAGE_READ),
  [TASK_RELATIONS_READ.name]: liveProcedure(TASK_RELATIONS_READ),
  [PERSON_PAGE_READ.name]: liveProcedure(PERSON_PAGE_READ),
  [AUTOMATIONS_READ.name]: liveProcedure(AUTOMATIONS_READ),
  [AUTOMATION_WORKSPACE_RUNS_READ.name]: liveProcedure(AUTOMATION_WORKSPACE_RUNS_READ),
  [AUTOMATION_RUNS_READ.name]: liveProcedure(AUTOMATION_RUNS_READ),
  [AGENT_TRANSCRIPT_READ.name]: liveProcedure(AGENT_TRANSCRIPT_READ),
  [MACHINE_COMMANDS_READ.name]: liveProcedure(MACHINE_COMMANDS_READ),
  [TASK_INBOX_READ.name]: liveProcedure(TASK_INBOX_READ),
  [SIDEBAR_READ.name]: liveProcedure(SIDEBAR_READ),
  [WORKSPACES_READ.name]: liveProcedure(WORKSPACES_READ),
  [WORKSPACE_MEMBERS_READ.name]: liveProcedure(WORKSPACE_MEMBERS_READ),
  [WORKSPACE_INVITATIONS_READ.name]: liveProcedure(WORKSPACE_INVITATIONS_READ),
  [HOSTS_READ.name]: liveProcedure(HOSTS_READ),
  [MACHINES_READ.name]: liveProcedure(MACHINES_READ),
  [MACHINE_ASKS_READ.name]: liveProcedure(MACHINE_ASKS_READ),
  [WORKSPACE_MEMORIES_READ.name]: liveProcedure(WORKSPACE_MEMORIES_READ),
  [INSTALLED_SKILLS_READ.name]: liveProcedure(INSTALLED_SKILLS_READ),
  [WORKSPACE_INTEGRATIONS_READ.name]: liveProcedure(WORKSPACE_INTEGRATIONS_READ),
  [WORKSPACE_SANDBOX_MOVED_READ.name]: liveProcedure(WORKSPACE_SANDBOX_MOVED_READ),
  [WORKSPACE_ENVIRONMENT_READ.name]: liveProcedure(WORKSPACE_ENVIRONMENT_READ),
  [PULL_REQUEST_CHAPTERS_READ.name]: liveProcedure(PULL_REQUEST_CHAPTERS_READ),
  [REPOSITORY_PULL_REQUEST_CHAPTERS_READ.name]: liveProcedure(
    REPOSITORY_PULL_REQUEST_CHAPTERS_READ,
  ),
  [REPOSITORY_PULL_REQUEST_MOVED_READ.name]: liveProcedure(REPOSITORY_PULL_REQUEST_MOVED_READ),
  [INTEGRATION_STATUSES_READ.name]: liveProcedure(INTEGRATION_STATUSES_READ),
  [ACCOUNT_PREFERENCES_READ.name]: liveProcedure(ACCOUNT_PREFERENCES_READ),
  [VIEW_CHOICES_READ.name]: liveProcedure(VIEW_CHOICES_READ),
  [LATER_READ.name]: liveProcedure(LATER_READ),
  [COMPOSER_DRAFTS_READ.name]: liveProcedure(COMPOSER_DRAFTS_READ),
};
