-- AlterTable
ALTER TABLE `Activity` ADD COLUMN `definition` VARCHAR(191) NOT NULL DEFAULT 'telco',
    ADD COLUMN `publicEnabled` BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE `UserActivity` ADD COLUMN `canCorrect` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `canManageTeams` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `canPublish` BOOLEAN NOT NULL DEFAULT false;

