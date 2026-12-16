---
name: vespin
description: "Work in Vespin through its MCP server: find and read tasks, agents, Managers, pages, and inbox threads, hand a request to the Manager that owns its area, start a coding agent and wait on it, and link what you name so it opens in Vespin. Load it when asked to do anything in Vespin, or before you call a tool of the vespin MCP server."
---

# Vespin

This plugin connects you to Vespin's MCP server, `vespin`, at https://vespin.dev/api/mcp. Your client signs the member in to Vespin in a browser the first time it connects. Where a tool cannot reach Vespin, ask the member to sign in to `vespin` from your client's list of MCP servers.

## How to work in it

In Vespin, a member works through tasks with agents. In each workspace, Managers own areas of work, each named by the first line of its instructions, and the member's Chief of Staff is their point person; work flows through them as tasks, which coding agents carry out. Before you make a Manager, a task, or an agent for a request, find what already stands for it: list_agents with a word of the project's or repository's name, manager true and archived false for the Managers, and list_tasks with the same word, whose tasks name the Manager they are under. Reuse a match that can take work, never one archived or failed for good, which read_agent tells of a Manager a task names: message its Manager or start on its task. Make a new one only where none fits or the member asked for a new one. A Manager plans the work it is handed and starts its agents, so hand a request to one with message_agent rather than starting a coding agent yourself; where no Manager owns its area, the member's Chief of Staff can take it and make a Manager or a task for it. Start a coding agent with start_agent only where the member asked for one or the work is one change on a task you found. Follow either with wait_for_agent, then read a Manager's answer with read_manager_chat and a coding agent's work with read_agent_transcript. Name a thing of Vespin's as a Markdown link whose words are `@` and its name, which Vespin draws as its chip and which opens it anywhere else: A thing of Vespin's a tool answered, an agent, a task, an automation, a member, a thread, or a page, by its link built from the id that tool answered, under the workspace's address `https://vespin.dev/<workspace>`, its words the name it answered, never the name in quotes or a bare id: an agent `https://vespin.dev/<workspace>/agent/<agent-id>`, a task `https://vespin.dev/<workspace>/task/<task-id>`, an automation `https://vespin.dev/<workspace>/automation/<automation-id>`, a member `https://vespin.dev/<workspace>/person/<user-id>`, a thread `https://vespin.dev/<workspace>/inbox/<item-id>`, and a page under the task it was shown on, `https://vespin.dev/<workspace>/task/<task-id>/page/<page-id>`, or, for one shown on no task, under the agent it stands on, `https://vespin.dev/<workspace>/agent/<agent-id>/page/<page-id>`, and a section of a page as that link plus `#<heading-id>`; such as `[@Nightly triage](https://vespin.dev/<workspace>/automation/<automation-id>)`. Write one only once the tool that answers its id has answered, never with a placeholder for the id, so a thing you start is linked only in a call after the one that starts it. The workspace is the slug list_workspaces names it by.

## Tools

Read a tool's own description before you call it: it says when to call it, and what the member must have asked for first.

