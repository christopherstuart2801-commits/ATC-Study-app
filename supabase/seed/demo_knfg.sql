-- Link the two demo Auth users to KNFG. Run this in the SQL editor after both
-- users exist. It does not create a password and it does not store one.
--
-- Create the users in Authentication with these emails and the station's own
-- demo passwords. Suggested emails:
--   demo.harris@users.vector.invalid
--   cs@users.vector.invalid
-- Public sign-up should stay off, so nobody else can take these addresses.

do $$
begin
  if not exists (
    select 1 from auth.users where lower(email) = 'demo.harris@users.vector.invalid'
  ) then
    raise warning 'No Auth user demo.harris@users.vector.invalid yet. Station admin profile was not inserted.';
  end if;
  if not exists (
    select 1 from auth.users where lower(email) = 'cs@users.vector.invalid'
  ) then
    raise warning 'No Auth user cs@users.vector.invalid yet. Student profile was not inserted.';
  end if;
end $$;

insert into public.profiles (id, username, display_name, facility_id, crew_id, role)
select u.id, 'demo.harris', 'MSgt Harris (Demo)', 'KNFG', c.id, 'station_admin'
from auth.users u
join public.facility_crews c on c.facility_id = 'KNFG' and c.name = 'Crew 1'
where lower(u.email) = 'demo.harris@users.vector.invalid'
on conflict (id) do update
set username = excluded.username,
    display_name = excluded.display_name,
    facility_id = excluded.facility_id,
    crew_id = excluded.crew_id,
    role = excluded.role;

insert into public.profiles (id, username, display_name, facility_id, crew_id, role)
select u.id, 'cs', 'Cpl Stuart (Demo)', 'KNFG', c.id, 'student'
from auth.users u
join public.facility_crews c on c.facility_id = 'KNFG' and c.name = 'Crew 1'
where lower(u.email) = 'cs@users.vector.invalid'
on conflict (id) do update
set username = excluded.username,
    display_name = excluded.display_name,
    facility_id = excluded.facility_id,
    crew_id = excluded.crew_id,
    role = excluded.role;

insert into public.user_positions (profile_id, position_id, facility_id, status, training_start_date, qualification_date)
select p.id, pos.id, 'KNFG', v.status, v.started, v.qualified
from public.profiles p
join (
  values
    ('demo.harris', 'cd', 'qualified', date '2023-06-01', date '2023-11-17'),
    ('demo.harris', 'gnd', 'qualified', date '2023-12-04', date '2024-05-22'),
    ('demo.harris', 'lcl', 'qualified', date '2024-06-03', date '2025-01-16'),
    ('demo.harris', 'rfd', 'in training', date '2026-08-11', null),
    ('demo.harris', 'fin', 'not started', null, null),
    ('demo.harris', 'arr', 'not started', null, null),
    ('cs', 'cd', 'qualified', date '2026-03-02', date '2026-06-19'),
    ('cs', 'gnd', 'in training', date '2026-07-06', null),
    ('cs', 'lcl', 'not started', null, null),
    ('cs', 'rfd', 'not started', null, null),
    ('cs', 'fin', 'not started', null, null),
    ('cs', 'arr', 'not started', null, null)
) as v(username, code, status, started, qualified)
  on v.username = p.username
join public.positions pos on pos.facility_id = 'KNFG' and pos.code = v.code
on conflict (profile_id, position_id) do update
set status = excluded.status,
    training_start_date = excluded.training_start_date,
    qualification_date = excluded.qualification_date;

insert into public.monthly_currency (profile_id, facility_id, position_code, month, hours)
select p.id, 'KNFG', v.position_code, v.month, v.hours
from public.profiles p
join (
  values
    ('demo.harris', 'cd', date '2026-10-01', 4.00),
    ('demo.harris', 'gnd', date '2026-10-01', 3.50),
    ('demo.harris', 'lcl', date '2026-10-01', 26.00),
    ('demo.harris', 'rfd', date '2026-10-01', 6.00),
    ('demo.harris', 'cd', date '2026-11-01', 3.00),
    ('demo.harris', 'gnd', date '2026-11-01', 2.00),
    ('demo.harris', 'lcl', date '2026-11-01', 22.50),
    ('demo.harris', 'rfd', date '2026-11-01', 9.00),
    ('demo.harris', 'lcl', date '2026-12-01', 2.50),
    ('cs', 'cd', date '2026-09-01', 21.50),
    ('cs', 'gnd', date '2026-09-01', 8.00),
    ('cs', 'cd', date '2026-10-01', 16.00),
    ('cs', 'gnd', date '2026-10-01', 12.50),
    ('cs', 'cd', date '2026-11-01', 14.00),
    ('cs', 'gnd', date '2026-11-01', 10.00)
) as v(username, position_code, month, hours)
  on v.username = p.username
on conflict (profile_id, facility_id, position_code, month) do update
set hours = excluded.hours;
