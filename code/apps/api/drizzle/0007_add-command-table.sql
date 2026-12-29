CREATE TABLE "command" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"gateway_id" text NOT NULL,
	"device_id" text NOT NULL,
	"tag_id" text NOT NULL,
	"issued_by_user_id" text,
	"value_num" double precision,
	"value_bool" boolean,
	"value_text" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"error_reason" text,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	CONSTRAINT "command_status_check" CHECK ("command"."status" in ('pending', 'sent', 'succeeded', 'failed', 'timeout')),
	CONSTRAINT "command_single_value_check" CHECK (num_nonnulls("command"."value_num", "command"."value_bool", "command"."value_text") = 1)
);
--> statement-breakpoint
ALTER TABLE "command" ADD CONSTRAINT "command_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "command" ADD CONSTRAINT "command_gateway_id_gateway_id_fk" FOREIGN KEY ("gateway_id") REFERENCES "public"."gateway"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "command" ADD CONSTRAINT "command_device_id_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."device"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "command" ADD CONSTRAINT "command_tag_id_tag_id_fk" FOREIGN KEY ("tag_id") REFERENCES "public"."tag"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "command" ADD CONSTRAINT "command_issued_by_user_id_user_id_fk" FOREIGN KEY ("issued_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "command_device_issued_idx" ON "command" USING btree ("device_id","issued_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "command_workspace_gateway_idx" ON "command" USING btree ("workspace_id","gateway_id");--> statement-breakpoint
CREATE INDEX "command_status_sent_idx" ON "command" USING btree ("status","sent_at");