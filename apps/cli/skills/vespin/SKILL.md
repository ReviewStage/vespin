---
name: vespin
description: "Drive Vespin from a shell with the `vespin` command: create tasks, read, write, and restore their descriptions, comment on them, read the pages agents show, start coding agents and wait on them, find, make, message, and read the chat of Managers, check out an agent's branch, share a cloud agent's port by preview link, answer, start, mark read, and set reminders on inbox threads, manage the workspace's members and invitations, read and keep the workspace's shared memory, make and run automations, and list the workspace's GitHub repositories, read their files, and check the GitHub connection. Load it when asked to work with Vespin tasks, their descriptions, agents, Managers, inbox, memory, automations, or the workspace's GitHub repositories from a terminal, to script or pipe Vespin, or to wait on an agent and bring its branch local. Prefer Vespin's MCP server only when you have no shell."
---

# vespin

`vespin` is Vespin's command-line tool. It is never interactive when stdin is not a terminal, so you can run it from a shell tool.

## Setup

```sh
npx vespin login          # or: npm i -g vespin && vespin login
vespin whoami             # who is signed in, and their workspaces
vespin workspace use acme # default workspace; or -w acme / VESPIN_WORKSPACE per command
```

`login` opens a browser. Over SSH, or with no browser, run `vespin login --no-browser` and paste back the address the browser ends on; ask the person to do this, since only they can sign in. If `VESPIN_TOKEN` is set it is used first. Exit 3 means sign in again.

## Core loop

```sh
echo "Fix the login redirect" | vespin task create "Login redirect" --start --prompt -
vespin agent wait <agent-id> --timeout 1800   # exit code says how the turn ended
vespin agent checkout <agent-id>              # fetch its branch and check it out here
```

- `task create` takes the repository from this folder's `origin` (override with `-R owner/name`). With `-q` it prints the task id, then the agent id. `--start` hands the agent the description (`-F description.md`); `--prompt <file|->` hands it a prompt instead.
- To see the work live, use `vespin agent logs <id> --follow`. Without `--follow` it prints the transcript so far.
- `agent checkout` must run inside a clone of the task's repository. `agent view <id>` prints the branch, pull request, and checks.
- Tasks are named by id, number, or key (`ACME-42`). Agents, threads, comment threads, and pages are named by id.

## Managers

A Manager owns an area of work, named by the first line of its instructions, and plans the work it is handed and starts its agents; the person's Chief of Staff is their point person.

```sh
vespin manager list billing                    # Managers whose name or instructions say billing, each with what it owns
vespin task list --words billing               # tasks named for it, each with its Manager
echo "Prorate plan changes" | vespin agent send <manager-id> -F -
vespin agent wait <manager-id>                 # until its turn ends
vespin agent chat <manager-id>                 # its answer, newest first
```

- Find first, with a word of the project's or repository's name. Reuse a Manager that can take work (`agent view` says whether one is archived or failed for good) and hand it the request with `agent send` rather than starting a coding agent yourself; where none owns the area, the person's Chief of Staff can take it. Start a coding agent only where the person asked for one or the work is one change on a task you found.
- `manager create` only where nothing fits or the person asked for a new one: each call makes another.
- A chat message that asks you names its Inbox thread, which `inbox answer` answers.

Other commands:

