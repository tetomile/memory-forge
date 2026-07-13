-- P6-01 follow-up: RLS policies do not grant table privileges by themselves.
-- The browser uses the authenticated role through the caller-scoped API.
grant select, insert, update, delete on table public.course_study_profiles to authenticated;
