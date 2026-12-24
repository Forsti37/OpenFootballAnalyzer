ALTER TABLE `video_sources` ADD `offset_ms` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `video_sources` ADD `is_primary` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `video_sources` ADD `synced` integer DEFAULT false NOT NULL;