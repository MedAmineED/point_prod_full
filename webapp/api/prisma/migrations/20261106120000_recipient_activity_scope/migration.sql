-- Existing recipients retain all-activity delivery through SQL NULL.
ALTER TABLE `NotificationRecipient` ADD COLUMN `activitySlugs` JSON NULL;
