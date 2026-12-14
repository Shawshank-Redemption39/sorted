-- Sorted: cook conversation. Every WhatsApp message in and out.
-- A voice note is a message with the transcript and what Sorted understood filled in.

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  cook_id uuid not null references public.cooks (id) on delete cascade,
  household_id uuid references public.households (id) on delete cascade, -- null when it covers all her homes
  link_id uuid references public.links (id) on delete set null,
  direction text not null check (direction in ('in', 'out')),
  type text not null check (type in ('text', 'voice', 'button', 'template', 'read_back', 'menu', 'system')),
  body text,                         -- text sent or received, or the voice transcript
  wa_message_id text unique,         -- WhatsApp's own id: a message delivered twice is only counted once
  audio_path text,                   -- private storage path; audio is deleted after 30 days
  audio_seconds int,
  audio_deleted_at timestamptz,
  understood jsonb,                  -- [{item, action, amount, confidence}]
  read_by text check (read_by in ('rules', 'ai')),
  confirmed text check (confirmed in ('yes', 'no', 'corrected', 'expired')),
  status text not null default 'received' check (status in ('received', 'queued', 'processing', 'done', 'failed', 'sent', 'delivered', 'read')),
  attempts int not null default 0,
  created_at timestamptz not null default now()
);
comment on table public.messages is 'Every WhatsApp message in and out. Voice notes keep their transcript and confirmed meaning; the audio itself is deleted at 30 days.';
create index messages_cook_time on public.messages (cook_id, created_at desc);
create index messages_home_time on public.messages (household_id, created_at desc) where household_id is not null;
create index messages_queue on public.messages (status, created_at) where status in ('received', 'queued', 'failed');
