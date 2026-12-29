CREATE TABLE "gateway" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"mqtt_username" text NOT NULL,
	"mqtt_client_id" text NOT NULL,
	"credential_state" text DEFAULT 'active' NOT NULL,
	"credential_hash" text,
	"acl_sync_status" text DEFAULT 'pending' NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"online" boolean DEFAULT false NOT NULL,
	"last_seen_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gateway_mqtt_username_unique" UNIQUE("mqtt_username"),
	CONSTRAINT "gateway_mqtt_client_id_unique" UNIQUE("mqtt_client_id"),
	CONSTRAINT "gateway_credential_state_check" CHECK ("gateway"."credential_state" in ('active', 'needs_rotation')),
	CONSTRAINT "gateway_acl_sync_status_check" CHECK ("gateway"."acl_sync_status" in ('synced', 'pending', 'needs_rotation', 'error'))
);
--> statement-breakpoint
ALTER TABLE "gateway" ADD CONSTRAINT "gateway_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "gateway_workspace_id_idx" ON "gateway" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "gateway_workspace_online_idx" ON "gateway" USING btree ("workspace_id","online");