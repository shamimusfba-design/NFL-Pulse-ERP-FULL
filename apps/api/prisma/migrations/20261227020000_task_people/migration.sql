-- Who gave a task and who closed it by hand.
ALTER TABLE "Task" ADD COLUMN "createdById" TEXT, ADD COLUMN "createdByName" TEXT, ADD COLUMN "closedByName" TEXT, ADD COLUMN "closeNote" TEXT;
