ALTER TABLE `rfps` ADD `region` text;--> statement-breakpoint
ALTER TABLE `rfps` ADD `priority` text;--> statement-breakpoint
ALTER TABLE `rfps` ADD `source_url` text;--> statement-breakpoint
ALTER TABLE `rfps` ADD `supporting_url` text;--> statement-breakpoint
ALTER TABLE `rfps` ADD `fetch_status` text DEFAULT 'manual';--> statement-breakpoint
ALTER TABLE `rfps` ADD `fetch_note` text;--> statement-breakpoint
ALTER TABLE `rfps` ADD `docs_ready` integer DEFAULT false NOT NULL;