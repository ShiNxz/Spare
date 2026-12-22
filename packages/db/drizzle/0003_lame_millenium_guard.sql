ALTER TABLE "alerts" DROP CONSTRAINT "alerts_kind_check";--> statement-breakpoint
ALTER TABLE "alerts" ADD COLUMN "handled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "apart" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_kind_check" CHECK ("alerts"."kind" in ('duplicate', 'unknown_merchant', 'unusual_amount', 'price_up', 'revived', 'new_recurring', 'missing_recurring', 'overdraft', 'budget_pace', 'bank_fees', 'refund_missing', 'income_missing', 'yearly_soon', 'connection', 'weekly', 'month_summary', 'ai', 'comment', 'household'));--> statement-breakpoint
-- Until now reading an alert was the only way to answer it.
UPDATE "alerts" SET "handled_at" = "read_at" WHERE "read_at" IS NOT NULL;--> statement-breakpoint
UPDATE "alerts" SET "kind" = 'household' WHERE "kind" = 'comment' AND "key" LIKE 'joined:%';--> statement-breakpoint
-- One pair of equal charges on one day was told twice, once from each side: the extra one is closed.
UPDATE "alerts" a SET "read_at" = coalesce(a."read_at", now()), "handled_at" = coalesce(a."handled_at", now())
FROM "transactions" t
WHERE a."kind" = 'duplicate' AND a."key" = 'dup:' || t."id"
	AND EXISTS (SELECT 1 FROM "transactions" o JOIN "alerts" b ON b."key" = 'dup:' || o."id" AND b."user_id" = a."user_id"
		WHERE o."user_id" = t."user_id" AND o."account_id" = t."account_id" AND o."amount" = t."amount" AND o."merchant_key" = t."merchant_key" AND o."booked_on" = t."booked_on" AND o."id" COLLATE "C" > t."id" COLLATE "C")
	AND NOT EXISTS (SELECT 1 FROM "transactions" o
		WHERE o."user_id" = t."user_id" AND o."account_id" = t."account_id" AND o."amount" = t."amount" AND o."merchant_key" = t."merchant_key" AND o."booked_on" = t."booked_on" AND o."id" COLLATE "C" < t."id" COLLATE "C");--> statement-breakpoint
-- A foreign amount was kept as if it were shekels: unknown until the card reports it.
UPDATE "transactions" SET "amount" = 0, "parts" = NULL WHERE "source" = 'apple_pay' AND "original_amount" IS NOT NULL AND "amount" = "original_amount";
