"""Create the two login roles in a fresh disposable test database."""
import os

import psycopg2
from psycopg2 import sql
from psycopg2.extensions import parse_dsn

if os.environ.get("PRAMANA_RUN_DB_TESTS") != "1":
    raise SystemExit("Use this script only with the disposable integration database.")

with psycopg2.connect(os.environ["PRAMANA_DEMO_MIGRATION_URL"]) as connection:
    with connection.cursor() as cursor:
        for variable in ("PRAMANA_DEMO_DATABASE_URL", "PRAMANA_DEMO_READER_URL"):
            dsn = parse_dsn(os.environ[variable])
            cursor.execute(
                sql.SQL("CREATE ROLE {} LOGIN PASSWORD %s").format(sql.Identifier(dsn["user"])),
                (dsn["password"],),
            )
