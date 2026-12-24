CREATE TABLE `video_sources` (
	`id` text PRIMARY KEY NOT NULL,
	`label` text NOT NULL,
	`path` text NOT NULL,
	`copied` integer NOT NULL,
	`duration_ms` integer NOT NULL,
	`fps_num` integer NOT NULL,
	`fps_den` integer NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`video_codec` text NOT NULL,
	`audio_codec` text,
	`created_at` integer NOT NULL
);
