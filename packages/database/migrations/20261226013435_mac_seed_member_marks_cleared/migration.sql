-- A Mac's seed build no longer asks whether its member reads a repository, so the marks that check left go: each one kept a build from trying the repository for 24 hours. Safe to run twice.
DELETE FROM "host_workspace_seed_failure" WHERE "failure" IN (
	'the member cannot read it on GitHub',
	'GitHub could not say whether the member reads it'
);
