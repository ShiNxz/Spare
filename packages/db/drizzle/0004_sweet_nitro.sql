ALTER TABLE "households" ADD COLUMN "former" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "settlements" ADD COLUMN "through_id" text;--> statement-breakpoint
-- Whoever settled here and is gone, or settled before the day they joined, was here before.
UPDATE "households" h SET "former" = coalesce((
	SELECT jsonb_agg(DISTINCT p."id") FROM (
		SELECT "from_id" AS "id", "created_at" FROM "settlements" WHERE "household_id" = h."id"
		UNION ALL SELECT "to_id", "created_at" FROM "settlements" WHERE "household_id" = h."id"
	) p LEFT JOIN "household_members" m ON m."user_id" = p."id" AND m."household_id" = h."id"
	WHERE m."user_id" IS NULL OR p."created_at" < m."created_at"), '[]');
