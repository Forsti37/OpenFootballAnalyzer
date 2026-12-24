ALTER TABLE `project_info` ADD `youtube_skip_download_confirm` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `video_sources` ADD `youtube_video_id` text;