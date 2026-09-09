-- Storage buckets
insert into storage.buckets (id, name, public) values ('room-photos', 'room-photos', false)
  on conflict (id) do nothing;
insert into storage.buckets (id, name, public) values ('concept-renders', 'concept-renders', true)
  on conflict (id) do nothing;

-- Allow anonymous uploads to room-photos (intake form is public)
create policy "Anyone can upload room photos"
  on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'room-photos');

-- Public read on concept-renders (the bucket itself is public; this also covers signed reads)
create policy "Public can read concept renders"
  on storage.objects for select to anon, authenticated
  using (bucket_id = 'concept-renders');

-- Submissions table
create table public.render_submissions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null,
  email text not null,
  room_type text not null,
  style text,
  vision text not null,
  original_photo_path text,
  render_url text,
  status text not null default 'pending',
  error text
);

alter table public.render_submissions enable row level security;

-- Anyone (public site) can submit
create policy "Anyone can create a submission"
  on public.render_submissions for insert
  to anon, authenticated
  with check (true);

-- No public reads — only service role (admin) sees submissions
-- (No SELECT policy = no rows returned to clients)
