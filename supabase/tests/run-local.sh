#!/bin/sh
# Apply the migrations to a disposable local database and run the RLS checks.
# Does not contact the hosted project.
set -eu
root=$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)
db=vector_rls_test
sudo -u postgres psql -v ON_ERROR_STOP=1 -c "drop database if exists ${db};"
sudo -u postgres psql -v ON_ERROR_STOP=1 -c "create database ${db};"
sudo -u postgres psql -v ON_ERROR_STOP=1 -d "$db" -f "$root/supabase/tests/stub-auth.sql"
for file in "$root"/supabase/migrations/*.sql; do
  echo "apply $(basename "$file")"
  sudo -u postgres psql -v ON_ERROR_STOP=1 -d "$db" -f "$file"
done
sudo -u postgres psql -v ON_ERROR_STOP=1 -d "$db" -f "$root/supabase/tests/rls_smoke.sql"
echo "rls smoke passed"
