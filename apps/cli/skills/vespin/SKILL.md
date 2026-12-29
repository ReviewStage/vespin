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

Find first, with a word of the project's or repository's name, and hand work to the Manager that owns it rather than starting a coding agent yourself:

```sh
vespin manager list billing                       # Managers whose name or instructions say billing
vespin task list --words billing                  # tasks named for it, each with its Manager
echo "Prorate plan changes" | vespin agent send <manager-id> -F -
vespin agent wait <manager-id>                    # until its turn ends
vespin agent chat <manager-id>                    # its answer, newest first

# Only where the person asked for a coding agent, or the work is one change on a task you found:
echo "Fix the login redirect" | vespin task create "Login redirect" --start --prompt -
vespin agent wait <agent-id> --timeout 1800       # exit code says how the turn ended
vespin agent logs <agent-id> --follow             # the work live; without --follow, the transcript so far
vespin agent checkout <agent-id>                  # fetch its branch and check it out here
```

- A Manager owns an area of work, named by the first line of its instructions. Reuse one that can take work (`agent view` says whether it is archived or failed for good); where none owns the area, the person's Chief of Staff can take it. `manager create` only where nothing fits or the person asked: each call makes another. One with limited access (`isPrivate` in the JSON) is opened to everyone only in its Settings in the app.
- `task create` takes the repository from this folder's `origin` (`-R owner/name` overrides). With `-q` it prints the task id, then the agent id. `--start` hands the agent the description (`-F description.md`); `--prompt <file|->` hands it a prompt instead.
- `agent checkout` must run inside a clone of the task's repository. `agent view <id>` prints the branch, pull request, and checks.
- Tasks are named by id, number, or key (`ACME-42`). Agents, threads, comment threads, and pages are named by id.
- A chat message that asks you names its Inbox thread, which `inbox answer` answers.

## Commands

Run `vespin <cmd> --help` for a group's commands and flags; `vespin --help` lists every group.

- `task`: list, view, create, update (status, parent, blockers, section), relate, follow, delete tasks, and read their repository's files (`task cat`, `task ls`). `section`: your sidebar sections.
- `description`: show, edit, history, restore a task's description. `comment`: list, add, reply, resolve comment threads on it. `page`: the pages agents showed.
- `agent`: start, list, view, wait, logs, checkout, send, chat, stop, continue, update (title, a Manager's personal name, model, pin, archive), rewind, delete, wake; its queue; its pull request (`diff`, `pr ready|merge|auto-merge`); a cloud agent's ports (`ports`, `share`, `forward`), browser tabs, shells, and run actions. `manager`: list and create Managers (`create --limited --member <email>` for one only you and those named can open), `limit-access`, its `members` (add, remove), its own `env` variables (set, delete), and for one with limited access the MCP `servers` it may use (set).
- `pr`: view any pull request the workspace reaches, mark files viewed, read or generate its chapters.
- `inbox`: list, view, answer, reply, close, start threads; read marks and reminders. `later`: messages you saved or set a reminder on.
- `memory`: list, search, save, forget the workspace's shared memory. `automation`: list, view, create, update, run, delete.
- `workspace`: list, use, create, members (remove, role), invitations (invite, uninvite), rename, slug, photo, leave, transfer, delete. `repo`: the workspace's repositories, their files, skills, issues, and your pins. `github`: your connection and classic token.
- Settings: `env` (cloud agents' environment variables), `setup` (sandbox install and setup scripts, run actions), `slack`, `skills`, `integrations`, `sentry`, `mcp` (connected clients), `keys` (provider keys and plans), `preferences`, `models`.
- `feedback <text…>`: tell Vespin's makers when a command is awkward, confusing, or missing something you needed. Never put a credential or anything private in it.

Before you act:

- Commands that delete, remove, disconnect, revoke, leave, or transfer, and `agent rewind`, `memory forget`, and `manager limit-access` (also spelled `make-private`), lose data or access: run them only when the person asked. Those that ask at a terminal need `--yes` when piped. Never `mcp revoke` the client you are running in unless the person means to cut it off.
- A key or token is read from stdin alone and never printed back. Pipe one in only where the person handed it to you for that use (`keys set`, `github token set`, `env set`, `manager env set`); otherwise ask them to run it.
- `description edit` and `setup edit` replace the whole text: run `show` first and edit that (piped, `show` prints JSON; take `.body`, or `.script`).
- `comment add|reply` reaches an agent only through a link, `[@<title>](https://vespin.dev/<workspace>/agent/<agent-id>)`; a bare `@name` asks no one. An empty `unsent` in its JSON doesn't prove a mentioned agent got it.
- `pr chapters --generate` is a slow model call on the person's own API key: read the chapters first, and generate only where none stand or they are stale.
- `manager members add` lets someone read a Manager's chat and tasks while its access is limited, and `manager servers set` lets it use its owner's connections: run them only when the person asked. `servers set` replaces the whole list, so run `manager servers <id>` first.
- `integrations connect` prints a sign-in link only the person can finish, so hand it to them. `skills install` hands outside instructions to every agent its scope reaches: show the person its preview before you pass `--yes`.
- A cloud agent's ports, tabs, shells, and run actions need its sandbox running: `agent wake` it first.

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

Use Vespin's MCP server when you have no shell, or can only call tools. `vespin mcp install claude-code|codex|copilot|cursor|vscode` connects an agent to it; claude-code, codex, and copilot also get Vespin's plugin, whose skill tells the agent how to sign in (`--mcp-only` adds the server alone).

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
