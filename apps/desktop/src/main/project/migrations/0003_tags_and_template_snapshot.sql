CREATE TABLE `tags` (
	`id` text PRIMARY KEY NOT NULL,
	`match_id` text NOT NULL,
	`category_id` text NOT NULL,
	`start_ms` integer NOT NULL,
	`end_ms` integer NOT NULL,
	`player_ids` text NOT NULL,
	`label_ids` text NOT NULL,
	`rating` text,
	`pitch_pos` text,
	`note` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`author_id` text NOT NULL
);--> statement-breakpoint
CREATE TABLE `active_template_snapshot` (
	`id` text PRIMARY KEY NOT NULL,
	`template_id` text NOT NULL,
	`document` text NOT NULL,
	`updated_at` integer NOT NULL
);
