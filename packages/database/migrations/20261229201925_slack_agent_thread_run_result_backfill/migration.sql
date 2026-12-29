-- backfill: a thread an automation's Slack result opened kept the origin run_result, which nothing writes since that message was removed. It becomes agent_post, a thread an agent's own post opened, so a second run writes nothing.
UPDATE "slack_agent_thread" SET "origin" = 'agent_post' WHERE "origin" = 'run_result';
