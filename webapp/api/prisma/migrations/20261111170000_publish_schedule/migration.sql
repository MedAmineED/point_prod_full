-- How each activity's point prod is published. Additions only: 2 columns on Activity, every
-- existing activity stays MANUAL (published by hand, as before).

-- AlterTable
ALTER TABLE `Activity` ADD COLUMN `publishMode` ENUM('MANUAL', 'SCHEDULED', 'AUTO') NOT NULL DEFAULT 'MANUAL',
    ADD COLUMN `publishTimes` JSON NULL;