- `list_workspaces`: List the workspaces the member you act for belongs to
- `list_workspace_members`: List the members of a workspace the member you act for belongs to, as its Settings › Members page shows them, owners first, then admins, then members
- `set_workspace_slug`: Change the slug of a workspace the member you act for owns, the first step of its links, as its Settings › General page would
- `rename_workspace`: Rename a workspace the member you act for owns or is an admin of, as its Settings › General page would
- `remove_workspace_member`: Remove another member from a workspace, as its Settings › Members page would
- `change_workspace_member_role`: Make another member of a workspace the member you act for owns an admin, or an admin a member, as its Settings › Members page would
- `list_workspace_invitations`: List the pending invitations of a workspace the member you act for owns or is an admin of, as its Settings › Members page shows them, soonest to expire first
- `invite_to_workspace`: Invite an address to a workspace the member you act for owns or is an admin of, as its Settings › Members page would
- `cancel_workspace_invitation`: Cancel a pending invitation to a workspace the member you act for owns or is an admin of, as its Settings › Members page would, so its accept link stops working
- `set_workspace_photo`: Set or remove the photo of a workspace the member you act for belongs to, the picture beside its name in the sidebar and the workspace switcher, as its Settings › General page would
- `list_tasks`: List the tasks of a workspace the member belongs to, started by any member, the Done and Canceled ones among them
- `read_task`: Read one task the member can open, a teammate's included, by its id in whichever of the member's workspaces it stands, or by its key (such as ACME-42) in the workspace named
- `list_agents`: List the coding agents and Managers of a workspace the member belongs to, on any task and started by any member
- `read_agent`: Read one coding agent or Manager the member can see, by its id, on any task and started by any member, in whichever of the member's workspaces it stands
- `read_agent_changes`: Read what a coding agent the member can see published, by its id, as its Pull request and Changes tabs show it
- `read_agent_transcript`: Read the whole transcript of a coding agent or Manager the member can see, by its id, or of one of its workers, page by page
- `wait_for_agent`: Wait on a coding agent or Manager the member can see, by its id, rather than polling read_agent
- `read_manager_chat`: Read a Manager's chat as the member sees it in the app, by the Manager's id
- `read_page`: Read a page an agent showed, by the page's id, in whichever of the member's workspaces it stands
- `read_task_file`: Read a file of the task's repository on GitHub, for a task the member can open, by the task's id, the file's path, and the branch or commit to read at, as the task's File tab shows it
- `list_task_folder`: List a folder of the task's repository on GitHub, for a task the member can open, by the task's id and the branch or commit to list at, as the tree beside its File tab lists it
- `list_models`: List the models the member may start an agent on, as they are offered them
- `list_machines`: List the places start_agent may run the member's agents (runsOn)
- `update_preferences`: Change the member's own preferences, as their Settings would
- `create_task`: Make a task in a workspace the member belongs to, as the member's own sidebar New task would
- `update_task`: Change a task the member can open, by its id, or by its key in the workspace named, a teammate's included, as the member's own task menu would
- `change_task_relation`: Move one relation between a task the member can open and another task of its workspace from the kind it stands in to another, in one step, as the task head's menu changes a relation's kind in place
- `delete_task`: Delete a task the member can open for good, by its id, a teammate's included, in whichever of the member's workspaces it stands, or by its key in the workspace named, as the app's Permanently delete would
- `edit_description`: Take notes on the description of a task the member can open, by its taskId, its id or its key in the workspace named, as the member's own edit, which read_task reads first
- `list_description_revisions`: List the history of a task's description, by its taskId, as its History tab does
- `read_description_revision`: Read one revision of a task's description, by its taskId and the revision's number (seq)
- `restore_description_revision`: Put one revision of a task's description back as its text, by its taskId and the revision's number (seq), as the History tab's Restore does
- `create_section`: Make a section in the member's sidebar of a workspace they belong to, to keep tasks in
- `delete_section`: Delete one of the member's sidebar sections, by its id as list_tasks answered it, as their Delete section would
- `start_agent`: Start a new coding agent as the member
- `create_manager`: Make a new Manager in a workspace the member belongs to, as the member's own New Manager would
- `message_agent`: Send a coding agent or Manager the member can see a message, by its id, as the member's own words, as their composer would
- `change_agent_queue`: Change the queue of a coding agent or Manager the member may message, by its id, as their queue controls would
- `stop_agent`: Stop a coding agent or Manager the member can see, by its id, as their Stop button would
- `update_agent`: Change a coding agent or Manager the member can see, by its id, as the member's own menu, model chip, and composer would
- `archive_agent`: Archive a coding agent or Manager the member can see, by its id, as the member's own Archive agent would, the archive recorded as the member's own
- `unarchive_agent`: Bring an archived coding agent or Manager the member can see back, by its id, as the member's own Unarchive would
- `rewind_agent`: Rewind a coding agent the member can see, by its id, as the member's own Rewind would
- `delete_agent`: Delete a coding agent or Manager the member can see, by its id, for good, as the member's own Delete agent would
- `wake_agent`: Wake the cloud sandbox of a coding agent the member can see, by its id, as the member's own Resume would
- `list_agent_ports`: List the TCP ports a server listens on in the cloud sandbox of a coding agent the member can see, by its id, such as a dev server it started, the lowest first, and the port it shares by link now, if any, with that link, to choose one to share with share_agent_port
- `share_agent_port`: Share a port of the cloud sandbox of a coding agent the member can see, by its id, by a link, so a running app, such as a dev server it started, opens from a browser, as the member's Share would
- `list_repositories`: List the GitHub repositories the member can choose for a task in a workspace, as the repository chip lists them
- `set_token_repository`: Add a GitHub repository to a workspace on the member's own GitHub token, as Settings › Workspace's Add repository does, so its tasks and agents may work in it where the workspace's installation does not reach it
- `read_repository_file`: Read a file of a GitHub repository the workspace reaches, by its full name and the file's path, with no task naming it
- `list_repository_folder`: List a folder of a GitHub repository the workspace reaches, by its full name, with no task naming it, at the branch or commit you name
- `list_repository_skills`: List the skills a developer may choose by name for an agent in a workspace, as the composer's / list offers them
- `read_github_issue`: Read the title, page, and state of an issue or a pull request of a GitHub repository the workspace reaches, by its full name and the number, as a link to it draws
- `read_github_connection`: Read whether the member you act for has connected their GitHub account to Vespin, which pull request changes on GitHub are made as, and their GitHub login where it is
- `list_agent_browser_tabs`: List the tabs open in the cloud browser of a coding agent the member can see, by its id, the oldest first, as the agent's Browser tab lists them
- `open_agent_browser_tab`: Open a tab at an http or https address in the cloud browser of a coding agent the member can see and controls, by its id, as the member's Browser tab opens one, such as a sign-in page the member should finish for the agent
- `take_over_agent_browser_tab`: Take over a tab in the cloud browser of a coding agent the member controls, by the agent's id and the tab's, as the member's Browser tab's Take over does, so the agent does not act on it, or move the member's own takeover on
- `hand_back_agent_browser_tab`: Hand a tab the member drives in a coding agent's cloud browser back to the agent, by the agent's id and the tab's, as the member's Browser tab's Hand back does, so the agent may act on it again
- `read_inbox`: Read what waits on the member you act for in a workspace's inbox, where its coding agents and Managers ask them things in threads
- `answer_ask`: Answer the open ask of a thread in the member's inbox as the member, as they would in the window
- `acknowledge_thread`: Acknowledge a notice in the member's inbox, an open thread that holds no ask, as the member's Got it in the window does, at the revision read_inbox answered, so a thread its agent changed since is not settled unseen
- `reply_to_thread`: Write a message on a thread in the member's inbox as the member, open or settled
- `close_thread`: Close an open thread in the member's inbox without answering it, as the member, at the revision read_inbox answered, so a thread its agent changed since is not closed unseen
- `mark_thread_read`: Mark a thread in the member's inbox read or unread for them alone, as they would in the window
- `mark_inbox_read`: Mark every thread of a workspace's inbox read for the member you act for, open or settled, as Mark all read does in the window
- `remind_thread`: Set a reminder on a thread in the member's inbox for them alone, as Remind me does in the window
- `remind_message`: Set a reminder on one message for the member alone, as Remind me about this does in the window
- `save_message`: Save one message for later for the member alone, as Save for later does in the window, or take it out of their Later list
- `list_later`: The member's Later list, across their workspaces
- `start_thread`: Start a thread in the member's inbox with a coding agent they may message, as the member, as a new mail is written
- `agent_pull_request_action`: Make one change to a pull request of the repository of a coding agent the member can see, by the agent's id and the pull request's number, in whichever of the member's workspaces it stands, as the agent's Pull request tab makes it
- `read_pull_request`: Read a pull request one part a call, as its Pull request tab draws it, by its number
- `mark_pull_request_files_viewed`: Mark files of a pull request as viewed, or unmark them, as GitHub's own Viewed box does
- `read_pull_request_chapters`: Read a pull request's chapters as its Pull request tab shows them
- `generate_pull_request_chapters`: Generate a pull request's chapters for its head now, as its Pull request tab's Generate does, then answer them as read_pull_request_chapters does
- `read_comments`: Read the comment threads on the description of a task the member can open, by its taskId, a teammate's included, in whichever of the member's workspaces it stands, or on one of its pages or media attachments where you name page or media, or on a page or a picture or video the member can open, such as one in a Manager's chat, where you name page or media without taskId
- `comment_on_description`: Start a comment thread on words of the description of a task the member can open, by its taskId, as the member's own comment in the description's margin
- `reply_to_comment`: Reply in one comment thread on the description of a task the member can open, or on one of its pages or pictures, or, leaving taskId out, on any picture or video the member can open, by the thread's id, as the member's own reply in the window would
- `update_comment`: Resolve or reopen one comment thread on the description of a task the member can open, or on one of its pages or pictures, or, leaving taskId out, on any picture or video the member can open, by the thread's id, as the member's own Resolve or Reopen would
- `search_memory`: Search the shared memory of a workspace the member belongs to
- `save_memory`: Keep a fact or convention in the shared memory of a workspace the member belongs to, as the member's own words
- `list_memories`: List every memory in the shared memory of a workspace the member belongs to, most recently kept or corrected first, as Settings › Memory lists them
- `forget_memory`: Forget one memory of a workspace the member belongs to, by its id, as their Forget in Settings › Memory would
- `list_automations`: List the automations of a workspace the member belongs to that the member may read, newest first
- `create_automation`: Make an automation in a workspace the member belongs to, as their own automations page would
- `update_automation`: Change an automation the member may change, by its id as list_automations answered it, in whichever of the member's workspaces it stands, as its editor on the automations page would
- `run_automation`: Run an automation the member may run now, by its id as list_automations answered it, in whichever of the member's workspaces it stands, as its Run now on the automations page would
- `delete_automation`: Delete an automation the member may delete, with its history of runs, by its id as list_automations answered it, in whichever of the member's workspaces it stands, as its Delete on the automations page would
- `list_integrations`: List the member's own integrations, as Settings › Connected accounts shows them
- `connect_integration`: Begin connecting one of the member's integrations, as their Connect in Settings › Connected accounts does, and answer the link they open in their own browser to sign in to the provider
- `list_integration_tools`: List the tools one of the member's connected integration accounts offers their agents, by its connection name, as Settings › Connected accounts lists them
- `rename_integration`: Rename one of the member's integration accounts, by its connection name, as their Rename in Settings › Connected accounts does
- `disconnect_integration`: Disconnect one of the member's integration accounts, by its connection name, as their Disconnect in Settings › Connected accounts does
- `list_mcp_clients`: List the outside MCP clients the member allowed to act for them on Vespin's MCP server, as Settings › MCP lists them, and the server's address
- `revoke_mcp_client`: Revoke one outside MCP client the member allowed, by its id, as Revoke in Settings › MCP does
- `list_sentry_installations`: List the Sentry organizations a workspace the member belongs to has linked through Vespin's Sentry integration, as its Settings › Workspace shows them
- `disconnect_sentry`: Disconnect one of a workspace's Sentry installations, by its id, as its Disconnect in Settings › Workspace does
- `read_sandbox_setup`: Read the cloud sandbox setup of a workspace the member belongs to, as its Settings › Cloud environment shows it
- `edit_sandbox_setup`: Save one script of the cloud sandbox setup of a workspace the member is an owner or an admin of, as its Settings › Cloud environment would
- `edit_run_action`: Add, change, move, or remove one run action of a repository in a workspace the member is an owner or an admin of, as its Settings › Cloud environment would
- `run_action`: Run one of the run actions of a coding agent's repository in its cloud sandbox, by the agent's id and the action's, as the member's press in the agent's Run menu would
- `stop_run_action`: Interrupt what a run action runs in a coding agent's cloud sandbox, by the agent's id and the action's, as the member's Stop in the agent's Run menu would, even one removed from its repository's list since it started
- `list_installed_skills`: List the skills installed into a workspace the member belongs to that the member's agents load, as Settings › Skills lists them
- `read_installed_skill`: Read one installed skill the member sees, by its id, as its View in Settings › Skills shows it
- `preview_skill_install`: Read what installing from a source would install, as Add skill in Settings › Skills shows it before its Install, installing nothing
- `install_skill`: Install skills from a source for the member's agents, as Add skill's Install in Settings › Skills does once its preview is shown
- `remove_installed_skill`: Remove an installed skill the member may remove, by its id, with its files, as its Delete in Settings › Skills does
- `read_slack_bot`: Read the workspace's own Slack bot as its Settings show it
- `update_slack_bot`: Set the workspace's own Slack bot as its Settings do, each change optional and all made together or none
- `disconnect_slack_bot`: Disconnect the workspace's own Slack bot, as its Disconnect in Settings does
- `list_repository_pins`: List the repositories the member pinned in their sidebar, which groups their tasks by repository, newest pinned first
- `pin_repository`: Pin a repository in the member's sidebar, or unpin it, as their sidebar's Pin does
- `list_environment_variables`: List the environment variables of a workspace the member belongs to, which every cloud agent its members start is handed, as Settings › Cloud environment lists them
- `set_environment_variable`: Set one environment variable of a workspace the member owns or administers, as Settings › Cloud environment's Add or Replace value would
- `delete_environment_variable`: Delete one environment variable of a workspace the member owns or administers, by its name as list_environment_variables answered it, as Settings › Cloud environment's Delete would
- `create_workspace`: Create a new workspace, with the member you act for as its owner, as Create workspace in the app makes one
- `send_feedback`: Send product feedback to the people who make Vespin, signed with the member's name and email and marked as sent by an agent
