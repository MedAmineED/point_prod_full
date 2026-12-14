-- A responsable may be given the sales list of an activity (Gestion → Accès, « Voir la liste des ventes »).
-- Addition only: one column on UserActivity, false for every existing right.

-- AlterTable
ALTER TABLE `UserActivity` ADD COLUMN `canViewSales` BOOLEAN NOT NULL DEFAULT false;
