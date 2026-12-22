ALTER TABLE "recurrings" ADD COLUMN "chosen" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "recurrings" ADD COLUMN "matched_id" text;--> statement-breakpoint
ALTER TABLE "recurrings" ADD COLUMN "apart" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "recurrings" ADD COLUMN "moved" jsonb;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "moved" jsonb;--> statement-breakpoint
-- What was decided before counts as chosen: it is never written over.
UPDATE "recurrings" SET "chosen" = '["name"]'::jsonb
	|| CASE WHEN "key" LIKE 'manual:%' THEN '[]'::jsonb ELSE '["category"]'::jsonb END
	|| CASE WHEN "shared" THEN '["shared"]'::jsonb ELSE '[]'::jsonb END
	|| CASE WHEN "set_aside" THEN '["setAside"]'::jsonb ELSE '[]'::jsonb END
	|| CASE WHEN "ends_on" IS NOT NULL THEN '["endsOn"]'::jsonb ELSE '[]'::jsonb END
WHERE "decided";--> statement-breakpoint
-- The form sent these two also when nobody chose them.
UPDATE "transactions" SET "category_by" = 'auto' WHERE "source" = 'manual' AND "category" = 'other' AND "category_by" = 'user';--> statement-breakpoint
UPDATE "transactions" SET "shared_by" = 'auto' WHERE "source" = 'manual' AND NOT "shared" AND "shared_by" = 'user';
