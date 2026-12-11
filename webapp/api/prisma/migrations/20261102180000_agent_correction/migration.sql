-- CreateTable
CREATE TABLE `AgentCorrection` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `activityId` INTEGER NOT NULL,
    `agentId` INTEGER NOT NULL,
    `date` DATE NOT NULL,
    `values` JSON NOT NULL,
    `updatedById` INTEGER NOT NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `AgentCorrection_activityId_date_idx`(`activityId`, `date`),
    UNIQUE INDEX `AgentCorrection_agentId_date_key`(`agentId`, `date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `AgentCorrection` ADD CONSTRAINT `AgentCorrection_activityId_fkey` FOREIGN KEY (`activityId`) REFERENCES `Activity`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AgentCorrection` ADD CONSTRAINT `AgentCorrection_agentId_fkey` FOREIGN KEY (`agentId`) REFERENCES `Agent`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AgentCorrection` ADD CONSTRAINT `AgentCorrection_updatedById_fkey` FOREIGN KEY (`updatedById`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

