-- Sign-in moves from access codes to matricule + password: the seeded placeholder
-- users (access-code accounts) are removed and recreated from config/initial-users.json.
UPDATE `PointProd` SET `publishedById` = NULL;
DELETE FROM `UserTeam`;
DELETE FROM `User`;

-- DropIndex
DROP INDEX `User_codeHash_key` ON `User`;

-- AlterTable
ALTER TABLE `Agent` ADD COLUMN `matricule` VARCHAR(32) NULL;

-- AlterTable
ALTER TABLE `Sale` ADD COLUMN `agentMatricule` VARCHAR(32) NULL;

-- AlterTable
ALTER TABLE `User` DROP COLUMN `codeHash`,
    ADD COLUMN `matricule` VARCHAR(32) NOT NULL,
    ADD COLUMN `mustChangePassword` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `passwordHash` VARCHAR(191) NOT NULL,
    MODIFY `role` ENUM('OWNER', 'SUPERADMIN', 'ADMIN', 'RESPONSABLE') NOT NULL;

-- CreateTable
CREATE TABLE `Employee` (
    `matricule` VARCHAR(32) NOT NULL,
    `fullName` VARCHAR(191) NOT NULL,
    `workName` VARCHAR(191) NULL,
    `email` VARCHAR(191) NULL,
    `jobTitle` VARCHAR(191) NULL,
    `activity` VARCHAR(191) NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`matricule`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX `Agent_matricule_key` ON `Agent`(`matricule`);

-- CreateIndex
CREATE INDEX `Sale_agentMatricule_idx` ON `Sale`(`agentMatricule`);

-- CreateIndex
CREATE UNIQUE INDEX `User_matricule_key` ON `User`(`matricule`);

