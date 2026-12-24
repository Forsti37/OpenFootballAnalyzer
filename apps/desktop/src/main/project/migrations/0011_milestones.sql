CREATE TABLE `milestones` (
	`id` text PRIMARY KEY NOT NULL,
	`type` text NOT NULL,
	`t_ms` integer NOT NULL,
	`team` text,
	`player_ids` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
