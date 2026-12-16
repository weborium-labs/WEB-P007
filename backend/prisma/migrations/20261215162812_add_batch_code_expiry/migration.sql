/*
  Warnings:

  - A unique constraint covering the columns `[batchCode]` on the table `Batch` will be added. If there are existing duplicate values, this will fail.
  - Made the column `batchCode` on table `Batch` required. This step will fail if there are existing NULL values in that column.

*/
-- AlterTable
ALTER TABLE "Batch" ADD COLUMN     "batchCodeExpiry" TIMESTAMP(3),
ALTER COLUMN "batchCode" SET NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "Batch_batchCode_key" ON "Batch"("batchCode");
