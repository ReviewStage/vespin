import { Effect, Result } from "effect";

export interface TriggerAppService<Settings, NotConfigured> {
  readonly settings: Effect.Effect<Settings, NotConfigured>;
  readonly workspaceSettings: (workspaceId: string) => Effect.Effect<Settings, NotConfigured>;
  readonly configured: (workspaceId: string) => Effect.Effect<boolean>;
}

export function triggerAppService<Settings, NotConfigured>(
  settings: Settings | undefined,
  allowedWorkspaces: ReadonlySet<string> | undefined,
  refused: { readonly unset: NotConfigured; readonly notAllowed: NotConfigured },
): TriggerAppService<Settings, NotConfigured> {
  const read = settings === undefined ? Effect.fail(refused.unset) : Effect.succeed(settings);

  const workspaceSettings = (workspaceId: string) =>
    allowedWorkspaces === undefined || allowedWorkspaces.has(workspaceId)
      ? read
      : Effect.fail(refused.notAllowed);

  return {
    settings: read,
    workspaceSettings,
    configured: (workspaceId) =>
      Effect.map(Effect.result(workspaceSettings(workspaceId)), Result.isSuccess),
  };
}

export function allowedWorkspacesOf(listed: string | undefined): ReadonlySet<string> | undefined {
  const ids = (listed ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter((id) => id.length > 0);

  return ids.length === 0 ? undefined : new Set(ids);
}
