-- CreateTable
CREATE TABLE `UserActivity` (
    `userId` INTEGER NOT NULL,
    `activityId` INTEGER NOT NULL,
    `canEditAgents` BOOLEAN NOT NULL DEFAULT false,

    PRIMARY KEY (`userId`, `activityId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `UserActivity` ADD CONSTRAINT `UserActivity_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `UserActivity` ADD CONSTRAINT `UserActivity_activityId_fkey` FOREIGN KEY (`activityId`) REFERENCES `Activity`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;


-- Responsables keep the activities of the teams they were linked to.
INSERT INTO `UserActivity` (`userId`, `activityId`, `canEditAgents`)
SELECT DISTINCT ut.`userId`, t.`activityId`, false
FROM `UserTeam` ut
JOIN `Team` t ON t.`id` = ut.`teamId`;
