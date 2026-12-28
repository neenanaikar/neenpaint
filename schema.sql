-- Run once: psql "$DATABASE_URL_UNPOOLED" -f schema.sql
create table if not exists users (
  id text primary key,
  username text not null unique,
  pass text,                 -- scrypt salt:hash, empty for Google-only accounts
  google text unique,        -- Google's id for the person; no email or name is kept
  admin boolean not null default false,
  created timestamptz not null default now()
);
create table if not exists sessions (
  hash text primary key,
  user_id text not null references users on delete cascade,
  expires timestamptz not null
);
-- Private: a person's pictures and templates
create table if not exists items (
  user_id text not null references users on delete cascade,
  id text not null,
  kind text not null check (kind in ('picture', 'page')),
  name text, page text, gap int, guard boolean, hidden boolean not null default false,
  at bigint not null, thumb text not null, ver text not null, parts int not null,
  primary key (user_id, id)
);
-- Every private file in Blob, for cleaning up and for the space limit
create table if not exists files (
  key text primary key,
  user_id text not null references users on delete cascade,
  item text not null, ver text not null, bytes int not null
);
create index if not exists files_user on files (user_id, item);
-- Public: the shared gallery
create table if not exists posts (
  id text primary key,
  user_id text not null references users on delete cascade,
  title text not null, thumb text not null, key text not null,
  hidden boolean not null default false,    -- reported, waiting for review
  reviewed boolean not null default false,  -- looked at and kept
  reports int not null default 0,
  created timestamptz not null default now()
);
create index if not exists posts_new on posts (created desc) where not hidden;
create table if not exists hits (key text not null, at timestamptz not null default now());
create index if not exists hits_key on hits (key, at);
-- Profile picture: a small square jpeg as a data url
alter table users add column if not exists pic text;
create table if not exists likes (
  post_id text not null references posts on delete cascade,
  user_id text not null references users on delete cascade,
  primary key (post_id, user_id)
);
-- Which saved picture a post came from, so renaming one renames the other
alter table posts add column if not exists item text;
-- Optional, private: how to reach the person. Never sent to anyone but them
alter table users add column if not exists email text;
-- One row per pair. A request until the other person accepts, then ok is true for both
create table if not exists friends (
  from_id text not null references users on delete cascade,
  to_id text not null references users on delete cascade,
  ok boolean not null default false,
  created timestamptz not null default now(),
  primary key (from_id, to_id), check (from_id <> to_id)
);
create unique index if not exists friends_pair on friends (least(from_id, to_id), greatest(from_id, to_id));
create index if not exists friends_to on friends (to_id);
-- The code in a person's invite link. Whoever makes an account from the link becomes their friend
alter table users add column if not exists invite text not null default left(replace(gen_random_uuid()::text, '-', ''), 16);
create unique index if not exists users_invite on users (invite);
-- The template a post was colored from, when its owner lets others use it. Shown only while the post is up
alter table posts add column if not exists page text;
-- Set on a copy of someone else's template, so it is never offered again as the copier's own
alter table items add column if not exists src text;
-- Notifications: joined (from an invite link), ask (friend request), like, template (used one). Each is told once
create table if not exists notes (
  user_id text not null references users on delete cascade,
  kind text not null check (kind in ('joined', 'ask', 'like', 'template')),
  from_id text not null references users on delete cascade,
  ref text not null default '',             -- the post liked or the template used
  seen boolean not null default false,
  created timestamptz not null default now(),
  primary key (user_id, kind, from_id, ref)
);
