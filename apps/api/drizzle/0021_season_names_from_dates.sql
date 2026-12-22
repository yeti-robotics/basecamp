ALTER TABLE "seasons" drop column "name";--> statement-breakpoint
ALTER TABLE "seasons" ADD COLUMN "name" text GENERATED ALWAYS AS (
      lpad(extract(year from starts_on)::text, 4, '0') ||
      case when extract(year from starts_on) = extract(year from ends_on)
        then ''
        else '–' || right('0' || extract(year from ends_on)::text, 2)
      end) STORED NOT NULL;