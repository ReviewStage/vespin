# @repo/service

The hosted service's logic. `apps/web/server` holds only the deployment shell
(Vercel function entries, the runtime edge, and bundling) and imports
everything else from here.

The package has no barrel: each module is its own subpath
(`@repo/service/http/http-effect`), and test builders live at
`@repo/service/testing/<name>`. Modules are grouped by domain (`auth/`,
`github/`, `tasks/`, `agents/`, …). `src/core.ts` re-exports the workspace
packages the service builds on for its own use only.

## Documentation

- [Auth](docs/auth.md): sign-in, bearer resolution, and the admin resource
- [Accounts](docs/accounts.md): accounts, workspaces, preferences, provider keys, dictation, models, and push notifications
- [Tasks](docs/tasks.md): tasks, chapters, the hosted conversation store, and sync
- [Agents](docs/agents.md): the agent service and the routes its runners call
- [Automations](docs/automations.md): saved agent starts fired by schedules and events
- [MCP servers](docs/mcp.md): the member MCP server and outside MCP clients
- [Integrations](docs/integrations.md): the MCP integrations agents use and how their connectors are set up
- [GitHub App](docs/github-app.md): Sign in with GitHub, installations, tokens, and webhooks
- [Slack bot](docs/slack-bot.md): the Slack app that messages workspace members
- [Sentry integration](docs/sentry-integration.md): Sentry events that fire automations
- [Maintenance](docs/maintenance.md): the scheduled sweep and maintenance routes
