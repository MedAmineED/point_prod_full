-- CreateTable
CREATE TABLE `DayKpi` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `activityId` INTEGER NOT NULL,
    `date` DATE NOT NULL,
    `key` VARCHAR(64) NOT NULL,
    `value` DOUBLE NULL,
    `capturedAt` DATETIME(3) NOT NULL,
    `runId` INTEGER NULL,

    UNIQUE INDEX `DayKpi_activityId_date_key_key`(`activityId`, `date`, `key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `DayKpi` ADD CONSTRAINT `DayKpi_activityId_fkey` FOREIGN KEY (`activityId`) REFERENCES `Activity`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `DayKpi` ADD CONSTRAINT `DayKpi_runId_fkey` FOREIGN KEY (`runId`) REFERENCES `IngestionRun`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
