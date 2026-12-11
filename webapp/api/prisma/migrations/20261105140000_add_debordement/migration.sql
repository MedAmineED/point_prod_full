-- AlterTable
ALTER TABLE `Agent` ADD COLUMN `agent_eloquant` VARCHAR(191) NULL;

-- CreateTable
CREATE TABLE `debordement_data` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `activity_id` INTEGER NOT NULL,
    `date` DATE NOT NULL,
    `first_day_of_week` DATE NULL,
    `first_queue` VARCHAR(191) NOT NULL,
    `agent_team` VARCHAR(191) NOT NULL,
    `assignment_site` VARCHAR(191) NOT NULL,
    `source_agent_eloquant` VARCHAR(191) NOT NULL,
    `agent_eloquant` VARCHAR(191) NULL,
    `pp` INTEGER NULL,
    `answered` INTEGER NOT NULL,
    `client_raw` INTEGER NULL,
    `completed` INTEGER NULL,
    `run_id` INTEGER NULL,
    `imported_at` DATETIME(3) NOT NULL,

    INDEX `debordement_data_activity_id_date_idx`(`activity_id`, `date`),
    INDEX `debordement_data_agent_eloquant_idx`(`agent_eloquant`),
    UNIQUE INDEX `debordement_source_day_key`(`activity_id`, `date`, `first_queue`, `agent_team`, `assignment_site`, `source_agent_eloquant`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX `Agent_agent_eloquant_key` ON `Agent`(`agent_eloquant`);

-- AddForeignKey
ALTER TABLE `debordement_data` ADD CONSTRAINT `debordement_data_activity_id_fkey` FOREIGN KEY (`activity_id`) REFERENCES `Activity`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `debordement_data` ADD CONSTRAINT `debordement_data_agent_eloquant_fkey` FOREIGN KEY (`agent_eloquant`) REFERENCES `Agent`(`agent_eloquant`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `debordement_data` ADD CONSTRAINT `debordement_data_run_id_fkey` FOREIGN KEY (`run_id`) REFERENCES `IngestionRun`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

