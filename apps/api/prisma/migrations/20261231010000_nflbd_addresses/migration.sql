-- The company's own domain for every login, of a section and of a person (owner, 25 December 2026). Passwords, roles and history stay.
-- Without this, the start data would add every login a second time under its new address.
UPDATE "User" u SET email = regexp_replace(lower(u.email), '@(nfl\.local|northernfashions\.com)$', '@nflbd.com')
WHERE lower(u.email) ~ '@(nfl\.local|northernfashions\.com)$'
  AND NOT EXISTS (SELECT 1 FROM "User" o WHERE lower(o.email) = regexp_replace(lower(u.email), '@(nfl\.local|northernfashions\.com)$', '@nflbd.com'));
