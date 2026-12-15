# Vespin Agent Plugin

An [Agent Plugin](https://agent-plugins.org/specification) that connects a coding agent to Vespin's MCP server at https://vespin.dev/api/mcp and teaches it the server's tools in the `vespin` skill. The client signs you in to Vespin in a browser the first time it connects, so the plugin holds no credential.

- `plugin.json`, `mcp.json`, and `skills/` are the Agent Plugins 1.0 package, which Codex and GitHub Copilot read.
- `.claude-plugin/plugin.json` carries the same server for Claude Code, which reads its own plugin format.

Install it with `npx vespin mcp install claude-code`, `codex`, or `copilot`, which writes this folder under `~/.config/vespin/plugin` and adds it to the client as a local marketplace.

This folder is generated from the member MCP server by `packages/service/scripts/agent-plugin.ts`. Change the server's instructions or tools and run `pnpm --filter @repo/service agent-plugin`.
