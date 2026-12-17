-- Sorted: foundations
-- Extensions, a private schema for internal helpers, and the house code generator.
-- Every table in this project is created with row level security switched on,
-- so nothing is readable until a privacy rule says who may read it.

create extension if not exists pgcrypto with schema extensions;

-- Internal helpers live here. Client apps cannot call this schema directly.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

-- House codes: 8 characters from 31 letters and digits that are hard to confuse
-- (no 0/O, no 1/I/L). Must match packages/engines/src/mapping/houseCode.ts.
create or replace function private.generate_house_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  code text := '';
  b int;
  bytes bytea;
  i int;
begin
  while length(code) < 8 loop
    bytes := extensions.gen_random_bytes(16);
    for i in 0 .. 15 loop
      b := get_byte(bytes, i);
      -- rejection sampling: 248 = 31 * 8 keeps every character equally likely
      if b < 248 and length(code) < 8 then
        code := code || substr(alphabet, (b % 31) + 1, 1);
      end if;
    end loop;
  end loop;
  return code;
end;
$$;

-- Cleans a typed code: upper case, no spaces or dashes. Null if not a valid code.
create or replace function private.normalize_house_code(p_input text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when c ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$' then c
    else null
  end
  from (select upper(regexp_replace(coalesce(p_input, ''), '[\s\-_.]', '', 'g')) as c) x;
$$;

-- Keeps updated_at current on tables that have it.
create or replace function private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- India time, used for "today" everywhere.
create or replace function private.today_ist()
returns date
language sql
stable
set search_path = ''
as $$ select (now() at time zone 'Asia/Kolkata')::date $$;
