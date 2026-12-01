-- Station shell for KNFG only. People are not inserted here. Auth users do not
-- exist until the project owner creates them, and this file has no password.
-- Run supabase/seed/demo_knfg.sql after those two Auth users exist.

insert into public.facilities (id, name, item_prefix, active)
values ('KNFG', 'MCAS Camp Pendleton', 'NFG', true);

insert into public.facility_crews (facility_id, name)
values ('KNFG', 'Crew 1'), ('KNFG', 'Crew 2');

insert into public.positions (facility_id, code, name, area, origin, state, verify_status)
values
  ('KNFG', 'cd', 'Clearance / Flight Data', 'Tower', 'catalog', 'approved', 'passed'),
  ('KNFG', 'gnd', 'Ground Control', 'Tower', 'catalog', 'approved', 'passed'),
  ('KNFG', 'lcl', 'Local Control', 'Tower', 'catalog', 'approved', 'passed'),
  ('KNFG', 'rfd', 'Radar Flight Data', 'Radar', 'catalog', 'approved', 'passed'),
  ('KNFG', 'fin', 'Radar Final', 'Radar', 'catalog', 'approved', 'passed'),
  ('KNFG', 'arr', 'Arrival', 'Radar', 'catalog', 'approved', 'passed');

insert into public.reference_pubs (id, title, scope, official_url)
values (
  'JO 7110.65',
  'Air Traffic Control',
  'universal',
  'https://www.faa.gov/air_traffic/publications/atpubs/atc_html/'
);
