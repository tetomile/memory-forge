-- Phase 6 P1-05: immutable, minimal generation-version snapshots.
-- Historical v1 provenance remains valid; new server-generated rows use v2.

alter table public.learning_objects
  drop constraint learning_objects_generation_provenance_shape,
  add constraint learning_objects_generation_provenance_shape check (
    jsonb_typeof(generation_provenance) = 'object'
    and (
      (
        generation_provenance->>'schemaVersion' = 'generation-provenance-v1'
        and char_length(coalesce(generation_provenance->>'providerId', '')) between 1 and 80
        and char_length(coalesce(generation_provenance->>'modelId', '')) between 1 and 120
        and char_length(coalesce(generation_provenance->>'promptVersion', '')) between 1 and 80
        and (generation_provenance->'routerVersion' = 'null'::jsonb
          or jsonb_typeof(generation_provenance->'routerVersion') = 'string')
        and (generation_provenance->'routeDecisionId' = 'null'::jsonb
          or jsonb_typeof(generation_provenance->'routeDecisionId') = 'string')
        and generation_provenance - array[
          'schemaVersion', 'providerId', 'modelId', 'promptVersion', 'routerVersion', 'routeDecisionId'
        ]::text[] = '{}'::jsonb
      )
      or (
        generation_provenance->>'schemaVersion' = 'generation-provenance-v2'
        and char_length(coalesce(generation_provenance->>'provider', '')) between 1 and 80
        and char_length(coalesce(generation_provenance->>'model', '')) between 1 and 120
        and (generation_provenance->>'promptKey', generation_provenance->>'promptVersion',
          generation_provenance->>'promptTemplateHash', generation_provenance->>'learningObjectSchemaVersion') in (
          ('atomic-qa-v1', 'atomic-qa-v1', 'sha256:76d02d751e76b7c0ef37aa384827562a145ece2f78be0a13cc9dda936ff073ff', 'learning-object-v1'),
          ('cloze-v1', 'cloze-v1', 'sha256:ee85442fbf58e1ab87128888d6ea08e8e60ad7412ffcb0006868394269fe7f1a', 'learning-object-v1'),
          ('cause-effect-v1', 'cause-effect-v1', 'sha256:87fa118f76690107eb7adf5e62b7504a2326ba271cecc010bb6ec6944d40b7f2', 'cause-effect-v1'),
          ('compare-contrast-v1', 'compare-contrast-v1', 'sha256:fa80b4ba03f86217cfc0b039cbccb583cfb5a16090b59006af5f3f7544617f59', 'compare-contrast-v1')
        )
        and (generation_provenance->'routerVersion' = 'null'::jsonb
          or jsonb_typeof(generation_provenance->'routerVersion') = 'string')
        and (generation_provenance->'taxonomyVersion' = 'null'::jsonb
          or jsonb_typeof(generation_provenance->'taxonomyVersion') = 'string')
        and generation_provenance->>'groundingVersion' ~ '^(0|[1-9][0-9]*)$'
        and generation_provenance->>'generationStatus' = 'completed'
        and (generation_provenance->'routeDecisionId' = 'null'::jsonb
          or jsonb_typeof(generation_provenance->'routeDecisionId') = 'string')
        and generation_provenance - array[
          'schemaVersion', 'provider', 'model', 'promptKey', 'promptVersion',
          'promptTemplateHash', 'routerVersion', 'taxonomyVersion',
          'learningObjectSchemaVersion', 'groundingVersion', 'generationStatus', 'routeDecisionId'
        ]::text[] = '{}'::jsonb
      )
    )
  );

create or replace function public.protect_generation_provenance_snapshot()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.generation_provenance is distinct from new.generation_provenance then
    raise exception 'Generation provenance is immutable once a Learning Object is saved'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger protect_generation_provenance_snapshot_trigger
before update of generation_provenance on public.learning_objects
for each row execute function public.protect_generation_provenance_snapshot();

revoke all on function public.protect_generation_provenance_snapshot() from public, anon, authenticated;
