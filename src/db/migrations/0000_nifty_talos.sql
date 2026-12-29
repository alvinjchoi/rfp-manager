CREATE TABLE `app_settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value_json` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `deliverables` (
	`id` text PRIMARY KEY NOT NULL,
	`rfp_id` text NOT NULL,
	`title` text NOT NULL,
	`completed` integer DEFAULT false NOT NULL,
	`due_date` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`rfp_id`) REFERENCES `rfps`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `deliverables_rfp_idx` ON `deliverables` (`rfp_id`);--> statement-breakpoint
CREATE TABLE `facts` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`category` text NOT NULL,
	`title` text NOT NULL,
	`content` text NOT NULL,
	`tags_json` text DEFAULT '[]' NOT NULL,
	`source_note` text,
	`valid_until` text,
	`verified` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `facts_code_unique` ON `facts` (`code`);--> statement-breakpoint
CREATE INDEX `facts_category_idx` ON `facts` (`category`);--> statement-breakpoint
CREATE TABLE `proposal_sections` (
	`id` text PRIMARY KEY NOT NULL,
	`rfp_id` text NOT NULL,
	`requirement_id` text,
	`kind` text DEFAULT 'section' NOT NULL,
	`title` text NOT NULL,
	`body_markdown` text DEFAULT '' NOT NULL,
	`cited_fact_ids_json` text DEFAULT '[]' NOT NULL,
	`gap_count` integer DEFAULT 0 NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`rfp_id`) REFERENCES `rfps`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`requirement_id`) REFERENCES `requirements`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `proposal_sections_rfp_idx` ON `proposal_sections` (`rfp_id`);--> statement-breakpoint
CREATE TABLE `requirement_facts` (
	`requirement_id` text NOT NULL,
	`fact_id` text NOT NULL,
	`relevance_note` text,
	PRIMARY KEY(`requirement_id`, `fact_id`),
	FOREIGN KEY (`requirement_id`) REFERENCES `requirements`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`fact_id`) REFERENCES `facts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `requirements` (
	`id` text PRIMARY KEY NOT NULL,
	`rfp_id` text NOT NULL,
	`ref_code` text NOT NULL,
	`kind` text DEFAULT 'requirement' NOT NULL,
	`category` text,
	`text` text NOT NULL,
	`mandatory` integer DEFAULT false NOT NULL,
	`weight` real,
	`match_status` text DEFAULT 'unreviewed' NOT NULL,
	`match_note` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`rfp_id`) REFERENCES `rfps`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `requirements_rfp_idx` ON `requirements` (`rfp_id`);--> statement-breakpoint
CREATE TABLE `rfps` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`issuer` text,
	`stage` text DEFAULT 'intake' NOT NULL,
	`decision` text DEFAULT 'pending' NOT NULL,
	`due_date` text,
	`qa_deadline` text,
	`submission_format` text,
	`summary` text,
	`raw_text` text,
	`source_file_name` text,
	`source_file_path` text,
	`score_summary` text,
	`fit_score` real,
	`next_action` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `rfps_stage_idx` ON `rfps` (`stage`);--> statement-breakpoint
CREATE INDEX `rfps_due_date_idx` ON `rfps` (`due_date`);