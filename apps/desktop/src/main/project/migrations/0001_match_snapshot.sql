CREATE TABLE `match_snapshot` (
	`match_id` text PRIMARY KEY NOT NULL,
	`date` text NOT NULL,
	`competition` text NOT NULL,
	`venue` text NOT NULL,
	`notes` text NOT NULL,
	`home_team` text NOT NULL,
	`away_team` text NOT NULL,
	`own_players` text NOT NULL
);
