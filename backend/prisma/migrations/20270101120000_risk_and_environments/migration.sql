-- Only adds columns: existing requirements start at medium risk, existing projects get the four usual environments.
ALTER TABLE "Requirement" ADD COLUMN "risk" TEXT NOT NULL DEFAULT 'MEDIUM';

ALTER TABLE "Project" ADD COLUMN "environments" TEXT[] NOT NULL DEFAULT ARRAY['Dev', 'QA', 'Staging', 'Production']::TEXT[];
