DROP INDEX "prompt_versions_bot_created_idx";--> statement-breakpoint
ALTER TABLE "prompt_versions" ADD CONSTRAINT "prompt_versions_bot_version_unq" UNIQUE("bot_id","version");