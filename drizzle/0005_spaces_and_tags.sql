CREATE TABLE "spaces" (
	"id" varchar(26) PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "ck_spaces_slug_shape" CHECK ("spaces"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length("spaces"."slug") <= 64),
	CONSTRAINT "ck_spaces_name_length" CHECK (char_length(btrim("spaces"."name")) BETWEEN 1 AND 64),
	CONSTRAINT "ck_spaces_description_length" CHECK (char_length("spaces"."description") <= 500)
);
--> statement-breakpoint
CREATE TABLE "tags" (
	"id" varchar(26) PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "ck_tags_slug_shape" CHECK ("tags"."slug" <> '' AND "tags"."slug" = lower("tags"."slug" COLLATE "C") AND ("tags"."slug" COLLATE "C") !~ '\s' AND char_length("tags"."slug") <= 40),
	CONSTRAINT "ck_tags_name_length" CHECK (char_length(btrim("tags"."name")) BETWEEN 1 AND 40)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "uq_spaces_slug" ON "spaces" USING btree ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_tags_slug" ON "tags" USING btree ("slug" text_pattern_ops);