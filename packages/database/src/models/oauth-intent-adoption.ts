import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { OAUTH_INTENT_FLOW } from "../oauth-intent-vocabulary.js";
import type { TaskStoreEffect } from "./task-store.js";

interface LoginOwner {
  readonly userId: string;
  readonly loginId: string;
}

export type StateIntentFlow =
  | typeof OAUTH_INTENT_FLOW.GITHUB_CONNECT
  | typeof OAUTH_INTENT_FLOW.GITHUB_INSTALL
  | typeof OAUTH_INTENT_FLOW.INTEGRATION_INSTALL;

const ADOPT_STATE = {
  [OAUTH_INTENT_FLOW.GITHUB_CONNECT]: (sql, state) => sql`
    with moved as (delete from github_connect_intent where id = ${state} returning *)
    insert into oauth_intent (flow, state_hash, user_id, expires_at, created_at)
    select ${OAUTH_INTENT_FLOW.GITHUB_CONNECT}, encode(sha256(convert_to(id, 'UTF8')), 'hex'),
      user_id, expires_at, created_at
    from moved
  `,
  [OAUTH_INTENT_FLOW.GITHUB_INSTALL]: (sql, _state, stateHash) => sql`
    with moved as (delete from github_install_intent where state_hash = ${stateHash} returning *)
    insert into oauth_intent
      (flow, state_hash, user_id, organization_id, installation_id, expires_at, created_at)
    select ${OAUTH_INTENT_FLOW.GITHUB_INSTALL}, state_hash, user_id, organization_id,
      installation_id, expires_at, created_at
    from moved
  `,
  [OAUTH_INTENT_FLOW.INTEGRATION_INSTALL]: (sql, _state, stateHash) => sql`
    with moved as (
      delete from integration_install_intent where state_hash = ${stateHash} returning *
    )
    insert into oauth_intent
      (flow, state_hash, provider, user_id, organization_id, expires_at, created_at)
    select ${OAUTH_INTENT_FLOW.INTEGRATION_INSTALL}, state_hash, provider, user_id, organization_id,
      expires_at, created_at
    from moved
  `,
} as const satisfies Record<
  StateIntentFlow,
  (sql: SqlClient.SqlClient, state: string, stateHash: string) => Effect.Effect<unknown, unknown>
>;

export function adoptStateIntent(
  flow: StateIntentFlow,
  state: string,
  stateHash: string,
): TaskStoreEffect<void> {
  return Effect.flatMap(SqlClient.SqlClient, (sql) =>
    Effect.asVoid(ADOPT_STATE[flow](sql, state, stateHash)),
  );
}

export function adoptChatGptDeviceLogin(owner: LoginOwner): TaskStoreEffect<void> {
  return Effect.flatMap(SqlClient.SqlClient, (sql) =>
    Effect.asVoid(sql`
      with moved as (
        delete from account_chatgpt_device_login
        where user_id = ${owner.userId} and login_id = ${owner.loginId}
        returning *
      )
      insert into oauth_intent
        (id, flow, user_id, organization_id, adds, sealed_codes, outcome, expires_at, created_at)
      select login_id::uuid, ${OAUTH_INTENT_FLOW.CHATGPT_DEVICE}, user_id, organization_id, adds,
        sealed_codes, outcome, expires_at, created_at
      from moved
    `),
  );
}

export function adoptGeminiPlanLogins(
  userId: string,
  only: { readonly loginId: string } | { readonly workspaceId: string },
): TaskStoreEffect<void> {
  return Effect.flatMap(SqlClient.SqlClient, (sql) => {
    const chosen =
      "loginId" in only
        ? sql`login_id = ${only.loginId}`
        : sql`organization_id = ${only.workspaceId}`;

    return Effect.asVoid(sql`
      with moved as (
        delete from account_gemini_plan_login where user_id = ${userId} and ${chosen} returning *
      )
      insert into oauth_intent
        (id, flow, user_id, organization_id, sandbox_name, command_id, code_sent_at, adds,
          replaces_key_id, outcome, expires_at, created_at)
      select login_id::uuid, ${OAUTH_INTENT_FLOW.GEMINI_PLAN}, moved.user_id,
        moved.organization_id, sandbox_name, command_id, code_sent_at,
        adds or replaces is not null, key.id, outcome, expires_at, moved.created_at
      from moved
      left join account_provider_key key on key.id = moved.replaces
    `);
  });
}
