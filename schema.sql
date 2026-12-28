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