| Command | What it does |
| --- | --- |
| `task list [--mine] [--status s] [--words w] [--manager <id\|none>]` · `task view <task>` · `task update <task> [--status] [--priority] [--assignee] [--name]` | Find, read, and change tasks; `--status done` marks one done |
| `task relate <task> --blocked-by\|--blocks\|--sub-task\|--parent <other> [--from kind]` | Move a relation between two tasks to another kind in one step, such as a blocker made a sub-task; `--from` defaults to the other side, turning the relation around |
| `task update <task> [--parent <task\|none>] [--blocked-by <task>] [--blocks <task>] [--remove-blocked-by <task>] [--remove-blocks <task>] [--section <section\|none>]` | Put a task under a parent or back at the top; add or take away the tasks it waits on and that wait on it (each flag again for each task); keep it in one of your sidebar sections |
| `workspace list` · `workspace use <workspace>` · `workspace create <name>` | Your workspaces, the default marked; make one the default; create one with you as its owner (the default stays until you `use` it) |
| `workspace members` · `workspace remove <member> [--yes]` · `workspace role <member> admin\|member` | The workspace's members (account id, role, name, email) and who left it; remove one, named by account id or email (the owner removes an admin or a member, an admin a member alone; it asks first, so pass `--yes` when piped); make one an admin or an admin a member (owner only) |
| `workspace invitations` · `workspace invite <email> [--role member\|admin]` · `workspace uninvite <invitation>` | The pending invitations, each with its id and accept link (`--json`); invite an address, emailed where the service sends mail, which prints the accept link to hand on (owners and admins; only the owner invites an admin); cancel one by id |
| `workspace rename <name>` · `workspace slug <slug>` | Rename the workspace (owners and admins; never your first workspace, named for you), its links unchanged; change its slug, the first step of its links, which only its owner may (links under the old slug still open it) |
| `workspace photo <file>` · `workspace photo --remove` | Set the workspace's photo from a PNG, JPEG, or WebP of at most 100,000 bytes, or remove it; its owner or an admin may |
| `workspace leave` · `workspace transfer <member>` · `workspace delete` (each `--yes` without a terminal) | Leave the workspace (anyone but its owner); hand it to one of its admins, by account id or email, becoming an admin; delete it and everything in it. The last two are the owner's alone and never your first workspace. Each asks first; run them only when the member asks |
| `section list` · `section create <title> [--emoji e]` · `section delete <section>` | Your sidebar sections in the workspace, with the tasks in each; make one; delete one (its tasks go back under Tasks). A section is named by id or title |
| `task cat <task> <path> [--commit sha]` · `task ls <task> [path] [-r]` | Read a file or list a folder of the task's repository as GitHub holds it, at the default branch's head or a commit (`cat`), never an agent's unpushed work in its sandbox |
| `task delete <task> [--yes]` | Delete a task for good, as the app's Permanently delete does: its agents are stopped first, then it goes with its description and their transcripts. It asks at a terminal; piped or from a coding agent it needs `--yes`, so delete only when the person asked |
| `task follow <task> [--member <who>]` · `task unfollow <task> [--member <who>]` | Follow or stop following a task yourself, or add or remove teammates as its followers (each `--member` again for each, by email, name, or id); an added follower's machines start off, and the assignee can't be removed. Who follows is the person's own choice, so change it only when they asked |
| `description show <task>` · `description edit <task> -F <file\|->` | Print the description as Markdown; replace it whole |
| `description history <task> [--before <r>]` · `description show <task> --revision <r>` · `description restore <task> <r>` | List the description's revisions, newest first, 50 a page (`--before` the revision it printed for older ones); print it as it stood after one; put one back, kept as a new revision, so restoring the one before undoes it |
| `comment list <task> [--page <id>] [--status open\|resolved\|all]` | Comment threads on the description, or on one of its pages; open ones unless asked |
| `comment add <task> --on "<words>" -F <msg\|->` · `comment reply <task> <thread> -F <msg\|->` · `comment resolve <task> <thread>` · `comment reopen <task> <thread>` | Start a thread on words copied exactly from the description (as much as stands there once); reply, which is sent to the agents in the thread and to each of the task's agents the words mention as a link, `[@<title>](https://vespin.dev/<workspace>/agent/<agent-id>)` (a bare `@name` asks no one). The comment is posted all the same where an agent cannot take it: the JSON's `unsent` lists those already in the thread (an archived one, say), never a newly mentioned one, so an empty `unsent` does not prove delivery (`-q` prints the thread id alone); resolve or reopen it |
| `page list --task <task>` · `page show <page> --task <task> [--version n]` | Pages agents showed on a task; one version's HTML (the newest by default) |
| `agent start <task> [-F prompt] [--model m --effort e] [--branch b] [--cloud\|--on <device>] [--follow\|--wait]` | Start an agent; `vespin models` lists `--model` and `--effort` values |
| `agent continue <id> [-F note] [--at <message-id>] [--model m --effort e] [--cloud\|--on <device>] [--follow\|--wait]` | Continue an agent as the app's Continue does: it is stopped, and a new agent on its task is handed its brief and transcript, then the note. The new agent runs as you, on your own Claude or ChatGPT plan, so a teammate's agent is handed over to you. `--at` forks at one of its assistant messages instead (ids from `agent logs --json`), and it goes on. It runs on the agent's model and where it runs unless you name them |
| `agent list [<task>] [--kind manager\|coder] [--words w] [-R owner/name] [--started-by <me\|member>] [--task-status s] [--pr owner/name#n] [--archived] [--offset n]` · `agent view <id>` | Agents and Managers, newest first, the workspace's 50 a page narrowed by the flags, archived ones only with `--archived` (`--offset` the `nextOffset` it printed); one agent's status |
| `manager list [words] [-R owner/name] [--started-by <me\|member>] [--archived]` · `manager create [<name>] [--template t] [-F <instructions\|->] [--model m --effort e] [--cloud\|--on <device>]` | The workspace's Managers, as `agent list --kind manager`; make one owned by you, from a name and its instructions or a starter template, on your default model and in the cloud unless named |
| `agent chat <id> [--thread <message>] [--cursor c] [--limit n]` | A Manager's chat, newest first, or one thread by any of its messages (`--cursor` the `nextCursor` it printed) |
| `agent send <id> [--thread <message> \| --queue [--message-id <uuid>]] -F <msg\|->` · `agent stop <id>` | Message an agent or a Manager, reply in one of a Manager's threads with `--thread` and any of its messages, or with `--queue` queue it behind the turn under way and any messages queued before it, to go once they are over (a paused queue sends nothing until `agent queue resume`); `--message-id` names the queued message with a UUID you mint, so a script can address it even where the send's answer was lost (a retry under it queues nothing more only while that message still waits); stop its turn (what it pushed stays) |
| `agent queue <id>` · `agent queue resume <id>` · `agent queue hold\|release\|delete <id> <message>` · `agent queue edit <id> <message> -F <msg\|->` · `agent queue steer <id> <message> [-F <msg\|->]` · `agent queue reorder <id> <message…>` | List what waits in an agent's queue (`-q` the message ids, in order), and change it as the app's queue controls do: resume a paused queue; hold a message so the queue stops at it, or release it; delete it; write it again (its files dropped); send it now into the turn under way, optionally in new words (its files dropped); or name every message in a new order |
| `agent update <id> --title t` · `--model m --effort e` · `--pin`/`--unpin` · `--archive [--reason r]`/`--unarchive` · `--disabled-servers a,b` | Change an agent, one change a call: rename it (empty clears), move it to another model from its next step, pin it in your sidebar, archive it (stopping a turn still running) or bring it back, or replace the MCP servers switched off for it (`""` switches all on) |
| `agent rewind <id> <message-id>` | Take an agent back to just before one of the lines sent to it (ids from `agent logs --json`), stopping it first; that line and everything after it are dropped, and its checkout stays as it is |
| `agent delete <id> [--yes]` | Delete an agent for good, stopping it first; its branch and pull request on GitHub stay. It asks at a terminal, and needs `--yes` anywhere else, so only pass `--yes` when the person asked for the delete |
| `agent wake <id>` | Resume a cloud agent's stopped sandbox and start its runner, so its next message, shell, or shared port answers at once; prints where the sandbox stands |
| `agent logs <id> [--worker <call-id>] [--call <call-id>]` | The whole transcript; `--worker` reads one of its workers' instead, by the `toolCallId` of the call that started it, and `--call` prints one call whole, its input and output (ids from `agent logs --json`) |
| `agent diff <id> [--stat] [--number n]` | The diff of an agent's pull request as GitHub holds it, every file's patch; `--stat` one line a file, `-q` the paths; `--number` another pull request of its repository |
| `agent pr <id> ready\|draft\|merge\|auto-merge [--method merge\|squash\|rebase] [--head sha] [--off] [--number n]` | Change the pull request on GitHub as you: mark it ready, turn it back into a draft, merge it now, or turn auto-merge on (`--off` turns it off). A merge is made against the head as it stands now unless `--head` pins the one you reviewed, by the first method the repository allows unless `--method` names one |
| `pr view <pr\|agent> [--checks] [--conversation] [--stat] [--diff] [--number n]` | Any pull request of a repository your workspace reaches, named `owner/name#n` or by its GitHub link, or an agent's by its id (`--number` another of its repository): its overview and description, or the parts named: its checks and deployments, its comments and reviews with their threads, its files one a line with which you marked viewed, every file's patch |
| `pr viewed <pr\|agent> <path…> [--unmark] [--number n]` | Mark files of a pull request viewed on GitHub as you, as its Viewed box does, or unmark them; name it as `pr view` does |
| `pr chapters <pr\|agent> [--generate] [--number n]` | A pull request's chapters, the story of its diff in reading order, as its Pull request tab shows them. Name it by its GitHub link or `owner/name#n` (in the workspace `-w` names), or by an agent's id for its own pull request (`--number` another of its repository). `--generate` makes them for the head now: one model call on your own API key, which costs money and takes a minute or more, so read first and generate only where none stand or they are stale |
| `agent ports <id>` | Ports a server listens on in a cloud agent's sandbox, and the one shared by link; none unless the sandbox is running |
| `agent share <id> <port>` · `agent share <id>` · `agent share <id> --stop` | Share a port by public link (replacing any shared before), print the link shared now, or close it; `-q` prints the link alone |
| `agent forward <id> [port…] [--local <port>]` | Serve a cloud agent's ports on `localhost` (the ones it listens on now, or those named) until Ctrl-C or its sandbox stops; a local port that will not listen is refused, so pick another with `--local` |
| `agent tabs <id>` · `agent tabs open <id> <address>` · `agent tabs take <id> <tab>` · `agent tabs hand-back <id> <tab>` | A cloud agent's browser tabs, each by id, who drives it, title, and address (never the page itself); open a page in its browser, such as a sign-in for a person to finish; take a tab over so the agent leaves it alone (it lapses a minute after the last `take`, which renews it); hand it back. `open` takes the new tab over for you |
| `inbox list [--unread]` · `inbox view <thread>` | Threads agents posted, and one thread with its open ask |
| `inbox answer <thread> <option>` · `inbox answer <thread> -F <json\|->` · `inbox reply <thread> -F <msg\|->` · `inbox close <thread>` | Answer a decide's option, `done` for a to-do, or a form as JSON by field (`inbox answer <thread>` alone acknowledges a notice, a thread that asks nothing, which tells its agent you saw it); write on the thread; close it, which tells its agent you do not want what it asked |
| `inbox read <thread>` · `inbox unread <thread>` · `inbox read-all` | Mark a thread read, or unread until you read it again; mark every thread of the workspace read. Yours alone; no agent hears of it |
| `inbox remind <thread> <when>` (or `snooze`) · `inbox remind <thread> --clear` | Keep a thread out of your inbox until `tomorrow`, `fri 3pm`, or `nov 12 9:30am` (a day alone at 9 AM, in your zone); end the reminder |
| `inbox start <agent> [-t <title>] -F <msg\|->` | Start a thread with an agent; it reaches the agent as your message, and it answers on the thread |
| `preferences` · `preferences set --model m --effort e [--context-window standard\|long]` | Your default model, effort, and context window, which an agent start naming none runs on; change it (`vespin models` lists the choices). The default is yours, the same in every workspace |
| `memory list` · `memory search [words…]` · `memory save <text…> [--replaces <id>]` · `memory forget <id>` | The workspace's shared memory: every memory, the few some words find, one kept as your words (or `-F <file\|->`; `--replaces` corrects one in place), one forgotten for good. |
| `automation list [--task <task>]` · `automation view <id>` | Automations you may read, and one with its prompt and newest runs |
| `automation create <name> --prompt <file\|-> (--cron <expr> [--timezone tz] \| --github <event> [--label l] [--branch b] \| --sentry <event> \| --trigger <json>) [-R owner/name…] [--task <task>] [--model m --effort e] [--scope personal\|workspace]` | Make an automation that starts an agent on its prompt each time it fires; `--cron` is read in this machine's time zone unless `--timezone` names one. A webhook trigger is made only in the app, which shows its secret once |
| `automation update <id> [--name] [--prompt] [--enable\|--disable] [trigger flags] [-R…] [--model m --effort e] [--scope]` · `automation run <id>` · `automation delete <id>` | Change one (options you leave out stay unchanged), run one now (`-q` prints the agent it started), delete one |
| `env list` · `env set <NAME>` · `env delete <NAME> [--yes]` | The workspace's environment variables, which every cloud agent in it is handed: their names (never a value); set one, its value read from stdin alone (`printf %s "$TOKEN" \| vespin env set NPM_TOKEN`) and never shown again; delete one. Set one only with a value the person gave you for that variable. Setting and deleting take an owner or admin; `delete` piped needs `--yes` |
| `integrations list` · `integrations connect <provider> [--account <connection>] [--add] [--no-browser]` | Your integrations' accounts, each by its connection name (`notion`, `notion-2`) and where it stands; begin connecting one, which prints the sign-in link (and opens it at a terminal): nothing is connected until the person signs in there, so hand a coding agent's link to them |
| `integrations tools <connection>` | The tools an account offers your agents, each by its name and what it does, or why its server listed none |
| `integrations rename <connection> <label>` · `integrations disconnect <connection> [--yes]` | Name an account; disconnect it, which takes its tools from your agents and revokes its grant. It asks at a terminal; piped or from a coding agent it needs `--yes`, so disconnect only when the person asked |
| `sentry list` · `sentry disconnect <installation> [--yes]` | The Sentry organizations linked to the workspace; disconnect one (owners and admins), so its issues and alerts start no automation. Linking one takes the app |
| `mcp clients` · `mcp revoke <client> [--yes]` | The coding agents you allowed on Vespin's MCP server, each by its client id; revoke one, which deletes your consent and its tokens, so it must sign in again. It asks at a terminal; piped or from a coding agent it needs `--yes`, so revoke only when the person asked, and never the client you are running in unless they mean to cut it off |
| `agent shells <id>` · `agent shell <id> <shell>` | A cloud agent's run action shells; follow one's output, read-only, until it ends (Ctrl-C stops following and leaves it running) |
| `repo list` · `repo add <owner/name>` · `repo remove <owner/name>` | The GitHub repositories you can choose for a task in the workspace, each marked `app` (the workspace's installation) or `token` (added on a member's own GitHub token), and those your token may add; add one on your token, or remove one added on a token (its adder or an owner or admin) |
| `repo cat <owner/name> <path> [--commit sha]` · `repo ls <owner/name> [path] [-r]` · `repo skills <owner/name>` | Read a file or list a folder of a repository the workspace reaches, as GitHub holds it at the default branch's head (or a commit, for `cat`), with no task naming it; the skills an agent may load by name there, the repository's then your installed ones |
| `repo issue <owner/name> <number>` | The title, state, and link of an issue or pull request by its number |
| `slack show` · `slack set [--notifications on\|off] [--repo <owner/name\|none>] [--channel <channel> [--join\|--leave]]` · `slack disconnect [--yes]` | The workspace's Slack bot: its team, your notifications, the repository Slack starts work in, and (to an owner or admin) its channels. `set` changes your notifications, the workspace's repository, or with `--channel` (id or name) puts the bot in a public channel or takes it out, and `--repo` sets that channel's own. `disconnect` asks first unless `--yes`, which a script must pass; connecting the bot is done in the app |
| `repo pins` · `repo pin <owner/name>` · `repo unpin <owner/name>` | The repositories you pinned in your sidebar, newest first; pin or unpin one |
| `skills list` · `skills view <skill>` · `skills install <source> [--preview] [--scope personal\|workspace] [--skill name] [--name n --description d] [--yes]` · `skills remove <skill> [--yes]` | The skills installed for your agents (the workspace's, then yours); read one's `SKILL.md`; install from a GitHub repository, a folder link, an `npx skills add` line, or a skill's text (`-` on stdin): it prints the preview first, then asks, so pass `--yes` when piped, and `--preview` installs nothing; remove one, which asks the same. A skill is named by id or name. Installing hands outside instructions to every agent the scope reaches, so show the person the preview first |
| `keys list` · `keys set <anthropic\|openai> [--plan]` · `keys remove <provider> [--plan] [--id id] [--yes]` · `keys for-agents <provider> on\|off [--id id]` | Your own provider keys and plans, which pay for your agents: which are set and how each stands (never a key); add an API key from stdin, checked with the provider first, or with `--plan` your Claude plan as `claude setup-token` printed it (a ChatGPT plan connects in the app alone); remove one (the first unless `--id`, which `list` prints); whether your plan pays for agents by default |
| `github status` | Whether your GitHub account is connected to Vespin, and its login; connecting is done in Vespin's Settings. Your token is never printed |
| `github token show` · `github token set` · `github token remove [--yes]` | Your own classic GitHub token: the login it belongs to, its status, and expiry (never the token); save one from stdin, replacing the one set, which GitHub checks first; remove it |
| `setup show [--repo owner/name]` · `setup edit [--repo owner/name] -F <file\|->` | The workspace's cloud sandbox setup: its install script (run once in each build of a repository's base snapshot), each repository's setup script (run once in each new agent sandbox after its checkout), and each repository's run actions. `edit` replaces the install script, or with `--repo` that repository's setup script, whole; an empty script removes it. Saving takes an owner or admin |
| `setup actions [--repo owner/name]` · `setup actions add --repo owner/name --label l --command c [--default] [--position n]` · `setup actions edit <id> [--label l] [--command c] [--default\|--no-default] [--position n]` · `setup actions remove <id>` | A repository's run actions, the commands a member runs in its cloud agents' sandboxes from the Run menu: list them with their ids, or add, change, move, or remove one. Each change edits the list as it stands, so it never undoes another made meanwhile; an icon is `--emoji` or `--glyph` with `--color`. Saving takes an owner or admin |
| `agent run <id> <action-id> [--stop]` | Run one of a cloud agent's repository's run actions in its sandbox, in a shell of its own, or interrupt it; a stopped sandbox is refused, so `agent wake` it first |
| `feedback <text…>` (or `-F <file\|->`) | Send feedback on Vespin to the people who make it, signed as yours and marked as an agent's. Send one whenever a command is awkward, confusing, or missing something you needed: what you were doing, which command, and what would have worked better. Never put a credential or anything private in it |

