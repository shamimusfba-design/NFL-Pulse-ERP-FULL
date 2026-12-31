-- Every Excel import can be taken back: while an import is saved, a trigger writes down each row it adds, changes or removes.
CREATE TABLE "ImportRun" (
    "id" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "kind" TEXT NOT NULL,
    "part" TEXT NOT NULL DEFAULT '',
    "file" TEXT NOT NULL,
    "createdById" TEXT,
    "createdByName" TEXT,
    "takenBackAt" TIMESTAMP(3),
    "takenBackBy" TEXT,
    "reason" TEXT,
    "back" INTEGER,
    "kept" TEXT[],
    CONSTRAINT "ImportRun_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ImportRun_kind_at_idx" ON "ImportRun"("kind", "at");
CREATE TABLE "ImportChange" (
    "id" BIGSERIAL NOT NULL,
    "runId" TEXT NOT NULL,
    "tableName" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    CONSTRAINT "ImportChange_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ImportChange_runId_fkey" FOREIGN KEY ("runId") REFERENCES "ImportRun"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "ImportChange_runId_idx" ON "ImportChange"("runId");

CREATE FUNCTION import_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "ImportChange" ("runId", "tableName", "before", "after")
  VALUES (current_setting('app.import_run'), TG_TABLE_NAME, CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END, CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END);
  RETURN NULL;
END $$;

-- A migration that adds a table calls this again: SELECT import_watch();
CREATE FUNCTION import_watch() RETURNS void LANGUAGE plpgsql AS $$
DECLARE t text;
BEGIN
  FOR t IN SELECT c.relname FROM pg_class c WHERE c.relkind = 'r' AND c.relnamespace = current_schema()::regnamespace
    AND c.relname NOT IN ('_prisma_migrations', 'demo_info', 'ImportRun', 'ImportChange', 'AuditLog', 'DyeingChange', 'StoreChange')
    AND NOT EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = c.oid AND g.tgname = 'import_change')
  LOOP
    EXECUTE format('CREATE TRIGGER import_change AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW WHEN (current_setting(''app.import_run'', true) <> '''') EXECUTE FUNCTION import_change()', t);
  END LOOP;
END $$;
SELECT import_watch();
