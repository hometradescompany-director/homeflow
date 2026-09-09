
-- Roles enum
create type public.app_role as enum ('admin', 'moderator', 'user');

-- user_roles table
create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  role app_role not null,
  created_at timestamptz not null default now(),
  unique (user_id, role)
);

alter table public.user_roles enable row level security;

create or replace function public.has_role(_user_id uuid, _role app_role)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.user_roles
    where user_id = _user_id and role = _role
  )
$$;

-- user_roles policies
create policy "Users can view their own roles"
  on public.user_roles for select
  to authenticated
  using (auth.uid() = user_id);

create policy "Admins can view all roles"
  on public.user_roles for select
  to authenticated
  using (public.has_role(auth.uid(), 'admin'));

create policy "Admins can manage roles"
  on public.user_roles for all
  to authenticated
  using (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));

-- render_submissions policies
alter table public.render_submissions enable row level security;

create policy "Anyone can create a submission"
  on public.render_submissions for insert
  to anon, authenticated
  with check (true);

create policy "Admins can view submissions"
  on public.render_submissions for select
  to authenticated
  using (public.has_role(auth.uid(), 'admin'));

create policy "Admins can update submissions"
  on public.render_submissions for update
  to authenticated
  using (public.has_role(auth.uid(), 'admin'));

create policy "Admins can delete submissions"
  on public.render_submissions for delete
  to authenticated
  using (public.has_role(auth.uid(), 'admin'));
