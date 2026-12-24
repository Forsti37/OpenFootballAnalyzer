CREATE TABLE `tag_links` (
	`id` text PRIMARY KEY NOT NULL,
	`from_tag_id` text NOT NULL,
	`to_tag_id` text NOT NULL,
	`kind` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tag_links_from_to_kind_uq` ON `tag_links` (`from_tag_id`,`to_tag_id`,`kind`);--> statement-breakpoint
CREATE INDEX `tag_links_to_idx` ON `tag_links` (`to_tag_id`);
