CREATE TABLE "sandbox_namespace_record" (
	"provider" text,
	"namespace" text,
	"kind" text,
	"id" text,
	"recorded_at" timestamp with time zone NOT NULL,
	CONSTRAINT "sandbox_namespace_record_pkey" PRIMARY KEY("provider","namespace","kind","id")
);
