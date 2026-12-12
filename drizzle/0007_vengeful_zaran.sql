UPDATE "invitations" SET "token" = encode(sha256(convert_to("token", 'UTF8')), 'hex') WHERE "token" !~ '^[0-9a-f]{64}$';
--> statement-breakpoint
DELETE FROM "invitations" i USING "invitations" j
WHERE i."accepted_at" IS NULL AND j."accepted_at" IS NULL
  AND i."email" = j."email" AND i."id" <> j."id"
  AND (j."created_at" > i."created_at" OR (j."created_at" = i."created_at" AND j."id" > i."id"));
--> statement-breakpoint
CREATE UNIQUE INDEX "invitations_pending_email_unq" ON "invitations" USING btree ("email") WHERE "accepted_at" IS NULL;
