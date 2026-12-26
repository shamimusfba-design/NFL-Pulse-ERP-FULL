-- Technical has its own login: size set and report correction are no longer the sample room's.
INSERT INTO "Role" ("id", "code", "name") VALUES ('role-technical', 'TECHNICAL', 'Technical') ON CONFLICT ("code") DO NOTHING;
INSERT INTO "RolePermission" ("roleId", "permissionId")
  SELECT n."id", p."permissionId" FROM "Role" n, "Role" q JOIN "RolePermission" p ON p."roleId" = q."id"
  WHERE q."code" = 'SAMPLE' AND n."code" = 'TECHNICAL'
ON CONFLICT DO NOTHING;
-- Open size set work moves to Technical.
UPDATE "Task" SET "ownerRoleCode" = 'TECHNICAL' WHERE "ownerRoleCode" = 'SAMPLE' AND "title" LIKE 'Size set:%' AND "status" IN ('PENDING', 'IN_PROGRESS', 'BLOCKED');
