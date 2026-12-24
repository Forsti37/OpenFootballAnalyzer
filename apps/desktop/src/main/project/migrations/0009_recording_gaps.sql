CREATE TABLE `recording_gaps` (
	`id` text PRIMARY KEY NOT NULL,
	`recording_id` text NOT NULL,
	`at_ms` integer NOT NULL,
	`lost_from` integer NOT NULL,
	`lost_until` integer
);
