ALTER TABLE "recurrings" ADD COLUMN "refused" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "refused" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
-- "Another payment" was one flag. It was said about what the bank had shown by then.
UPDATE "transactions" t SET "refused" = coalesce((
	SELECT jsonb_agg(jsonb_build_object('id', b."id", 'on', b."booked_on"::text, 'amount', b."amount", 'name', b."merchant_key"))
	FROM "transactions" b
	WHERE b."user_id" = t."user_id" AND b."source" = 'bank' AND abs(b."booked_on" - t."booked_on") <= 5
		AND (b."amount" = t."amount" OR b."original_amount" = t."original_amount")
), '[]'::jsonb) WHERE t."apart";--> statement-breakpoint
UPDATE "recurrings" t SET "refused" = coalesce((
	SELECT jsonb_agg(b."key") FROM "recurrings" b
	WHERE b."user_id" = t."user_id" AND b."cadence" = t."cadence" AND b."key" NOT LIKE 'manual:%'
), '[]'::jsonb) WHERE t."apart";
