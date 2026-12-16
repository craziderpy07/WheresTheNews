create table if not exists public.completed_games (
    id uuid primary key default gen_random_uuid(),

    user_id uuid not null
        references auth.users(id) on delete cascade,

    game_type text not null
        check (game_type in ('daily', 'random')),

    challenge_date date,

    total_score integer not null
        check (total_score between 0 and 5000),

    completed_at timestamptz not null default now(),

    constraint completed_games_date_check check (
        (game_type = 'daily' and challenge_date is not null)
        or
        (game_type = 'random' and challenge_date is null)
    )
);

-- Speed up queries for a player's game history
create index if not exists completed_games_user_history_idx
on public.completed_games (user_id, completed_at desc);

-- Speed up calendar completion lookups
create index if not exists completed_games_daily_idx
on public.completed_games (user_id, challenge_date)
where game_type = 'daily';

-- Secure the table
alter table public.completed_games enable row level security;

revoke all on public.completed_games
from public, anon, authenticated;

-- Logged-in users may read their own results
grant select on public.completed_games to authenticated;

create policy "Users can view their own completed games"
on public.completed_games
for select
to authenticated
using ((select auth.uid()) = user_id);

alter table public.completed_games
  add column if not exists session_id uuid;

create unique index if not exists completed_games_unique_session
  on public.completed_games (session_id);


-- Only our trusted backend can save results
grant select, insert on public.completed_games to service_role;