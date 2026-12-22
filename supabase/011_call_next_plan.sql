-- Отчёт на созвон: план на следующую неделю
alter table public.call_weeks add column if not exists next_plan text;
