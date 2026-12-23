ALTER TABLE "task" ADD COLUMN "at" timestamptz DEFAULT now() NOT NULL, ADD COLUMN "slug" varchar(20) DEFAULT 'random()'::varchar(20), ADD COLUMN "tags" text[] DEFAULT '{}'::text[] NOT NULL;
