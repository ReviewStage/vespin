-- A voice call's row stands exactly while the call does, and goes when a lease hears the session close
-- (`endVoiceCall`). Until #11783, a call into a Manager on no task could never go: the close's delete read the
-- Manager as the caller's blank agent, its null task failed the read, and the delete was rolled back, so the
-- row stood on after its call ended, drawn by every client as a call still standing and holding off Rewind on
-- that Manager. This deletes the rows that bug left. A held call's lease is claimed anew by each holder until
-- the function's limit (`claimLease`), and the next holder claims before that runs out, so a standing call's
-- `lease_until` stays ahead of now; a row whose lease ran out before the fix deployed, and more than an hour
-- ago, has nothing holding it and never will. Its seconds were never heard, so none are metered. A second run
-- deletes nothing.
DELETE FROM "voice_call"
WHERE "lease_until" < TIMESTAMPTZ '2026-11-30 19:30:00+00'
	AND "lease_until" < now() - INTERVAL '1 hour';
