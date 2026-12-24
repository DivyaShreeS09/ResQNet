#!/bin/sh
# Creates the isolated test database and applies the same local role/auth shim.
set -e
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres -c "CREATE DATABASE resqnet_test OWNER $POSTGRES_USER"
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname resqnet_test -f /docker-entrypoint-initdb.d/01-local-roles.sql
