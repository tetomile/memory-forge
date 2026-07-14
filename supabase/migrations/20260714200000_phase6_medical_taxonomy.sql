-- Phase 6 P1-01: versioned medical knowledge taxonomy.
-- This is an additive classification layer. Existing generic Knowledge Item
-- categories and provenance remain the source records and are not rewritten.

create type public.medical_taxonomy_dimension as enum (
  'discipline', 'organ_system', 'knowledge_kind', 'clinical_task', 'exam_relevance'
);
create type public.medical_taxonomy_assignment_role as enum ('primary', 'secondary');
create type public.medical_taxonomy_assignment_source as enum (
  'deterministic_backfill', 'generation', 'user', 'sample_template'
);
create type public.medical_taxonomy_review_status as enum ('suggested', 'confirmed', 'rejected');

create table public.medical_taxonomy_terms (
  id uuid primary key default gen_random_uuid(),
  taxonomy_version text not null check (taxonomy_version ~ '^[a-z0-9-]{1,40}$'),
  dimension public.medical_taxonomy_dimension not null,
  code text not null check (code ~ '^[a-z][a-z0-9_]{0,79}$'),
  parent_term_id uuid references public.medical_taxonomy_terms(id) on delete restrict,
  label_ja text not null check (char_length(label_ja) between 1 and 120),
  label_en text not null check (char_length(label_en) between 1 and 160),
  description text not null default '' check (char_length(description) <= 500),
  sort_order integer not null check (sort_order > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (taxonomy_version, dimension, code)
);

create index medical_taxonomy_terms_active_order_idx
  on public.medical_taxonomy_terms(taxonomy_version, dimension, sort_order)
  where is_active;
create trigger medical_taxonomy_terms_set_updated_at
before update on public.medical_taxonomy_terms
for each row execute function public.set_updated_at();

insert into public.medical_taxonomy_terms
  (taxonomy_version, dimension, code, label_ja, label_en, description, sort_order)
values
  ('medical-v1', 'discipline', 'anatomy', '解剖学', 'Anatomy', '解剖学に該当する医学知識を分類します。', 1),
  ('medical-v1', 'discipline', 'physiology', '生理学', 'Physiology', '生理学に該当する医学知識を分類します。', 2),
  ('medical-v1', 'discipline', 'biochemistry', '生化学', 'Biochemistry', '生化学に該当する医学知識を分類します。', 3),
  ('medical-v1', 'discipline', 'pathology', '病理学', 'Pathology', '病理学に該当する医学知識を分類します。', 4),
  ('medical-v1', 'discipline', 'pharmacology', '薬理学', 'Pharmacology', '薬理学に該当する医学知識を分類します。', 5),
  ('medical-v1', 'discipline', 'microbiology_immunology', '微生物学・免疫学', 'Microbiology & Immunology', '微生物学・免疫学に該当する医学知識を分類します。', 6),
  ('medical-v1', 'discipline', 'epidemiology_public_health', '疫学・公衆衛生', 'Epidemiology & Public Health', '疫学・公衆衛生に該当する医学知識を分類します。', 7),
  ('medical-v1', 'discipline', 'clinical_medicine', '臨床医学', 'Clinical Medicine', '臨床医学に該当する医学知識を分類します。', 8),
  ('medical-v1', 'organ_system', 'general', '総論', 'General', '総論に該当する医学知識を分類します。', 1),
  ('medical-v1', 'organ_system', 'cardiovascular', '循環器', 'Cardiovascular', '循環器に該当する医学知識を分類します。', 2),
  ('medical-v1', 'organ_system', 'respiratory', '呼吸器', 'Respiratory', '呼吸器に該当する医学知識を分類します。', 3),
  ('medical-v1', 'organ_system', 'gastrointestinal', '消化管', 'Gastrointestinal', '消化管に該当する医学知識を分類します。', 4),
  ('medical-v1', 'organ_system', 'hepatobiliary_pancreatic', '肝胆膵', 'Hepatobiliary & Pancreatic', '肝胆膵に該当する医学知識を分類します。', 5),
  ('medical-v1', 'organ_system', 'renal_urinary', '腎・尿路', 'Renal & Urinary', '腎・尿路に該当する医学知識を分類します。', 6),
  ('medical-v1', 'organ_system', 'endocrine_metabolic', '内分泌・代謝', 'Endocrine & Metabolic', '内分泌・代謝に該当する医学知識を分類します。', 7),
  ('medical-v1', 'organ_system', 'hematology_oncology', '血液・腫瘍', 'Hematology & Oncology', '血液・腫瘍に該当する医学知識を分類します。', 8),
  ('medical-v1', 'organ_system', 'neurology', '神経', 'Neurology', '神経に該当する医学知識を分類します。', 9),
  ('medical-v1', 'organ_system', 'psychiatry', '精神', 'Psychiatry', '精神に該当する医学知識を分類します。', 10),
  ('medical-v1', 'organ_system', 'musculoskeletal_rheumatology', '運動器・膠原病', 'Musculoskeletal & Rheumatology', '運動器・膠原病に該当する医学知識を分類します。', 11),
  ('medical-v1', 'organ_system', 'dermatology', '皮膚', 'Dermatology', '皮膚に該当する医学知識を分類します。', 12),
  ('medical-v1', 'organ_system', 'infectious_disease', '感染症', 'Infectious Disease', '感染症に該当する医学知識を分類します。', 13),
  ('medical-v1', 'organ_system', 'reproductive_obstetrics_gynecology', '生殖・産婦人科', 'Reproductive, Obstetrics & Gynecology', '生殖・産婦人科に該当する医学知識を分類します。', 14),
  ('medical-v1', 'organ_system', 'pediatrics', '小児', 'Pediatrics', '小児に該当する医学知識を分類します。', 15),
  ('medical-v1', 'organ_system', 'geriatrics', '老年', 'Geriatrics', '老年に該当する医学知識を分類します。', 16),
  ('medical-v1', 'organ_system', 'emergency_critical_care', '救急・集中治療', 'Emergency & Critical Care', '救急・集中治療に該当する医学知識を分類します。', 17),
  ('medical-v1', 'organ_system', 'surgery_perioperative', '外科・周術期', 'Surgery & Perioperative', '外科・周術期に該当する医学知識を分類します。', 18),
  ('medical-v1', 'organ_system', 'ophthalmology', '眼科', 'Ophthalmology', '眼科に該当する医学知識を分類します。', 19),
  ('medical-v1', 'organ_system', 'otolaryngology', '耳鼻咽喉科', 'Otolaryngology', '耳鼻咽喉科に該当する医学知識を分類します。', 20),
  ('medical-v1', 'knowledge_kind', 'definition', '定義', 'Definition', '定義に該当する医学知識を分類します。', 1),
  ('medical-v1', 'knowledge_kind', 'anatomy_structure', '解剖・構造', 'Anatomy & Structure', '解剖・構造に該当する医学知識を分類します。', 2),
  ('medical-v1', 'knowledge_kind', 'physiology_relationship', '生理学的関係', 'Physiological Relationship', '生理学的関係に該当する医学知識を分類します。', 3),
  ('medical-v1', 'knowledge_kind', 'mechanism_pathophysiology', '機序・病態生理', 'Mechanism & Pathophysiology', '機序・病態生理に該当する医学知識を分類します。', 4),
  ('medical-v1', 'knowledge_kind', 'etiology_risk_factor', '原因・危険因子', 'Etiology & Risk Factor', '原因・危険因子に該当する医学知識を分類します。', 5),
  ('medical-v1', 'knowledge_kind', 'symptom_sign', '症状・徴候', 'Symptom & Sign', '症状・徴候に該当する医学知識を分類します。', 6),
  ('medical-v1', 'knowledge_kind', 'diagnostic_criteria', '診断基準', 'Diagnostic Criteria', '診断基準に該当する医学知識を分類します。', 7),
  ('medical-v1', 'knowledge_kind', 'differential_diagnosis', '鑑別診断', 'Differential Diagnosis', '鑑別診断に該当する医学知識を分類します。', 8),
  ('medical-v1', 'knowledge_kind', 'test_selection', '検査選択', 'Test Selection', '検査選択に該当する医学知識を分類します。', 9),
  ('medical-v1', 'knowledge_kind', 'test_interpretation', '検査解釈', 'Test Interpretation', '検査解釈に該当する医学知識を分類します。', 10),
  ('medical-v1', 'knowledge_kind', 'severity_classification', '重症度・分類', 'Severity & Classification', '重症度・分類に該当する医学知識を分類します。', 11),
  ('medical-v1', 'knowledge_kind', 'treatment_principle', '治療原則', 'Treatment Principle', '治療原則に該当する医学知識を分類します。', 12),
  ('medical-v1', 'knowledge_kind', 'first_line_treatment', '第一選択治療', 'First-line Treatment', '第一選択治療に該当する医学知識を分類します。', 13),
  ('medical-v1', 'knowledge_kind', 'initial_management', '初期対応', 'Initial Management', '初期対応に該当する医学知識を分類します。', 14),
  ('medical-v1', 'knowledge_kind', 'contraindication', '禁忌', 'Contraindication', '禁忌に該当する医学知識を分類します。', 15),
  ('medical-v1', 'knowledge_kind', 'adverse_effect', '有害事象', 'Adverse Effect', '有害事象に該当する医学知識を分類します。', 16),
  ('medical-v1', 'knowledge_kind', 'complication', '合併症', 'Complication', '合併症に該当する医学知識を分類します。', 17),
  ('medical-v1', 'knowledge_kind', 'prognosis', '予後', 'Prognosis', '予後に該当する医学知識を分類します。', 18),
  ('medical-v1', 'knowledge_kind', 'prevention_screening', '予防・スクリーニング', 'Prevention & Screening', '予防・スクリーニングに該当する医学知識を分類します。', 19),
  ('medical-v1', 'knowledge_kind', 'numeric_threshold', '数値・閾値', 'Numeric Threshold', '数値・閾値に該当する医学知識を分類します。', 20),
  ('medical-v1', 'knowledge_kind', 'procedure', '手技', 'Procedure', '手技に該当する医学知識を分類します。', 21),
  ('medical-v1', 'knowledge_kind', 'emergency_action', '緊急対応', 'Emergency Action', '緊急対応に該当する医学知識を分類します。', 22),
  ('medical-v1', 'clinical_task', 'recall_fact', '事実を想起する', 'Recall Fact', '事実を想起する医学タスクを分類します。', 1),
  ('medical-v1', 'clinical_task', 'explain_mechanism', '機序を説明する', 'Explain Mechanism', '機序を説明する医学タスクを分類します。', 2),
  ('medical-v1', 'clinical_task', 'recognize_pattern', 'パターンを認識する', 'Recognize Pattern', 'パターンを認識する医学タスクを分類します。', 3),
  ('medical-v1', 'clinical_task', 'interpret_data', 'データを解釈する', 'Interpret Data', 'データを解釈する医学タスクを分類します。', 4),
  ('medical-v1', 'clinical_task', 'build_differential', '鑑別を構築する', 'Build Differential', '鑑別を構築する医学タスクを分類します。', 5),
  ('medical-v1', 'clinical_task', 'choose_next_test', '次の検査を選ぶ', 'Choose Next Test', '次の検査を選ぶ医学タスクを分類します。', 6),
  ('medical-v1', 'clinical_task', 'choose_management', '対応を選ぶ', 'Choose Management', '対応を選ぶ医学タスクを分類します。', 7),
  ('medical-v1', 'clinical_task', 'assess_safety', '安全性を評価する', 'Assess Safety', '安全性を評価する医学タスクを分類します。', 8),
  ('medical-v1', 'exam_relevance', 'cbt', 'CBT', 'CBT', 'CBTとの関連性を分類します。', 1),
  ('medical-v1', 'exam_relevance', 'japanese_national_exam', '医師国家試験', 'Japanese National Medical Exam', '医師国家試験との関連性を分類します。', 2),
  ('medical-v1', 'exam_relevance', 'in_school_exam', '学内試験', 'In-school Exam', '学内試験との関連性を分類します。', 3),
  ('medical-v1', 'exam_relevance', 'usmle', 'USMLE', 'USMLE', 'USMLEとの関連性を分類します。', 4),
  ('medical-v1', 'exam_relevance', 'general_medicine', '医学一般', 'General Medicine', '医学一般との関連性を分類します。', 5);

alter table public.medical_taxonomy_terms enable row level security;
create policy medical_taxonomy_terms_select_active on public.medical_taxonomy_terms
  for select to authenticated using (is_active);
revoke all on table public.medical_taxonomy_terms from anon, authenticated;
grant select on table public.medical_taxonomy_terms to authenticated;
grant select, insert, update, delete on table public.medical_taxonomy_terms to service_role;

create table public.knowledge_item_taxonomy_assignments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  knowledge_item_id uuid not null references public.knowledge_items(id) on delete cascade,
  taxonomy_term_id uuid not null references public.medical_taxonomy_terms(id) on delete restrict,
  dimension public.medical_taxonomy_dimension not null,
  assignment_role public.medical_taxonomy_assignment_role not null,
  assignment_source public.medical_taxonomy_assignment_source not null,
  review_status public.medical_taxonomy_review_status not null,
  confidence numeric(4,3) check (confidence between 0 and 1),
  classifier_version text check (classifier_version is null or classifier_version ~ '^[A-Za-z0-9._:-]{1,120}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (knowledge_item_id, taxonomy_term_id)
);

create unique index knowledge_item_taxonomy_effective_primary_unique
  on public.knowledge_item_taxonomy_assignments(knowledge_item_id, dimension)
  where assignment_role = 'primary' and review_status <> 'rejected'
    and dimension in ('discipline', 'organ_system', 'knowledge_kind', 'clinical_task');
create index knowledge_item_taxonomy_user_item_idx
  on public.knowledge_item_taxonomy_assignments(user_id, knowledge_item_id);
create index knowledge_item_taxonomy_term_status_idx
  on public.knowledge_item_taxonomy_assignments(taxonomy_term_id, review_status);

create or replace function public.validate_medical_taxonomy_assignment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_dimension public.medical_taxonomy_dimension;
begin
  if tg_op = 'UPDATE' and (new.user_id <> old.user_id or new.knowledge_item_id <> old.knowledge_item_id) then
    raise exception 'Taxonomy assignment ownership is immutable';
  end if;
  if not exists (
    select 1 from public.knowledge_items ki
    join public.courses c on c.id = ki.course_id
    where ki.id = new.knowledge_item_id and c.user_id = new.user_id and c.learning_mode = 'medicine'
  ) then raise exception 'Medical Knowledge Item not found'; end if;
  select mt.dimension into v_dimension from public.medical_taxonomy_terms mt
  where mt.id = new.taxonomy_term_id and mt.taxonomy_version = 'medical-v1' and mt.is_active;
  if v_dimension is null then raise exception 'Active taxonomy term not found'; end if;
  new.dimension := v_dimension;
  if v_dimension in ('discipline', 'knowledge_kind', 'clinical_task') and new.assignment_role <> 'primary' then
    raise exception 'This taxonomy dimension requires a primary assignment';
  end if;
  if v_dimension = 'exam_relevance' and new.assignment_role <> 'secondary' then
    raise exception 'Exam relevance assignments must be secondary';
  end if;
  return new;
end;
$$;

create trigger knowledge_item_taxonomy_assignments_validate
before insert or update on public.knowledge_item_taxonomy_assignments
for each row execute function public.validate_medical_taxonomy_assignment();
create trigger knowledge_item_taxonomy_assignments_set_updated_at
before update on public.knowledge_item_taxonomy_assignments
for each row execute function public.set_updated_at();

alter table public.knowledge_item_taxonomy_assignments enable row level security;
create policy knowledge_item_taxonomy_assignments_select_own
  on public.knowledge_item_taxonomy_assignments for select to authenticated
  using (user_id = (select auth.uid()) and public.owns_knowledge_item(knowledge_item_id));
revoke all on table public.knowledge_item_taxonomy_assignments from anon, authenticated;
grant select on table public.knowledge_item_taxonomy_assignments to authenticated;

create or replace function public.upsert_own_medical_taxonomy_assignment(
  p_knowledge_item_id uuid,
  p_taxonomy_term_id uuid,
  p_assignment_role public.medical_taxonomy_assignment_role,
  p_replace_primary boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_dimension public.medical_taxonomy_dimension;
  v_id uuid;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if not public.owns_knowledge_item(p_knowledge_item_id) then raise exception 'Knowledge Item not found'; end if;
  if not exists (
    select 1 from public.knowledge_items ki join public.courses c on c.id = ki.course_id
    where ki.id = p_knowledge_item_id and c.user_id = v_user_id and c.learning_mode = 'medicine'
  ) then raise exception 'Medical Knowledge Item not found'; end if;
  select dimension into v_dimension from public.medical_taxonomy_terms
  where id = p_taxonomy_term_id and taxonomy_version = 'medical-v1' and is_active;
  if v_dimension is null then raise exception 'Active taxonomy term not found'; end if;
  if p_assignment_role = 'primary' and p_replace_primary then
    delete from public.knowledge_item_taxonomy_assignments
    where user_id = v_user_id and knowledge_item_id = p_knowledge_item_id
      and dimension = v_dimension and assignment_role = 'primary'
      and review_status <> 'rejected' and taxonomy_term_id <> p_taxonomy_term_id;
  end if;
  insert into public.knowledge_item_taxonomy_assignments (
    user_id, knowledge_item_id, taxonomy_term_id, dimension, assignment_role,
    assignment_source, review_status, confidence, classifier_version
  ) values (
    v_user_id, p_knowledge_item_id, p_taxonomy_term_id, v_dimension, p_assignment_role,
    'user', 'confirmed', 1, 'user:manual-v1'
  ) on conflict (knowledge_item_id, taxonomy_term_id) do update set
    assignment_role = excluded.assignment_role,
    assignment_source = 'user', review_status = 'confirmed', confidence = 1,
    classifier_version = 'user:manual-v1'
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.review_own_medical_taxonomy_assignment(
  p_assignment_id uuid,
  p_review_status public.medical_taxonomy_review_status
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare v_user_id uuid := auth.uid(); v_id uuid;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_review_status not in ('confirmed', 'rejected') then raise exception 'Review status is invalid'; end if;
  update public.knowledge_item_taxonomy_assignments set review_status = p_review_status
  where id = p_assignment_id and user_id = v_user_id and public.owns_knowledge_item(knowledge_item_id)
  returning id into v_id;
  if v_id is null then raise exception 'Taxonomy assignment not found'; end if;
  return v_id;
end;
$$;

create or replace function public.delete_own_medical_taxonomy_assignment(p_assignment_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare v_user_id uuid := auth.uid(); v_id uuid;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  delete from public.knowledge_item_taxonomy_assignments
  where id = p_assignment_id and user_id = v_user_id and public.owns_knowledge_item(knowledge_item_id)
  returning id into v_id;
  if v_id is null then raise exception 'Taxonomy assignment not found'; end if;
  return v_id;
end;
$$;

create or replace function public.backfill_own_medical_taxonomy_assignments()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_user_id uuid := auth.uid(); v_inserted integer := 0;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user_id::text || ':medical-taxonomy:medical-v1', 0));
  with candidates as (
    select ki.id as knowledge_item_id,
      case ki.category::text
        when 'definition' then 'definition'
        when 'mechanism' then 'mechanism_pathophysiology'
        when 'cause' then 'etiology_risk_factor'
        when 'number' then 'numeric_threshold'
      end as code,
      case when ki.category::text in ('definition', 'mechanism') then 'confirmed'::public.medical_taxonomy_review_status
           else 'suggested'::public.medical_taxonomy_review_status end as review_status,
      case ki.category::text when 'definition' then 1.0 when 'mechanism' then 1.0 when 'cause' then 0.75 else 0.65 end as confidence
    from public.knowledge_items ki
    join public.courses c on c.id = ki.course_id
    where c.user_id = v_user_id and c.learning_mode = 'medicine'
      and ki.category::text in ('definition', 'mechanism', 'cause', 'number')
  ), inserted as (
    insert into public.knowledge_item_taxonomy_assignments (
      user_id, knowledge_item_id, taxonomy_term_id, dimension, assignment_role,
      assignment_source, review_status, confidence, classifier_version
    )
    select v_user_id, c.knowledge_item_id, mt.id, 'knowledge_kind', 'primary',
      'deterministic_backfill', c.review_status, c.confidence, 'deterministic:legacy-category-v1'
    from candidates c
    join public.medical_taxonomy_terms mt on mt.taxonomy_version = 'medical-v1'
      and mt.dimension = 'knowledge_kind' and mt.code = c.code and mt.is_active
    where not exists (
      select 1 from public.knowledge_item_taxonomy_assignments a
      where a.knowledge_item_id = c.knowledge_item_id and a.dimension = 'knowledge_kind'
    )
    on conflict (knowledge_item_id, taxonomy_term_id) do nothing
    returning 1
  ) select count(*) into v_inserted from inserted;
  return pg_catalog.jsonb_build_object('taxonomyVersion', 'medical-v1', 'insertedCount', v_inserted);
end;
$$;

create or replace function public.assign_own_sample_medical_taxonomy(
  p_knowledge_item_id uuid,
  p_dimension public.medical_taxonomy_dimension,
  p_code text,
  p_assignment_role public.medical_taxonomy_assignment_role
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare v_user_id uuid := auth.uid(); v_term_id uuid; v_id uuid;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if not exists (
    select 1 from public.knowledge_items ki join public.courses c on c.id = ki.course_id
    where ki.id = p_knowledge_item_id and c.user_id = v_user_id and c.sample_version = 1 and c.learning_mode = 'medicine'
  ) then raise exception 'Sample Knowledge Item not found'; end if;
  select id into v_term_id from public.medical_taxonomy_terms
  where taxonomy_version = 'medical-v1' and dimension = p_dimension and code = p_code and is_active;
  if v_term_id is null then raise exception 'Active taxonomy term not found'; end if;
  if p_assignment_role = 'primary' then
    delete from public.knowledge_item_taxonomy_assignments
    where user_id = v_user_id and knowledge_item_id = p_knowledge_item_id
      and dimension = p_dimension and assignment_role = 'primary'
      and review_status <> 'rejected' and taxonomy_term_id <> v_term_id;
  end if;
  insert into public.knowledge_item_taxonomy_assignments (
    user_id, knowledge_item_id, taxonomy_term_id, dimension, assignment_role,
    assignment_source, review_status, confidence, classifier_version
  ) values (
    v_user_id, p_knowledge_item_id, v_term_id, p_dimension, p_assignment_role,
    'sample_template', 'confirmed', 1, 'sample:circulatory-v1'
  ) on conflict (knowledge_item_id, taxonomy_term_id) do update set
    assignment_role = excluded.assignment_role, assignment_source = 'sample_template',
    review_status = 'confirmed', confidence = 1, classifier_version = 'sample:circulatory-v1'
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.get_own_medical_taxonomy_summary(p_course_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v_user_id uuid := auth.uid(); v_result jsonb;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if not public.owns_course(p_course_id) then raise exception 'Course not found'; end if;
  select pg_catalog.jsonb_build_object(
    'classifiedCount', count(distinct ki.id) filter (where a.id is not null and a.review_status <> 'rejected'),
    'unclassifiedCount', count(distinct ki.id) filter (where a.id is null),
    'suggestedPendingCount', count(distinct a.id) filter (where a.review_status = 'suggested'),
    'organSystemCounts', coalesce((select pg_catalog.jsonb_object_agg(x.code, x.count) from (
      select mt.code, count(distinct a2.knowledge_item_id) from public.knowledge_item_taxonomy_assignments a2
      join public.medical_taxonomy_terms mt on mt.id = a2.taxonomy_term_id
      join public.knowledge_items ki2 on ki2.id = a2.knowledge_item_id
      where ki2.course_id = p_course_id and a2.user_id = v_user_id and a2.review_status <> 'rejected' and mt.dimension = 'organ_system'
      group by mt.code
    ) x), '{}'::jsonb),
    'knowledgeKindCounts', coalesce((select pg_catalog.jsonb_object_agg(x.code, x.count) from (
      select mt.code, count(distinct a3.knowledge_item_id) from public.knowledge_item_taxonomy_assignments a3
      join public.medical_taxonomy_terms mt on mt.id = a3.taxonomy_term_id
      join public.knowledge_items ki3 on ki3.id = a3.knowledge_item_id
      where ki3.course_id = p_course_id and a3.user_id = v_user_id and a3.review_status <> 'rejected' and mt.dimension = 'knowledge_kind'
      group by mt.code
    ) x), '{}'::jsonb)
  ) into v_result
  from public.knowledge_items ki
  left join public.knowledge_item_taxonomy_assignments a on a.knowledge_item_id = ki.id and a.user_id = v_user_id and a.review_status <> 'rejected'
  where ki.course_id = p_course_id and ki.status <> 'deleted';
  return v_result;
end;
$$;

alter type public.product_event_name add value if not exists 'medical_taxonomy_viewed';
alter type public.product_event_name add value if not exists 'medical_taxonomy_assignment_added';
alter type public.product_event_name add value if not exists 'medical_taxonomy_assignment_confirmed';
alter type public.product_event_name add value if not exists 'medical_taxonomy_assignment_rejected';
alter type public.product_event_name add value if not exists 'medical_taxonomy_filter_applied';

create or replace function public.product_event_property_is_allowed(
  p_event_name public.product_event_name,
  p_key text
)
returns boolean
language sql
immutable
strict
set search_path = ''
as $$
  select case p_event_name::text
    when 'medical_taxonomy_viewed' then p_key in ('taxonomy_version')
    when 'medical_taxonomy_assignment_added' then p_key in ('taxonomy_version', 'dimension', 'term_code', 'assignment_source', 'review_status')
    when 'medical_taxonomy_assignment_confirmed' then p_key in ('taxonomy_version', 'dimension', 'term_code', 'assignment_source', 'review_status')
    when 'medical_taxonomy_assignment_rejected' then p_key in ('taxonomy_version', 'dimension', 'term_code', 'assignment_source', 'review_status')
    when 'medical_taxonomy_filter_applied' then p_key in ('taxonomy_version', 'dimension', 'term_code', 'review_status', 'filter_count')
    when 'dashboard_viewed' then p_key in ('device_class')
    when 'dashboard_course_selected' then false
    when 'quality_review_opened' then p_key in ('grounding_status')
    when 'recent_session_opened' then false
    when 'course_created' then p_key in ('exam_type', 'profile_version')
    when 'study_profile_created' then p_key in ('exam_type', 'profile_version')
    when 'study_profile_updated' then p_key in ('exam_type', 'profile_version')
    when 'document_upload_started' then p_key in ('count')
    when 'document_upload_completed' then p_key in ('count', 'duration_ms')
    when 'document_processing_completed' then p_key in ('duration_ms', 'count')
    when 'document_processing_failed' then p_key in ('error_category')
    when 'document_ocr_required' then false
    when 'learning_objects_generated' then p_key in ('generation_count', 'provider_id', 'model_id', 'prompt_version')
    when 'learning_object_approved' then p_key in ('question_type', 'grounding_status')
    when 'learning_object_edited' then p_key in ('question_type')
    when 'learning_object_rejected' then p_key in ('question_type', 'reason_code')
    when 'grounding_recheck_requested' then false
    when 'grounding_recheck_completed' then p_key in ('grounding_status', 'duration_ms')
    when 'study_prescription_viewed' then p_key in ('plan_status', 'estimated_minutes', 'queue_type')
    when 'study_prescription_started' then p_key in ('plan_status', 'estimated_minutes', 'reused')
    when 'study_prescription_regenerated' then p_key in ('plan_status', 'estimated_minutes')
    when 'study_prescription_completed' then p_key in ('plan_status', 'actual_minutes', 'completion_rate')
    when 'study_session_started' then p_key in ('queue_type', 'estimated_minutes')
    when 'study_session_resumed' then false
    when 'study_session_completed' then p_key in ('actual_minutes', 'completion_rate', 'recall_count')
    when 'recall_attempt_completed' then p_key in ('question_type', 'duration_ms', 'queue_type')
    when 'quality_feedback_submitted' then p_key in ('feedback_type', 'question_type', 'grounding_status')
    when 'quality_feedback_removed' then p_key in ('feedback_type', 'question_type')
    when 'activation_milestone_reached' then p_key in ('milestone')
    when 'user_activated' then p_key in ('milestone')
    when 'onboarding_started' then p_key in ('onboarding_version')
    when 'onboarding_path_selected' then p_key in ('onboarding_version', 'selected_path')
    when 'onboarding_step_viewed' then p_key in ('onboarding_version', 'step')
    when 'onboarding_step_completed' then p_key in ('onboarding_version', 'step', 'duration_ms')
    when 'onboarding_resumed' then p_key in ('onboarding_version', 'step')
    when 'onboarding_dismissed' then p_key in ('onboarding_version', 'step')
    when 'sample_course_created' then p_key in ('sample_version')
    when 'onboarding_completed' then p_key in ('onboarding_version', 'completed_milestone_count')
    else false
  end;
$$;

revoke all on function public.validate_medical_taxonomy_assignment() from public;
revoke all on function public.upsert_own_medical_taxonomy_assignment(uuid, uuid, public.medical_taxonomy_assignment_role, boolean) from public, anon;
revoke all on function public.review_own_medical_taxonomy_assignment(uuid, public.medical_taxonomy_review_status) from public, anon;
revoke all on function public.delete_own_medical_taxonomy_assignment(uuid) from public, anon;
revoke all on function public.backfill_own_medical_taxonomy_assignments() from public, anon;
revoke all on function public.assign_own_sample_medical_taxonomy(uuid, public.medical_taxonomy_dimension, text, public.medical_taxonomy_assignment_role) from public, anon;
revoke all on function public.get_own_medical_taxonomy_summary(uuid) from public, anon;
grant execute on function public.upsert_own_medical_taxonomy_assignment(uuid, uuid, public.medical_taxonomy_assignment_role, boolean) to authenticated;
grant execute on function public.review_own_medical_taxonomy_assignment(uuid, public.medical_taxonomy_review_status) to authenticated;
grant execute on function public.delete_own_medical_taxonomy_assignment(uuid) to authenticated;
grant execute on function public.backfill_own_medical_taxonomy_assignments() to authenticated;
grant execute on function public.assign_own_sample_medical_taxonomy(uuid, public.medical_taxonomy_dimension, text, public.medical_taxonomy_assignment_role) to authenticated;
grant execute on function public.get_own_medical_taxonomy_summary(uuid) to authenticated;
