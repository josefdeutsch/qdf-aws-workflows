CREATE TABLE IF NOT EXISTS "StorefrontDraft" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"userId" text NOT NULL,
	"sku" text NOT NULL,
	"product" text NOT NULL,
	"quantity" integer NOT NULL,
	"totalCents" integer NOT NULL,
	"currency" text NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);


CREATE TABLE IF NOT EXISTS "StorefrontOrder" (
	"id" uuid PRIMARY KEY NOT NULL,
	"userId" text NOT NULL,
	"sku" text NOT NULL,
	"product" text NOT NULL,
	"quantity" integer NOT NULL,
	"totalCents" integer NOT NULL,
	"currency" text NOT NULL,
	"stockRemaining" integer NOT NULL,
	"confirmedAt" timestamp with time zone DEFAULT now() NOT NULL
);


CREATE TABLE IF NOT EXISTS "StorefrontProduct" (
	"sku" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"unitPriceCents" integer NOT NULL,
	"currency" text NOT NULL,
	"stock" integer NOT NULL
);
