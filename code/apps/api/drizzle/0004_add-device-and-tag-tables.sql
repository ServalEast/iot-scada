CREATE TABLE "device" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"gateway_id" text NOT NULL,
	"name" text NOT NULL,
	"key" text NOT NULL,
	"description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tag" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"gateway_id" text NOT NULL,
	"device_id" text NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"data_type" text NOT NULL,
	"access_mode" text DEFAULT 'ro' NOT NULL,
	"unit" text,
	"min" double precision,
	"max" double precision,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tag_data_type_check" CHECK ("tag"."data_type" in ('number', 'boolean', 'string')),
	CONSTRAINT "tag_access_mode_check" CHECK ("tag"."access_mode" in ('ro', 'rw')),
	CONSTRAINT "tag_numeric_bounds_check" CHECK (("tag"."data_type" = 'number' and ("tag"."min" is null or "tag"."max" is null or "tag"."min" <= "tag"."max")) or ("tag"."data_type" <> 'number' and "tag"."min" is null and "tag"."max" is null))
);
--> statement-breakpoint
ALTER TABLE "device" ADD CONSTRAINT "device_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device" ADD CONSTRAINT "device_gateway_id_gateway_id_fk" FOREIGN KEY ("gateway_id") REFERENCES "public"."gateway"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tag" ADD CONSTRAINT "tag_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tag" ADD CONSTRAINT "tag_gateway_id_gateway_id_fk" FOREIGN KEY ("gateway_id") REFERENCES "public"."gateway"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tag" ADD CONSTRAINT "tag_device_id_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."device"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "device_workspace_id_idx" ON "device" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "device_gateway_id_idx" ON "device" USING btree ("gateway_id");--> statement-breakpoint
CREATE UNIQUE INDEX "device_gateway_key_unique" ON "device" USING btree ("gateway_id","key");--> statement-breakpoint
CREATE INDEX "tag_workspace_id_idx" ON "tag" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "tag_gateway_id_idx" ON "tag" USING btree ("gateway_id");--> statement-breakpoint
CREATE INDEX "tag_device_id_idx" ON "tag" USING btree ("device_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tag_gateway_key_unique" ON "tag" USING btree ("gateway_id","key");