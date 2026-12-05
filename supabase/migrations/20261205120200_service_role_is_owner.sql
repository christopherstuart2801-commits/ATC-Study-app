-- guard_profile calls app_private.is_owner() while the join function inserts
-- a profile as service_role. This grant is already on the live project.
-- GRANT of an existing privilege is a no-op, so applying this file again is safe.

grant execute on function app_private.is_owner() to service_role;
