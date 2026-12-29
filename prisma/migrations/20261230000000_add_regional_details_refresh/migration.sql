-- AlterTable
ALTER TABLE "MilitaryAirbase" ADD COLUMN IF NOT EXISTS "detailsRefreshedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "MilitaryAircraft" ADD COLUMN IF NOT EXISTS "detailsRefreshedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Weapon" ADD COLUMN IF NOT EXISTS "detailsRefreshedAt" TIMESTAMP(3);
