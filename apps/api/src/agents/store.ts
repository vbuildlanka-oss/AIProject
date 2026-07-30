import type { AgentName, Phase, ResearchRun, StepStatus, SubQuestion } from "@deepscope/shared";
import { rows, type Sql } from "../db";

export interface StepInput {
  agent: AgentName;
  phase: Phase;
  title: string;
  detail?: string | null;
  status?: StepStatus;
  toolName?: string | null;
  tokensIn?: number | null;
  tokensOut?: number | null;
  model?: string | null;
  latencyMs?: number | null;
}

export async function logStep(sql: Sql, runId: string, step: StepInput): Promise<void> {
  await sql`
    insert into agent_steps (run_id, seq, agent, phase, title, detail, status, tool_name, tokens_in, tokens_out, model, latency_ms)
    values (
      ${runId}::uuid,
      (select coalesce(max(seq), 0) + 1 from agent_steps where run_id = ${runId}::uuid),
      ${step.agent}, ${step.phase}, ${step.title}, ${step.detail ?? null}, ${step.status ?? "ok"},
      ${step.toolName ?? null}, ${step.tokensIn ?? null}, ${step.tokensOut ?? null}, ${step.model ?? null},
      ${step.latencyMs ?? null}
    )`;
}

export const getRun = async (sql: Sql, runId: string): Promise<ResearchRun | null> => {
  const r = await rows<ResearchRun>(sql`
    select id, query, depth, status, phase, cursor, report_md, error, llm_calls, fallback_used,
           created_at, started_at, finished_at
    from research_runs where id = ${runId}::uuid`);
  return r[0] ?? null;
};

export const setPhase = async (sql: Sql, runId: string, phase: Phase, cursor = 0): Promise<void> => {
  await sql`update research_runs set phase = ${phase}, cursor = ${cursor}, status = 'running' where id = ${runId}::uuid`;
};

export const setCursor = async (sql: Sql, runId: string, cursor: number): Promise<void> => {
  await sql`update research_runs set cursor = ${cursor} where id = ${runId}::uuid`;
};

export const bumpLlmCalls = async (sql: Sql, runId: string): Promise<void> => {
  await sql`update research_runs set llm_calls = llm_calls + 1 where id = ${runId}::uuid`;
};

/**
 * Acquires a short lease on a run. Returns false when another invocation is
 * already advancing it, which makes continuation triggers idempotent.
 */
export const claimRun = async (sql: Sql, runId: string, leaseSeconds: number): Promise<boolean> => {
  const claimed = await rows<{ id: string }>(sql`
    update research_runs
    set locked_until = now() + (${leaseSeconds} * interval '1 second'),
        status = case when status = 'queued' then 'running' else status end,
        started_at = coalesce(started_at, now())
    where id = ${runId}::uuid
      and status in ('queued', 'running')
      and (locked_until is null or locked_until < now())
    returning id`);
  return claimed.length > 0;
};

export const releaseRun = async (sql: Sql, runId: string): Promise<void> => {
  await sql`update research_runs set locked_until = null where id = ${runId}::uuid`;
};

/** Runs that are active but whose lease has expired - used by the cron sweeper. */
export const findStalledRuns = (sql: Sql, limit: number): Promise<{ id: string }[]> =>
  rows<{ id: string }>(sql`
    select id from research_runs
    where status in ('queued', 'running')
      and (locked_until is null or locked_until < now())
      and created_at > now() - interval '30 minutes'
    order by created_at asc limit ${limit}`);

export const markFallback = async (sql: Sql, runId: string): Promise<void> => {
  await sql`update research_runs set fallback_used = true where id = ${runId}::uuid`;
};

export const finishRun = async (
  sql: Sql,
  runId: string,
  status: "completed" | "failed",
  reportMd: string | null,
  error: string | null
): Promise<void> => {
  await sql`
    update research_runs
    set status = ${status}, phase = 'done', report_md = ${reportMd}, error = ${error}, finished_at = now()
    where id = ${runId}::uuid`;
};

export const getSubQuestions = (sql: Sql, runId: string): Promise<SubQuestion[]> =>
  rows<SubQuestion>(sql`
    select sq.id, sq.run_id, sq.idx, sq.question, sq.rationale, sq.status, sq.findings,
           (select count(*)::int from sources s where s.sub_question_id = sq.id) as source_count
    from sub_questions sq where sq.run_id = ${runId}::uuid order by sq.idx asc`);

export const insertSubQuestion = async (
  sql: Sql,
  runId: string,
  idx: number,
  question: string,
  rationale: string | null
): Promise<void> => {
  await sql`
    insert into sub_questions (run_id, idx, question, rationale)
    values (${runId}::uuid, ${idx}, ${question}, ${rationale})
    on conflict (run_id, idx) do update set question = excluded.question, rationale = excluded.rationale`;
};

export const setSubQuestionStatus = async (
  sql: Sql,
  id: string,
  status: SubQuestion["status"],
  findings?: string | null
): Promise<void> => {
  if (findings === undefined) await sql`update sub_questions set status = ${status} where id = ${id}::uuid`;
  else await sql`update sub_questions set status = ${status}, findings = ${findings} where id = ${id}::uuid`;
};

export interface SourceRow {
  id: string;
  url: string;
  title: string;
  snippet: string | null;
  provider: string;
  domain: string;
  content: string | null;
  content_chars: number;
  fetched: boolean;
  sub_question_id: string | null;
}

export const insertSource = async (
  sql: Sql,
  runId: string,
  subQuestionId: string,
  s: { url: string; title: string; snippet: string; provider: string; domain: string }
): Promise<void> => {
  await sql`
    insert into sources (run_id, sub_question_id, url, title, snippet, provider, domain)
    values (${runId}::uuid, ${subQuestionId}::uuid, ${s.url}, ${s.title}, ${s.snippet}, ${s.provider}, ${s.domain})`;
};

export const getSourcesFor = (sql: Sql, subQuestionId: string): Promise<SourceRow[]> =>
  rows<SourceRow>(sql`
    select id, url, title, snippet, provider, domain, content, content_chars, fetched, sub_question_id
    from sources where sub_question_id = ${subQuestionId}::uuid order by created_at asc`);

export const getAllSources = (sql: Sql, runId: string): Promise<SourceRow[]> =>
  rows<SourceRow>(sql`
    select id, url, title, snippet, provider, domain, content, content_chars, fetched, sub_question_id
    from sources where run_id = ${runId}::uuid order by created_at asc`);

export const saveSourceContent = async (sql: Sql, id: string, content: string): Promise<void> => {
  await sql`
    update sources set content = ${content}, content_chars = ${content.length}, fetched = true
    where id = ${id}::uuid`;
};
