ALTER TABLE `crm_activity` ADD `contact_id` text REFERENCES contacts(id);--> statement-breakpoint
CREATE INDEX `crm_activity_contact_idx` ON `crm_activity` (`contact_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `crm_settings` ADD `drive_root_id` text;