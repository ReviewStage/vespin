import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import { getTestDB } from "../../testing/index.js";

const ID = "gen_random_uuid()";

const turn = (columns: string, values: string) =>
  `insert into turns (user_id, conversation_id, origin, ${columns}) values ('u', ${ID}, 'typed', ${values})`;

const line = (columns: string, values: string) =>
  `insert into device_agent_line (agent_id, user_id, device_id, kind, payload, ${columns}) values (${ID}, 'u', ${ID}, 'launch', '{}', ${values})`;

const REFUSED = [
  ["turns_ended_settled", turn("status", "'settled'")],
  ["turns_ended_settled", turn("status, settled_at", "'queued', now()")],
  ["turns_running_started", turn("status", "'running'")],
  ["turns_cancel_key_requested", turn("status, cancel_request_key", "'queued', 'k'")],
  ["turns_canceler_requested", turn("status, cancel_requested_by", `'queued', ${ID}`)],
  [
    "device_default_standing",
    `insert into device (id, user_id, name, platform, arch, last_seen_at, is_default, removed_at) values (${ID}, 'u', 'Air', 'darwin', 'arm64', now(), true, now())`,
  ],
  [
    "agent_sandbox_released_booted",
    `insert into agent_sandbox (sandbox_name, agent_id, used_at, state, booting_since) values ('s', ${ID}, now(), 'released', now())`,
  ],
  ["device_agent_line_settled_claimed", line("settled_at", "now()")],
  ["device_agent_line_token_claimed", line("claim_token", ID)],
  ["device_agent_line_exit_settled", line("claimed_at, exit_code", "now(), 0")],
  [
    "device_agent_request_settled_claimed",
    `insert into device_agent_request (id, agent_id, user_id, device_id, kind, args, settled_at) values (${ID}, ${ID}, 'u', ${ID}, 'k', '{}', now())`,
  ],
  [
    "sandbox_request_answered_claimed",
    `insert into sandbox_request (id, user_id, device_id, sandbox_name, kind, sealed_args, answered_at) values (${ID}, 'u', ${ID}, 's', 'k', 'x', now())`,
  ],
  [
    "later_item_notified_reminds",
    `insert into later_item (user_id, subject_kind, message_id, saved_at, notified_at) values ('u', 'message', ${ID}, now(), now())`,
  ],
] as const;

it.layer(getTestDB())("a row in a state no writer reaches", (it) => {
  it.effect.each(REFUSED)("is refused by %s: %s", ([constraint, statement]) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const refusal = yield* Effect.flip(sql.unsafe(statement));

      expect(refusal).toMatchObject({ cause: { cause: { constraint } } });
    }),
  );
});