A key or token is read from stdin alone, never from an argument, and no command prints one back; Vespin's MCP server has no tool for either. Pipe one in only where the person handed it to you; otherwise ask them to run `keys set` or `github token set` themselves. `keys remove` and `github token remove` ask at a terminal; piped they need `--yes`, so remove only when the person asked.

`description edit` replaces the whole description, so run `description show` first and edit that; piped, `show` prints JSON, so take its `body` (`jq -r .body`). `setup edit` is the same: take `setup show --repo owner/name`'s `.script`, or `setup show`'s `.install.script`. Run `vespin <group> --help` for any flag not listed here.

## Conventions

- **Output:** stdout is JSON when piped or captured (what you get from a shell tool), or with `--json`; `-q` prints ids only, one a line. Notes and errors go to stderr, so stdout is the answer alone.
- **Input:** `-F -` (or `--prompt -`) reads stdin; only one flag may read stdin per command. Pass text through a pipe or file, never as a long argument.
- **Exit codes:** 0 ok, 1 refused (missing task, bad input, a limit), 2 usage, 3 not signed in, 4 network or server error, 5 the agent's turn failed or was stopped, 6 `--timeout` passed with the turn still running. `agent wait` and `--wait` use 5 and 6; their JSON says which.
- **Never wait on a prompt:** every id is an explicit argument. If a command needs a person (sign-in, an answer only they can give), stop and ask them.

