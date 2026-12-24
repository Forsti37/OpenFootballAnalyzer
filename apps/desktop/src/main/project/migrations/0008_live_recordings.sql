CREATE TABLE `live_recordings` (
	`id` text PRIMARY KEY NOT NULL,
	`source_id` text NOT NULL,
	`kind` text NOT NULL,
	`display_url` text NOT NULL,
	`state` text NOT NULL,
	`started_at` integer NOT NULL,
	`ended_at` integer,
	`dir` text NOT NULL,
	`error` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `live_recordings_source_id_unique` ON `live_recordings` (`source_id`);