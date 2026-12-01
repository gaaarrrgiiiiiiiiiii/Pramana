import os
from contextlib import closing, contextmanager

import psycopg2
from psycopg2.extras import RealDictCursor


def get_db_connection(*, reader=False, migrator=False):
    variable = (
        "PRAMANA_DEMO_READER_URL" if reader else
        "PRAMANA_DEMO_MIGRATION_URL" if migrator else
        "PRAMANA_DEMO_DATABASE_URL"
    )
    dsn = os.environ.get(variable)
    if not dsn:
        raise psycopg2.OperationalError(f"{variable} is not configured")
    connection = psycopg2.connect(
        dsn,
        connect_timeout=5,
        options="-c search_path=pramana_demo,pg_catalog -c statement_timeout=5000 -c lock_timeout=3000",
    )
    if reader:
        connection.set_session(readonly=True)
    return connection


@contextmanager
def get_db_cursor(commit=False, cursor_factory=RealDictCursor, *, reader=False, migrator=False):
    with closing(get_db_connection(reader=reader, migrator=migrator)) as connection:
        with connection:
            with connection.cursor(cursor_factory=cursor_factory) as cursor:
                yield cursor
            if not commit:
                connection.rollback()
