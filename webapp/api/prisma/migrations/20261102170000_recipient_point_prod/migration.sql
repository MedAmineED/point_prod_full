-- AlterTable
ALTER TABLE `NotificationRecipient` ADD COLUMN `onPointProd` BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE `User` DROP COLUMN `notify`;

