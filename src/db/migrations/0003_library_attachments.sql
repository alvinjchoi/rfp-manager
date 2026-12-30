CREATE TABLE `library_attachments` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`category` text DEFAULT 'other' NOT NULL,
	`filename` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`page_count` integer DEFAULT 0 NOT NULL,
	`verified` integer DEFAULT true NOT NULL,
	`include_by_default` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL
);
