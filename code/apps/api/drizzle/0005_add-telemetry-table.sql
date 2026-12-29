CREATE TABLE "telemetry" (
	"workspace_id" text NOT NULL,
	"gateway_id" text NOT NULL,
	"device_id" text NOT NULL,
	"tag_id" text NOT NULL,
	"ts" timestamp with time zone NOT NULL,
	"value_num" double precision,
	"value_bool" boolean,
	"value_text" text,
	"quality" text DEFAULT 'good' NOT NULL,
	CONSTRAINT "telemetry_tag_id_ts_pk" PRIMARY KEY("tag_id","ts"),
	CONSTRAINT "telemetry_quality_check" CHECK ("telemetry"."quality" in ('good', 'bad', 'uncertain')),
	CONSTRAINT "telemetry_single_value_check" CHECK (num_nonnulls("telemetry"."value_num", "telemetry"."value_bool", "telemetry"."value_text") = 1)
);
--> statement-breakpoint
ALTER TABLE "telemetry" ADD CONSTRAINT "telemetry_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "telemetry" ADD CONSTRAINT "telemetry_gateway_id_gateway_id_fk" FOREIGN KEY ("gateway_id") REFERENCES "public"."gateway"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "telemetry" ADD CONSTRAINT "telemetry_device_id_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."device"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "telemetry" ADD CONSTRAINT "telemetry_tag_id_tag_id_fk" FOREIGN KEY ("tag_id") REFERENCES "public"."tag"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "telemetry_tag_ts_desc_idx" ON "telemetry" USING btree ("tag_id","ts" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "telemetry_workspace_ts_desc_idx" ON "telemetry" USING btree ("workspace_id","ts" DESC NULLS LAST);