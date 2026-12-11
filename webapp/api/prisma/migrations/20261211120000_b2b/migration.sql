-- B2B activity: additive only (a nullable column and two new tables); existing rows and activities are unchanged.

-- AlterTable
ALTER TABLE `Sale` ADD COLUMN `accountId` VARCHAR(32) NULL;

-- CreateTable
CREATE TABLE `QueueLeadStat` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `activityId` INTEGER NOT NULL,
    `agentId` INTEGER NULL,
    `agentKey` VARCHAR(191) NOT NULL,
    `queue` VARCHAR(191) NOT NULL,
    `date` DATE NOT NULL,
    `leads` INTEGER NOT NULL,
    `runId` INTEGER NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `QueueLeadStat_activityId_date_idx`(`activityId`, `date`),
    UNIQUE INDEX `QueueLeadStat_activityId_date_agentKey_queue_key`(`activityId`, `date`, `agentKey`, `queue`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `b2b_call` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `activity_id` INTEGER NOT NULL,
    `source_id` VARCHAR(64) NOT NULL,
    `date` DATE NULL,
    `expert` VARCHAR(191) NULL,
    `link` TEXT NULL,
    `opportunity_id` VARCHAR(32) NULL,
    `account_id` VARCHAR(32) NULL,
    `phone` VARCHAR(16) NULL,
    `transfer_in` BOOLEAN NULL,
    `run_id` INTEGER NULL,
    `imported_at` DATETIME(3) NOT NULL,

    INDEX `b2b_call_activity_id_opportunity_id_idx`(`activity_id`, `opportunity_id`),
    INDEX `b2b_call_activity_id_account_id_idx`(`activity_id`, `account_id`),
    INDEX `b2b_call_activity_id_phone_idx`(`activity_id`, `phone`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `QueueLeadStat` ADD CONSTRAINT `QueueLeadStat_activityId_fkey` FOREIGN KEY (`activityId`) REFERENCES `Activity`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `QueueLeadStat` ADD CONSTRAINT `QueueLeadStat_agentId_fkey` FOREIGN KEY (`agentId`) REFERENCES `Agent`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `QueueLeadStat` ADD CONSTRAINT `QueueLeadStat_runId_fkey` FOREIGN KEY (`runId`) REFERENCES `IngestionRun`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `b2b_call` ADD CONSTRAINT `b2b_call_activity_id_fkey` FOREIGN KEY (`activity_id`) REFERENCES `Activity`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `b2b_call` ADD CONSTRAINT `b2b_call_run_id_fkey` FOREIGN KEY (`run_id`) REFERENCES `IngestionRun`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
