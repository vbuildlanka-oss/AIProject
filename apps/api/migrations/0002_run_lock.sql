-- Cooperative lease so concurrent continuation triggers cannot double-process a run.
alter table research_runs add column if not exists locked_until timestamptz;
create index if not exists idx_runs_active on research_runs (status, locked_until);
