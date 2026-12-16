-- CreateEnum
CREATE TYPE "DiscountType" AS ENUM ('PERCENTAGE', 'FIXED');

-- CreateTable
CREATE TABLE "Coupon" (
    "id" SERIAL NOT NULL,
    "code" VARCHAR(50) NOT NULL,
    "type" "DiscountType" NOT NULL,
    "value" INTEGER NOT NULL,
    "minOrderCents" INTEGER NOT NULL DEFAULT 0,
    "usageLimit" INTEGER,
    "usedCount" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Coupon_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Coupon_code_key" ON "Coupon"("code");

-- Added by hand (schema.prisma can't express CHECK constraints).
-- The database refuses impossible coupons even for writes that skip the DTO and the service.
ALTER TABLE "Coupon" ADD CONSTRAINT "Coupon_value_positive" CHECK ("value" > 0);
ALTER TABLE "Coupon" ADD CONSTRAINT "Coupon_percentage_max_100" CHECK ("type" <> 'PERCENTAGE' OR "value" <= 100);
ALTER TABLE "Coupon" ADD CONSTRAINT "Coupon_minOrderCents_non_negative" CHECK ("minOrderCents" >= 0);
ALTER TABLE "Coupon" ADD CONSTRAINT "Coupon_usageLimit_positive" CHECK ("usageLimit" IS NULL OR "usageLimit" > 0);
-- Last line of defence for the race in step 4: usedCount can never pass the limit.
ALTER TABLE "Coupon" ADD CONSTRAINT "Coupon_usedCount_within_limit" CHECK ("usedCount" >= 0 AND ("usageLimit" IS NULL OR "usedCount" <= "usageLimit"));