## Anything without a command

`vespin api <GET|POST|PUT|PATCH|DELETE> <path> [-F <json|->]` calls any hosted procedure and prints its JSON:

```sh
vespin api GET /api/workspaces
echo '{"name":"Research"}' | vespin api POST /api/workspaces -F -
```

## CLI or MCP

Use the CLI when you have a shell: scripting, piping and filtering output (`--json | jq`), waiting on an agent with `agent wait`, streaming with `agent logs --follow`, and checking out an agent's branch locally. It also knows your working folder's repository.

Use Vespin's MCP server when you have no shell, or can only call tools. `vespin mcp install claude-code|codex|copilot|cursor|vscode` connects an agent to it; claude-code, codex, and copilot also get Vespin's plugin, whose skill teaches the server's tools (`--mcp-only` adds the server alone).

## Examples

Fan out two agents, wait on both, then check out the first:

```sh
a=$(echo "Add tests for the redirect" | vespin agent start ACME-42 -F - -q)
b=$(echo "Update the docs for the redirect" | vespin agent start ACME-42 -F - -q)
vespin agent wait "$a" && vespin agent wait "$b" && vespin agent checkout "$a"
```

Edit a description in a pipe:

```sh
vespin description show ACME-42 | jq -r .body | sed 's/- \[ \] Tests/- [x] Tests/' | vespin description edit ACME-42 -F -
```

