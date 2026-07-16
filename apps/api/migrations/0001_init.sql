create extension if not exists "pgcrypto";

create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text unique not null,
  password_hash text not null,
  created_at timestamptz not null default now()
);

create table if not exists profiles (
  user_id uuid primary key references users(id) on delete cascade,
  display_name text,
  settings jsonb not null default '{}'::jsonb
);

create table if not exists refresh_tokens (
  jti uuid primary key default gen_random_uuid(),
  family uuid not null,
  user_id uuid not null references users(id) on delete cascade,
  used boolean not null default false,
  revoked boolean not null default false,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_refresh_family on refresh_tokens (family);
create index if not exists idx_refresh_user on refresh_tokens (user_id);

create table if not exists workflows (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  name text not null,
  latest_version int not null default 1,
  created_at timestamptz not null default now()
);
create index if not exists idx_workflows_user on workflows (user_id);

create table if not exists workflow_versions (
  id uuid primary key default gen_random_uuid(),
  workflow_id uuid not null references workflows(id) on delete cascade,
  version int not null,
  graph jsonb not null,
  created_at timestamptz not null default now(),
  unique (workflow_id, version)
);

create table if not exists runs (
  id uuid primary key default gen_random_uuid(),
  workflow_id uuid not null references workflows(id) on delete cascade,
  workflow_version int not null,
  user_id uuid not null references users(id) on delete cascade,
  status text not null default 'queued',
  idempotency_key text,
  trigger_payload jsonb,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  unique (workflow_id, idempotency_key)
);
create index if not exists idx_runs_workflow on runs (workflow_id);
create index if not exists idx_runs_user on runs (user_id);

create table if not exists step_logs (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references runs(id) on delete cascade,
  node_id text not null,
  seq int not null,
  status text not null,
  attempt int not null default 1,
  input jsonb,
  output jsonb,
  sentiment double precision,
  geo jsonb,
  error text,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists idx_steps_run on step_logs (run_id, seq);
