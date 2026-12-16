-- AlterTable: name limited to 200 characters, the same rule as the DTO (@MaxLength(200)).
ALTER TABLE "Product" ALTER COLUMN "name" SET DATA TYPE VARCHAR(200);

-- Added by hand (schema.prisma can't express CHECK constraints).
-- The database itself refuses negative money or stock, even for writes that skip the DTO
-- (scripts, seeds, or a later "stock - quantity" in orders).
ALTER TABLE "Product" ADD CONSTRAINT "Product_priceCents_non_negative" CHECK ("priceCents" >= 0);
ALTER TABLE "Product" ADD CONSTRAINT "Product_stock_non_negative" CHECK ("stock" >= 0);
