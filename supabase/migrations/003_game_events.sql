create extension if not exists pgcrypto;

-- Data the game is allowed to send to the player
create table public.game_events (
    id uuid primary key,
    source_key text unique not null,

    event_date date not null,
    category text,

    headline text not null,
    summary text not null,

    source_name text not null default 'Wikipedia Current Events',
    source_license text not null default 'CC BY-SA 4.0',

    is_active boolean not null default true,

    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);



-- ANSWERS / ingestion data.
-- Never allow normal players to read this.
create table public.event_answers (
    event_id uuid primary key
        references public.game_events(id)
        on delete cascade,

    location_name text not null,

    latitude double precision not null,
    longitude double precision not null,

    country_code text,
    region_code text,

    wikipedia_page text,
    wikidata_id text,

    source_page_url text not null,
    raw_headline text,
    raw_summary text not null,

    source_urls jsonb not null default '[]'::jsonb,
    location_confidence real,

    created_at timestamptz not null default now()
);

ALTER TABLE public.game_events
ADD COLUMN IF NOT EXISTS article_url text;

-- ----------------------------
-- Permissions
-- ----------------------------

alter table public.game_events enable row level security;
alter table public.event_answers enable row level security;

-- Game data can be read.
revoke all on public.game_events from anon, authenticated;
grant select on public.game_events to anon, authenticated;

create policy "Players can read active events"
on public.game_events
for select
to anon, authenticated
using (is_active = true);


-- ANSWERS CANNOT be read by normal players.
revoke all on public.event_answers from anon, authenticated;

-- Server-side ingestion / grading process can access both.
grant all on public.game_events to service_role;
grant all on public.event_answers to service_role;