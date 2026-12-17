# Running the desktop app

`./scripts/run.sh` builds and launches the desktop app on a Mac. This note
covers running more than one instance and running against a Vercel Preview.

```sh
./scripts/run.sh                   # the plain instance, signed in to vespin.dev
./scripts/run.sh --fixture smoke   # deterministic fixture data, no account needed
./scripts/run.sh --instance second # a named instance beside the running one
./scripts/run.sh --keep-running    # leave every running instance as it is
./scripts/run.sh --preview         # this branch's Vercel Preview, as its own instance
```

## Instances

A plain `./scripts/run.sh` is "Vespin Dev". It quits any running Vespin first:
its own earlier run, a test build, and the installed release
(`scripts/lib/workspace.sh`). `--instance <name>` (lower-case letters, digits,
and single hyphens) launches "Vespin Dev <name>" beside it and replaces only
that instance's earlier run. `--keep-running` leaves every running instance
alone; the new launch then quits at startup and brings the running panel
forward.

Each instance has its own profile under
`~/Library/Application Support/Vespin Dev <name>/` (sign-in, settings, window
place, single-instance lock) and its own `Vespin Dev <name> Safe Storage`
Keychain entry. Its window titles end in `(<name>)`, and no development run
claims `vespin:` links. A named instance signs in on its own. To start one
over, quit it and delete its profile folder; to forget it for good, also
delete its Keychain entry in Keychain Access.

Two instances launched from one checkout share one build in
`apps/desktop/dist`. A second launch rebuilds it, and the first instance loads
the new build only when it opens or reloads a window.

When an agent runs a command on your Mac, the first signed-in instance of your
account to read it runs it, in your login shell. To keep an instance from
taking commands, set Settings › This Mac › "Let agents run commands on this
Mac" to Never.

## Vercel Previews

No push builds a Vercel Preview. Run `vercel deploy` from the branch's
checkout, or use Create Deployment in Vercel, then pass the address it prints
as `--preview URL`. A `--preview` run with no `--instance` gets its own
instance, `preview-<branch>` or `preview-<host>`, with its own sign-in. It is
signed in to the Preview's own database, so it takes only that Preview's
commands.

A branch that changes the cloud agents' image (`apps/web/agent-image/`,
`packages/agent-runner`) needs that image pushed before its Preview can start
an agent. Pull requests skip the Agent image job, so run CI on the branch by
hand first: `gh workflow run ci.yml --ref <branch>`. That run uses the
branch's own `ci.yml`, so a branch cut before the manual trigger landed takes
`main` first.
