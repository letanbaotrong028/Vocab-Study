-- Allow localhost/127.0.0.1 HTTP public_url for local development serving while keeping
-- HTTPS strictly enforced for all non-localhost/production URLs (also enforced in NestJS).
ALTER TABLE "media_assets" DROP CONSTRAINT "media_assets_confirmed_ck";

ALTER TABLE "media_assets"
  ADD CONSTRAINT media_assets_confirmed_ck CHECK (
    status <> 'CONFIRMED'
    OR (
      public_url IS NOT NULL
      AND confirmed_at IS NOT NULL
      AND (
        left(public_url, 8) = 'https://'
        OR left(public_url, 17) = 'http://localhost:'
        OR left(public_url, 17) = 'http://127.0.0.1:'
      )
    )
  );

