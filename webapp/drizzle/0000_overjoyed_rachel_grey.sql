CREATE TABLE `atlas_drafts` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_key` text NOT NULL,
	`title` text NOT NULL,
	`object_key` text NOT NULL,
	`word_count` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `atlas_drafts_owner_updated_idx` ON `atlas_drafts` (`owner_key`,`updated_at`);--> statement-breakpoint
CREATE TABLE `atlas_exports` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_key` text NOT NULL,
	`object_key` text NOT NULL,
	`format` text NOT NULL,
	`scope` text NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `atlas_exports_owner_created_idx` ON `atlas_exports` (`owner_key`,`created_at`);