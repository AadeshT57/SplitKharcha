-- "Keep me signed in": whether the session cookie outlives the browser.
ALTER TABLE "sessions" ADD COLUMN "persistent" BOOLEAN NOT NULL DEFAULT false;
