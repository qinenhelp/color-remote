CREATE TABLE `rooms` (
	`id` text PRIMARY KEY NOT NULL,
	`color` integer DEFAULT 4 NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL,
	`command` text DEFAULT '' NOT NULL,
	`seen` integer DEFAULT 0 NOT NULL,
	`offer` text DEFAULT '' NOT NULL,
	`answer` text DEFAULT '' NOT NULL,
	`offer_time` integer DEFAULT 0 NOT NULL
);
