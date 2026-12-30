ALTER TABLE `rfps` ADD `rfp_size` text DEFAULT 'medium' NOT NULL;--> statement-breakpoint
ALTER TABLE `rfps` ADD `max_pages` integer;--> statement-breakpoint
CREATE TABLE `draft_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`rfp_id` text NOT NULL,
	`status` text DEFAULT 'running' NOT NULL,
	`tier` text DEFAULT 'medium' NOT NULL,
	`total_steps` integer DEFAULT 0 NOT NULL,
	`completed_steps` integer DEFAULT 0 NOT NULL,
	`current_label` text,
	`used_llm` integer DEFAULT false NOT NULL,
	`warning` text,
	`error` text,
	`started_at` integer NOT NULL,
	`finished_at` integer,
	FOREIGN KEY (`rfp_id`) REFERENCES `rfps`(`id`) ON UPDATE no action ON DELETE cascade
);--> statement-breakpoint
CREATE INDEX `draft_jobs_rfp_idx` ON `draft_jobs` (`rfp_id`);