Hand someone a preview of the server a cloud agent runs on port 3000 (its sandbox must be running):

```sh
vespin agent ports "$id"                  # what listens, and what is shared
url=$(vespin agent share "$id" 3000 -q)   # the public link; anyone holding it can open it
vespin agent share "$id" --stop           # close it when done
```

Review an agent's pull request, then merge it once its checks pass, against the head you read:

```sh
vespin agent diff "$id" --stat                          # the files it changes
vespin agent diff "$id" | less                          # every patch
head=$(vespin agent diff "$id" --json | jq -r .pullRequest.headSha)
vespin agent pr "$id" auto-merge --head "$head"         # refused if it pushed since
```

Answer the first unread thread:

```sh
t=$(vespin inbox list --unread -q | head -1)
vespin inbox view "$t" --json     # read the ask
vespin inbox answer "$t" Approve
```

Continue an agent whose turn failed or was stopped (exit 5 alone, since continuing stops it), with a note, and wait on the new one:

```sh
status=0; vespin agent wait "$id" || status=$?
if [ "$status" -eq 5 ]; then
  next=$(echo "Pick up where it stopped" | vespin agent continue "$id" -F - -q) && vespin agent wait "$next"
fi
```

React to how a wait ended:

```sh
vespin agent wait "$id" --timeout 600; case $? in
  0) vespin agent checkout "$id" ;;
  5) vespin agent logs "$id" | tail -50 ;;
  6) vespin agent send "$id" -F - <<< "Status?" ;;
esac
```

Read a pull request's chapters, generating them only where none stand yet:

```sh
state=$(vespin pr chapters acme/app#42 --json | jq -r .pullRequest.chapters.status)
[ "$state" = none ] && vespin pr chapters acme/app#42 --generate   # slow; spends your API key
```
