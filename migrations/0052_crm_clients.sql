CREATE TABLE `crm_client_dates` (
	`id` text PRIMARY KEY NOT NULL,
	`contact_id` text NOT NULL,
	`label` text NOT NULL,
	`date` text NOT NULL,
	`yearly` integer DEFAULT false NOT NULL,
	`remind_days` integer DEFAULT 7 NOT NULL,
	FOREIGN KEY (`contact_id`) REFERENCES `crm_clients`(`contact_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `crm_client_dates_contact_idx` ON `crm_client_dates` (`contact_id`);--> statement-breakpoint
CREATE TABLE `crm_client_documents` (
	`id` text PRIMARY KEY NOT NULL,
	`contact_id` text NOT NULL,
	`name` text NOT NULL,
	`drive_item_id` text,
	`requested_at` integer NOT NULL,
	`received_at` integer,
	`position` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`contact_id`) REFERENCES `crm_clients`(`contact_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `crm_client_documents_contact_idx` ON `crm_client_documents` (`contact_id`,`position`);--> statement-breakpoint
CREATE TABLE `crm_clients` (
	`contact_id` text PRIMARY KEY NOT NULL,
	`org_id` text NOT NULL,
	`owner_id` text,
	`status` text DEFAULT 'open' NOT NULL,
	`follow_up_days` integer,
	`last_contact_at` integer,
	`drive_folder_id` text,
	`note` text DEFAULT '' NOT NULL,
	`created_by` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`contact_id`) REFERENCES `contacts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`org_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`owner_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `crm_clients_org_idx` ON `crm_clients` (`org_id`,`owner_id`);--> statement-breakpoint
CREATE TABLE `crm_reminder_log` (
	`key` text PRIMARY KEY NOT NULL,
	`org_id` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`org_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `crm_reminder_log_org_idx` ON `crm_reminder_log` (`org_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `crm_settings` (
	`org_id` text PRIMARY KEY NOT NULL,
	`follow_up_days` integer DEFAULT 30 NOT NULL,
	`missing_docs_days` integer DEFAULT 7 NOT NULL,
	`channels` text DEFAULT '{"bell":true,"email":true,"dm":false,"channelId":null}' NOT NULL,
	`templates` text DEFAULT '[]' NOT NULL,
	FOREIGN KEY (`org_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `crm_tasks` ADD `contact_id` text REFERENCES contacts(id);