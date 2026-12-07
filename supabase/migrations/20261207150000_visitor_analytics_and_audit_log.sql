-- Visitor analytics and a staff/admin audit trail.
--
-- Privacy: page views are counted, people are not. No cookies, no third-party
-- scripts, no raw IP addresses and no full referrer URLs are stored, only an
-- IP-scoped daily hash used to count visitors per day.
begin;

create table if not exists public.analytics_sessions (
  id uuid primary key default gen_random_uuid(),
  visitor_hash text not null,
  day date not null default current_date,
  path text not null,
  referrer_host text,
  device text check (device in ('desktop','tablet','mobile','unknown')),
  browser text,
  os text,
  country text,
  created_at timestamptz not null default now()
);
create index if not exists analytics_sessions_day_idx on public.analytics_sessions (day);
create index if not exists analytics_sessions_created_idx on public.analytics_sessions (created_at);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id text,
  actor_email text,
  actor_role text,
  actor_kind text not null check (actor_kind in ('admin','staff')),
  action text not null,
  entity text,
  entity_id text,
  summary text,
  changes jsonb,
  ip text,
  created_at timestamptz not null default now()
);
create index if not exists audit_logs_created_idx on public.audit_logs (created_at desc);
create index if not exists audit_logs_actor_idx on public.audit_logs (actor_id);

alter table public.analytics_sessions enable row level security;
alter table public.audit_logs enable row level security;

-- Only the service role (the API) reads or writes these. Dashboards go through
-- the API so the admin token, not a public anon key, guards the data.
drop policy if exists "No public analytics access" on public.analytics_sessions;
create policy "No public analytics access" on public.analytics_sessions for all using (false) with check (false);
drop policy if exists "No public audit access" on public.audit_logs;
create policy "No public audit access" on public.audit_logs for all using (false) with check (false);

-- The audit trail is append-only, and it must not be forgeable or erasable by
-- anyone who is not the server itself.
create or replace function public.audit_logs_append_only()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'Audit records cannot be changed or deleted' using errcode = '42501';
end;
$$;
drop trigger if exists audit_logs_no_update on public.audit_logs;
create trigger audit_logs_no_update before update or delete on public.audit_logs
  for each row execute function public.audit_logs_append_only();

create or replace function public.analytics_summary(p_days integer default 30)
returns jsonb language sql stable security definer set search_path = '' as $$
  with window_days as (
    select greatest(1, least(coalesce(p_days, 30), 365)) as span
  ),
  scoped as (
    select s.*, w.span from public.analytics_sessions s, window_days w
    where s.day > current_date - w.span
  )
  select jsonb_build_object(
    'days', (select span from window_days),
    'views', (select count(*) from scoped),
    'visitors', (select count(distinct visitor_hash) from scoped),
    'today_views', (select count(*) from scoped where day = current_date),
    'today_visitors', (select count(distinct visitor_hash) from scoped where day = current_date),
    'mobile_share', (
      select case when count(*) = 0 then 0
        else round(100.0 * count(*) filter (where device = 'mobile') / count(*)) end
      from scoped
    ),
    'daily', (
      select coalesce(jsonb_agg(row_to_json(d) order by d.day), '[]'::jsonb) from (
        select day::text as day, count(*)::int as views, count(distinct visitor_hash)::int as visitors
        from scoped group by day
      ) d
    ),
    'devices', (
      select coalesce(jsonb_agg(row_to_json(d) order by d.views desc), '[]'::jsonb) from (
        select coalesce(device, 'unknown') as device, count(*)::int as views from scoped group by 1
      ) d
    ),
    'referrers', (
      select coalesce(jsonb_agg(row_to_json(d) order by d.views desc), '[]'::jsonb) from (
        select coalesce(referrer_host, 'direct') as referrer, count(*)::int as views
        from scoped group by 1 order by count(*) desc limit 8
      ) d
    ),
    'top_pages', (
      select coalesce(jsonb_agg(row_to_json(d) order by d.views desc), '[]'::jsonb) from (
        select path, count(*)::int as views from scoped group by path order by count(*) desc limit 10
      ) d
    )
  );
$$;
revoke all on function public.analytics_summary(integer) from public, anon, authenticated;
grant execute on function public.analytics_summary(integer) to service_role;

-- Visitor analytics is high-volume and cheap to lose: keep a rolling year.
create or replace function public.trim_analytics_sessions()
returns void language sql security definer set search_path = '' as $$
  delete from public.analytics_sessions where created_at < now() - interval '400 days';
$$;
revoke all on function public.trim_analytics_sessions() from public, anon, authenticated;
grant execute on function public.trim_analytics_sessions() to service_role;

-- Recording a page view is the only thing the public site may do here, and it
-- does so through this function so the table itself stays service-role only.
create or replace function public.record_analytics_view(
  p_visitor_hash text,
  p_path text,
  p_referrer_host text default null,
  p_device text default null,
  p_browser text default null,
  p_os text default null,
  p_country text default null
)
returns void language sql security definer set search_path = '' as $$
  insert into public.analytics_sessions (visitor_hash, path, referrer_host, device, browser, os, country)
  values (
    left(coalesce(p_visitor_hash, ''), 64),
    left(coalesce(nullif(p_path, ''), '/'), 160),
    nullif(left(coalesce(p_referrer_host, ''), 120), ''),
    case when p_device in ('desktop','tablet','mobile') then p_device else 'unknown' end,
    nullif(left(coalesce(p_browser, ''), 40), ''),
    nullif(left(coalesce(p_os, ''), 40), ''),
    nullif(left(coalesce(p_country, ''), 8), '')
  );
$$;
revoke all on function public.record_analytics_view(text, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.record_analytics_view(text, text, text, text, text, text, text) to service_role;

commit;
