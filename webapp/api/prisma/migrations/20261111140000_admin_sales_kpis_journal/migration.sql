-- Admin sales management, manual KPI values and the change journal. Additions only:
-- 4 nullable columns on Sale, 3 new tables, their foreign keys. No existing row or column changes.

-- AlterTable
ALTER TABLE `Sale` ADD COLUMN `removedAt` DATETIME(3) NULL,
    ADD COLUMN `removedById` INTEGER NULL,
    ADD COLUMN `removedReason` VARCHAR(500) NULL,
    ADD COLUMN `reassignedAt` DATETIME(3) NULL;

-- CreateTable
CREATE TABLE `SaleComment` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `saleId` INTEGER NOT NULL,
    `userId` INTEGER NOT NULL,
    `text` TEXT NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `SaleComment_saleId_idx`(`saleId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `KpiOverride` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `activityId` INTEGER NOT NULL,
    `date` DATE NOT NULL,
    `key` VARCHAR(64) NOT NULL,
    `value` DOUBLE NULL,
    `updatedById` INTEGER NOT NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `KpiOverride_activityId_date_key_key`(`activityId`, `date`, `key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `AuditLog` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `userId` INTEGER NULL,
    `userName` VARCHAR(191) NOT NULL,
    `userRole` VARCHAR(16) NOT NULL,
    `activityId` INTEGER NULL,
    `action` VARCHAR(64) NOT NULL,
    `summary` VARCHAR(1000) NOT NULL,
    `target` VARCHAR(191) NULL,
    `date` DATE NULL,
    `method` VARCHAR(8) NOT NULL,
    `path` VARCHAR(255) NOT NULL,
    `outcome` VARCHAR(16) NOT NULL,
    `status` INTEGER NOT NULL,
    `details` JSON NULL,

    INDEX `AuditLog_at_idx`(`at`),
    INDEX `AuditLog_activityId_at_idx`(`activityId`, `at`),
    INDEX `AuditLog_userId_at_idx`(`userId`, `at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `Sale` ADD CONSTRAINT `Sale_removedById_fkey` FOREIGN KEY (`removedById`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `SaleComment` ADD CONSTRAINT `SaleComment_saleId_fkey` FOREIGN KEY (`saleId`) REFERENCES `Sale`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `SaleComment` ADD CONSTRAINT `SaleComment_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `KpiOverride` ADD CONSTRAINT `KpiOverride_activityId_fkey` FOREIGN KEY (`activityId`) REFERENCES `Activity`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `KpiOverride` ADD CONSTRAINT `KpiOverride_updatedById_fkey` FOREIGN KEY (`updatedById`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
