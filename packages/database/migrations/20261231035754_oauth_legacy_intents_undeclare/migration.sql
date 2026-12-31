-- "account_chatgpt_device_login", "account_gemini_plan_login", "github_connect_intent", "github_install_intent" and
-- "integration_install_intent" are declared no longer, and this release reads and writes them nowhere, but the release
-- before it still moves their rows into "oauth_intent" while this one migrates. The next release's migration drops all
-- five (apps/web/server/README.md, "Dropping a column").
SELECT 1;
