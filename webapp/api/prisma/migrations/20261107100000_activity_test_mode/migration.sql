-- Activities can be flagged as test activities on the dashboard.
ALTER TABLE `Activity` ADD COLUMN `testMode` BOOLEAN NOT NULL DEFAULT false;
-- Energy was presented as a test activity before the flag existed.
UPDATE `Activity` SET `testMode` = true WHERE `slug` = 'conquest-energy';
