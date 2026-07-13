-- Phase 6 P6-01: owner-scoped, versioned study profiles for each course.
-- A profile is deliberately separate from courses so existing upload and FSRS
-- records remain compatible while later prescription logic has one authority.

create type public.medical_exam_type as enum (
  'cbt',
  'japanese_national_exam',
  'in_school_exam',
  'usmle',
  'general_medicine',
  'custom'
);

create type public.generation_preference as enum (
  'balanced',
  'exam_focused',
  'understanding_focused',
  'recall_focused'
);

create table public.course_study_profiles (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null unique references public.courses(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  profile_version integer not null default 1 check (profile_version > 0),
  learning_mode public.learning_mode not null default 'medicine',
  exam_type public.medical_exam_type not null default 'custom',
  learner_level public.course_level not null default 'beginner',
  exam_date date,
  daily_study_minutes integer not null default 30 check (daily_study_minutes between 5 and 720),
  goal text not null default '' check (char_length(goal) <= 2000),
  generation_preference public.generation_preference not null default 'balanced',
  onboarding_completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Existing courses retain their legacy fields. They receive an unfinished
-- profile so onboarding can collect an explicit, current plan later.
insert into public.course_study_profiles (
  course_id,
  user_id,
  learning_mode,
  exam_type,
  learner_level,
  exam_date,
  daily_study_minutes,
  goal
)
select
  c.id,
  c.user_id,
  c.learning_mode,
  case when c.learning_mode = 'medicine' then 'general_medicine'::public.medical_exam_type
       else 'custom'::public.medical_exam_type end,
  c.level,
  c.exam_date,
  p.daily_study_minutes,
  c.goal
from public.courses c
join public.profiles p on p.id = c.user_id
on conflict (course_id) do nothing;

create index course_study_profiles_user_updated_idx
  on public.course_study_profiles(user_id, updated_at desc);
create index course_study_profiles_user_exam_date_idx
  on public.course_study_profiles(user_id, exam_date)
  where exam_date is not null;

create or replace function public.validate_course_study_profile_owner()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE' and (new.course_id <> old.course_id or new.user_id <> old.user_id) then
    raise exception 'Course study profile ownership is immutable';
  end if;

  if not exists (
    select 1 from public.courses
    where id = new.course_id and user_id = new.user_id
  ) then
    raise exception 'Course study profile must belong to the course owner';
  end if;
  return new;
end;
$$;

create or replace function public.increment_course_study_profile_version()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.profile_version = old.profile_version + 1;
  return new;
end;
$$;

create trigger course_study_profiles_validate_owner
before insert or update on public.course_study_profiles
for each row execute function public.validate_course_study_profile_owner();

create trigger course_study_profiles_increment_version
before update on public.course_study_profiles
for each row execute function public.increment_course_study_profile_version();

create trigger course_study_profiles_set_updated_at
before update on public.course_study_profiles
for each row execute function public.set_updated_at();

alter table public.course_study_profiles enable row level security;

create policy course_study_profiles_select_own
on public.course_study_profiles for select to authenticated
using (user_id = (select auth.uid()) and public.owns_course(course_id));

create policy course_study_profiles_insert_own
on public.course_study_profiles for insert to authenticated
with check (user_id = (select auth.uid()) and public.owns_course(course_id));

create policy course_study_profiles_update_own
on public.course_study_profiles for update to authenticated
using (user_id = (select auth.uid()) and public.owns_course(course_id))
with check (user_id = (select auth.uid()) and public.owns_course(course_id));

create policy course_study_profiles_delete_own
on public.course_study_profiles for delete to authenticated
using (user_id = (select auth.uid()) and public.owns_course(course_id));

revoke all on function public.validate_course_study_profile_owner() from public;
revoke all on function public.increment_course_study_profile_version() from public;
