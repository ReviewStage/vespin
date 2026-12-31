-- backfill: sign-in stored the provider's id_token in plaintext and nothing reads it. Sign-in no longer stores one, and a cleared row is not matched, so a second run writes nothing.
UPDATE "account" SET "id_token" = NULL WHERE "id_token" IS NOT NULL;
