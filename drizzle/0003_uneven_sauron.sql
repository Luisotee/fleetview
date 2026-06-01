CREATE TABLE "prompt_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"bot_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"content" text NOT NULL,
	"is_overridden" boolean NOT NULL,
	"action" text NOT NULL,
	"note" text,
	"author" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "prompt_versions_bot_created_idx" ON "prompt_versions" USING btree ("bot_id","created_at");