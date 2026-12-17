CREATE TABLE "assets" (
	"id" varchar(26) PRIMARY KEY NOT NULL,
	"owner_id" varchar(26) NOT NULL,
	"key" varchar(64),
	"content_type" text NOT NULL,
	"byte_size" integer NOT NULL,
	"width" integer,
	"height" integer,
	"animated" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"refusal_reason" text,
	"confirming_until" timestamp with time zone,
	"draft_id" varchar(26),
	"post_id" varchar(26),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "ck_assets_status" CHECK ("assets"."status" IN ('pending', 'ready', 'refused')),
	CONSTRAINT "ck_assets_content_type" CHECK ("assets"."content_type" IN ('image/jpeg', 'image/png', 'image/webp', 'image/gif')),
	CONSTRAINT "ck_assets_byte_size" CHECK ("assets"."byte_size" > 0),
	CONSTRAINT "ck_assets_key" CHECK (char_length("assets"."key") >= 1),
	CONSTRAINT "ck_assets_ready_has_key" CHECK ("assets"."status" <> 'ready' OR "assets"."key" IS NOT NULL),
	CONSTRAINT "ck_assets_dimensions" CHECK (("assets"."width" IS NULL OR "assets"."width" > 0) AND ("assets"."height" IS NULL OR "assets"."height" > 0) AND ("assets"."status" <> 'ready' OR ("assets"."width" IS NOT NULL AND "assets"."height" IS NOT NULL))),
	CONSTRAINT "ck_assets_refusal_reason" CHECK (("assets"."status" = 'refused') = ("assets"."refusal_reason" IS NOT NULL)),
	CONSTRAINT "ck_assets_refusal_reason_length" CHECK (char_length("assets"."refusal_reason") BETWEEN 1 AND 64)
);
--> statement-breakpoint
CREATE TABLE "drafts" (
	"id" varchar(26) PRIMARY KEY NOT NULL,
	"author_id" varchar(26) NOT NULL,
	"type" text DEFAULT 'article' NOT NULL,
	"title" text DEFAULT '' NOT NULL,
	"subtitle" text DEFAULT '' NOT NULL,
	"body" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"body_format" integer DEFAULT 1 NOT NULL,
	"space_id" varchar(26),
	"cover_asset_id" varchar(26),
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"media" varchar(26)[] DEFAULT '{}'::varchar(26)[] NOT NULL,
	"visibility" text DEFAULT 'everyone' NOT NULL,
	"rewards_enabled" boolean DEFAULT true NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"last_save_id" text,
	"post_id" varchar(26),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "ck_drafts_type" CHECK ("drafts"."type" IN ('post', 'article')),
	CONSTRAINT "ck_drafts_visibility" CHECK ("drafts"."visibility" IN ('everyone', 'space')),
	CONSTRAINT "ck_drafts_title_length" CHECK (char_length("drafts"."title") <= 192),
	CONSTRAINT "ck_drafts_subtitle_length" CHECK (char_length("drafts"."subtitle") <= 128),
	CONSTRAINT "ck_drafts_body_format" CHECK ("drafts"."body_format" >= 1),
	CONSTRAINT "ck_drafts_tags" CHECK (cardinality("drafts"."tags") <= 5 AND array_position("drafts"."tags", NULL) IS NULL),
	CONSTRAINT "ck_drafts_media" CHECK (cardinality("drafts"."media") <= 10 AND array_position("drafts"."media", NULL) IS NULL),
	CONSTRAINT "ck_drafts_revision" CHECK ("drafts"."revision" >= 1),
	CONSTRAINT "ck_drafts_last_save_id_length" CHECK (char_length("drafts"."last_save_id") <= 64)
);
--> statement-breakpoint
CREATE TABLE "posts" (
	"id" varchar(26) PRIMARY KEY NOT NULL,
	"author_id" varchar(26) NOT NULL,
	"draft_id" varchar(26) NOT NULL,
	"type" text NOT NULL,
	"title" text DEFAULT '' NOT NULL,
	"subtitle" text DEFAULT '' NOT NULL,
	"body" jsonb NOT NULL,
	"body_format" integer NOT NULL,
	"body_text" text NOT NULL,
	"excerpt" text DEFAULT '' NOT NULL,
	"word_count" integer DEFAULT 0 NOT NULL,
	"slug" text,
	"space_id" varchar(26),
	"cover_asset_id" varchar(26),
	"media" varchar(26)[] DEFAULT '{}'::varchar(26)[] NOT NULL,
	"visibility" text DEFAULT 'everyone' NOT NULL,
	"rewards_enabled" boolean DEFAULT true NOT NULL,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "ck_posts_type" CHECK ("posts"."type" IN ('post', 'article')),
	CONSTRAINT "ck_posts_visibility" CHECK ("posts"."visibility" IN ('everyone', 'space')),
	CONSTRAINT "ck_posts_article_has_title" CHECK ("posts"."type" <> 'article' OR ("posts"."title" COLLATE "C") ~ '[^[:space:]]'),
	CONSTRAINT "ck_posts_article_has_space" CHECK ("posts"."type" <> 'article' OR "posts"."space_id" IS NOT NULL),
	CONSTRAINT "ck_posts_space_visibility_has_space" CHECK ("posts"."visibility" <> 'space' OR "posts"."space_id" IS NOT NULL),
	CONSTRAINT "ck_posts_post_body_or_media" CHECK ("posts"."type" <> 'post' OR ("posts"."body_text" COLLATE "C") ~ '[^[:space:]]' OR cardinality("posts"."media") > 0),
	CONSTRAINT "ck_posts_slug_for_article" CHECK (("posts"."type" = 'article') = ("posts"."slug" IS NOT NULL)),
	CONSTRAINT "ck_posts_slug_format" CHECK (("posts"."slug" COLLATE "C") ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length("posts"."slug") <= 120),
	CONSTRAINT "ck_posts_media" CHECK (cardinality("posts"."media") <= 10 AND array_position("posts"."media", NULL) IS NULL),
	CONSTRAINT "ck_posts_title_length" CHECK (char_length("posts"."title") <= 192),
	CONSTRAINT "ck_posts_subtitle_length" CHECK (char_length("posts"."subtitle") <= 128),
	CONSTRAINT "ck_posts_excerpt_length" CHECK (char_length("posts"."excerpt") <= 300),
	CONSTRAINT "ck_posts_word_count" CHECK ("posts"."word_count" >= 0),
	CONSTRAINT "ck_posts_body_format" CHECK ("posts"."body_format" >= 1)
);
--> statement-breakpoint
CREATE TABLE "post_tags" (
	"post_id" varchar(26) NOT NULL,
	"tag_id" varchar(26) NOT NULL,
	"position" smallint NOT NULL,
	CONSTRAINT "pk_post_tags" PRIMARY KEY("post_id","tag_id"),
	CONSTRAINT "ck_post_tags_position" CHECK ("post_tags"."position" >= 0 AND "post_tags"."position" < 5)
);
--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "fk_assets_owner_id_users" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "fk_assets_draft_id_drafts" FOREIGN KEY ("draft_id") REFERENCES "public"."drafts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "fk_assets_post_id_posts" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "drafts" ADD CONSTRAINT "fk_drafts_author_id_users" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "drafts" ADD CONSTRAINT "fk_drafts_space_id_spaces" FOREIGN KEY ("space_id") REFERENCES "public"."spaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "drafts" ADD CONSTRAINT "fk_drafts_cover_asset_id_assets" FOREIGN KEY ("cover_asset_id") REFERENCES "public"."assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "drafts" ADD CONSTRAINT "fk_drafts_post_id_posts" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "posts" ADD CONSTRAINT "fk_posts_author_id_users" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "posts" ADD CONSTRAINT "fk_posts_space_id_spaces" FOREIGN KEY ("space_id") REFERENCES "public"."spaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "posts" ADD CONSTRAINT "fk_posts_cover_asset_id_assets" FOREIGN KEY ("cover_asset_id") REFERENCES "public"."assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_tags" ADD CONSTRAINT "fk_post_tags_post_id_posts" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_tags" ADD CONSTRAINT "fk_post_tags_tag_id_tags" FOREIGN KEY ("tag_id") REFERENCES "public"."tags"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_assets_key" ON "assets" USING btree ("key");--> statement-breakpoint
CREATE INDEX "ix_assets_owner_id_created_at" ON "assets" USING btree ("owner_id","created_at");--> statement-breakpoint
CREATE INDEX "ix_assets_unready_created_at" ON "assets" USING btree ("created_at") WHERE "assets"."status" IN ('pending', 'refused');--> statement-breakpoint
CREATE INDEX "ix_assets_unattached_created_at" ON "assets" USING btree ("created_at") WHERE "assets"."status" = 'ready' AND "assets"."draft_id" IS NULL AND "assets"."post_id" IS NULL;--> statement-breakpoint
CREATE INDEX "ix_assets_draft_id" ON "assets" USING btree ("draft_id") WHERE "assets"."draft_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "ix_assets_post_id" ON "assets" USING btree ("post_id") WHERE "assets"."post_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "ix_drafts_author_id" ON "drafts" USING btree ("author_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_posts_draft_id" ON "posts" USING btree ("draft_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_posts_author_id_slug" ON "posts" USING btree ("author_id","slug") WHERE "posts"."slug" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_post_tags_post_id_position" ON "post_tags" USING btree ("post_id","position");