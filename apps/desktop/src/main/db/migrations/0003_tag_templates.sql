CREATE TABLE `tag_templates` (
	`id` text PRIMARY KEY NOT NULL,
	`document` text NOT NULL,
	`builtin` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
