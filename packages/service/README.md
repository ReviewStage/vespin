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

- [Constraints](docs/constraints.md): what no type, lint, or test holds; read
  before changing sign-in, tokens, sandboxes, billing, webhooks, or stored data
- [Setting up a deployment](docs/setup.md): the key ring, the GitHub, Slack, and
  Sentry apps, and the integration connectors
