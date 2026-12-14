-- A responsable may also be given « Gérer les ventes » (Gestion → Accès): correct the activity's sales like an admin.
-- Addition only: one column on UserActivity, false for every existing right.

-- AlterTable
ALTER TABLE `UserActivity` ADD COLUMN `canManageSales` BOOLEAN NOT NULL DEFAULT false;
