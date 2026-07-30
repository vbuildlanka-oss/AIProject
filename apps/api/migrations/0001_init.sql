create extension if not exists "pgcrypto";

create table if not exists research_runs (
  id uuid primary key default gen_random_uuid(),
  query text not null,
  depth int not null default 3,
  status text not null default 'queued',
  phase text not null default 'plan',
  cursor int not null default 0,
  report_md text,
  error text,
  llm_calls int not null default 0,
  fallback_used boolean not null default false,
  client_key text,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);
create index if not exists idx_runs_created on research_runs (created_at desc);

create table if not exists sub_questions (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references research_runs(id) on delete cascade,
  idx int not null,
  question text not null,
  rationale text,
  status text not null default 'pending',
  findings text,
  unique (run_id, idx)
);
create index if not exists idx_subq_run on sub_questions (run_id, idx);

create table if not exists sources (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references research_runs(id) on delete cascade,
  sub_question_id uuid references sub_questions(id) on delete cascade,
  url text not null,
  title text not null default '',
  snippet text,
  provider text not null default '',
  domain text not null default '',
  content text,
  content_chars int not null default 0,
  fetched boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists idx_sources_run on sources (run_id);
create index if not exists idx_sources_subq on sources (sub_question_id);

create table if not exists agent_steps (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references research_runs(id) on delete cascade,
  seq int not null,
  agent text not null,
  phase text not null,
  title text not null,
  detail text,
  status text not null default 'ok',
  tool_name text,
  tokens_in int,
  tokens_out int,
  model text,
  latency_ms int,
  created_at timestamptz not null default now()
);
create index if not exists idx_steps_run on agent_steps (run_id, seq);
