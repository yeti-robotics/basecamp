ALTER TABLE "team_branding"
  ALTER COLUMN "logo" TYPE bytea USING decode("logo", 'base64'),
  ALTER COLUMN "favicon" TYPE bytea USING decode("favicon", 'base64');
