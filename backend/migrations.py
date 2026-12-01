"""Initialize the isolated synthetic demo database."""
import hashlib
import hmac
import os

from dotenv import load_dotenv
from psycopg2 import sql

from db import get_db_cursor

DDL = """
CREATE SCHEMA IF NOT EXISTS pramana_demo;
CREATE TABLE IF NOT EXISTS pramana_demo.users (
    id SERIAL PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    full_name TEXT NOT NULL,
    badge_number TEXT NOT NULL,
    role TEXT NOT NULL,
    district TEXT,
    station TEXT,
    enabled BOOLEAN NOT NULL DEFAULT TRUE
);
ALTER TABLE pramana_demo.users ADD COLUMN IF NOT EXISTS guest_expires_at TIMESTAMPTZ;
ALTER TABLE pramana_demo.users ADD COLUMN IF NOT EXISTS scope_districts TEXT[];
ALTER TABLE pramana_demo.users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE pramana_demo.users ADD CONSTRAINT users_role_check
    CHECK (role IN ('Field Officer', 'Inspector', 'Superintendent', 'SCRB Analyst', 'DGP'));
CREATE INDEX IF NOT EXISTS guest_expiry ON pramana_demo.users (guest_expires_at)
    WHERE guest_expires_at IS NOT NULL;
DROP FUNCTION IF EXISTS pramana_demo.create_demo_guest(text);
CREATE OR REPLACE FUNCTION pramana_demo.create_demo_guest(guest_key text, demo_role text)
RETURNS SETOF pramana_demo.users
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
    INSERT INTO pramana_demo.users (
        username, password_hash, full_name, badge_number, role, district, station, scope_districts, guest_expires_at
    )
    SELECT 'guest_' || guest_key, '!', 'Demo ' || lower(profile.role), 'DEMO-GUEST',
           profile.role, profile.district, profile.station, profile.scope_districts,
           NOW() + INTERVAL '1 hour'
    FROM (VALUES
        ('field-officer', 'Field Officer', 'Bengaluru', 'Adugodi PS', NULL::text[]),
        ('inspector', 'Inspector', 'Bengaluru', NULL, NULL::text[]),
        ('superintendent', 'Superintendent', NULL, NULL, ARRAY['Bengaluru', 'Mysuru']),
        ('dgp', 'DGP', NULL, NULL, NULL::text[])
    ) AS profile (choice, role, district, station, scope_districts)
    WHERE profile.choice = demo_role
    RETURNING *;
$$;
REVOKE ALL ON FUNCTION pramana_demo.create_demo_guest(text, text) FROM PUBLIC;
CREATE TABLE IF NOT EXISTS pramana_demo.login_sessions (
    token_id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES pramana_demo.users ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS login_sessions_expiry ON pramana_demo.login_sessions (expires_at);
CREATE TABLE IF NOT EXISTS pramana_demo.sessions (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES pramana_demo.users ON DELETE CASCADE,
    title TEXT NOT NULL,
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (id, user_id)
);
CREATE INDEX IF NOT EXISTS sessions_owner_updated ON pramana_demo.sessions (user_id, updated_at DESC);
CREATE TABLE IF NOT EXISTS pramana_demo.messages (
    id SERIAL PRIMARY KEY,
    session_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    query TEXT NOT NULL,
    answer_english TEXT NOT NULL,
    answer_translated TEXT NOT NULL,
    language TEXT NOT NULL,
    intent TEXT NOT NULL,
    confidence FLOAT NOT NULL,
    feedback SMALLINT CHECK (feedback IN (-1, 1)),
    citations JSONB NOT NULL DEFAULT '[]',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (session_id, user_id) REFERENCES pramana_demo.sessions (id, user_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS messages_session_order ON pramana_demo.messages (session_id, created_at, id);
ALTER TABLE pramana_demo.messages
    ADD COLUMN IF NOT EXISTS result_data JSONB,
    ADD COLUMN IF NOT EXISTS evidence_status TEXT,
    ADD COLUMN IF NOT EXISTS audit_trail JSONB;
CREATE TABLE IF NOT EXISTS pramana_demo.activity_log (
    id SERIAL PRIMARY KEY,
    user_id INTEGER REFERENCES pramana_demo.users ON DELETE SET NULL,
    request_id TEXT NOT NULL,
    action TEXT NOT NULL,
    endpoint TEXT NOT NULL,
    actor_username TEXT NOT NULL,
    actor_full_name TEXT NOT NULL,
    actor_role TEXT NOT NULL,
    actor_badge_number TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE pramana_demo.activity_log
    ADD COLUMN IF NOT EXISTS actor_username TEXT,
    ADD COLUMN IF NOT EXISTS actor_full_name TEXT,
    ADD COLUMN IF NOT EXISTS actor_role TEXT,
    ADD COLUMN IF NOT EXISTS actor_badge_number TEXT;
UPDATE pramana_demo.activity_log a
SET actor_username = u.username, actor_full_name = u.full_name, actor_role = u.role, actor_badge_number = u.badge_number
FROM pramana_demo.users u WHERE a.user_id = u.id AND a.actor_role IS NULL;
ALTER TABLE pramana_demo.activity_log
    ALTER COLUMN actor_username SET NOT NULL,
    ALTER COLUMN actor_full_name SET NOT NULL,
    ALTER COLUMN actor_role SET NOT NULL,
    ALTER COLUMN actor_badge_number SET NOT NULL,
    ALTER COLUMN user_id DROP NOT NULL;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint
               WHERE conrelid = 'pramana_demo.activity_log'::regclass
                 AND conname = 'activity_log_user_id_fkey' AND confdeltype <> 'n') THEN
        ALTER TABLE pramana_demo.activity_log DROP CONSTRAINT activity_log_user_id_fkey;
        ALTER TABLE pramana_demo.activity_log ADD CONSTRAINT activity_log_user_id_fkey
            FOREIGN KEY (user_id) REFERENCES pramana_demo.users ON DELETE SET NULL;
    END IF;
END $$;
CREATE INDEX IF NOT EXISTS activity_by_user ON pramana_demo.activity_log (user_id, created_at DESC);
DROP VIEW IF EXISTS pramana_demo.case_catalog;
DROP TABLE IF EXISTS pramana_demo.demo_cases;
CREATE TABLE IF NOT EXISTS pramana_demo.historical_fir_counts (
    reporting_area TEXT NOT NULL CHECK (reporting_area <> ''),
    fir_year SMALLINT NOT NULL CHECK (fir_year BETWEEN 1900 AND 2100),
    report_count INTEGER NOT NULL CHECK (report_count > 0),
    PRIMARY KEY (reporting_area, fir_year)
);
CREATE TABLE IF NOT EXISTS pramana_demo.historical_crime_groups (
    crime_group TEXT PRIMARY KEY CHECK (crime_group <> '')
);
CREATE TABLE IF NOT EXISTS pramana_demo.historical_crime_counts (
    reporting_area TEXT NOT NULL,
    fir_year SMALLINT NOT NULL,
    crime_group TEXT NOT NULL REFERENCES pramana_demo.historical_crime_groups,
    report_count INTEGER NOT NULL CHECK (report_count >= 10),
    PRIMARY KEY (reporting_area, fir_year, crime_group),
    FOREIGN KEY (reporting_area, fir_year)
        REFERENCES pramana_demo.historical_fir_counts (reporting_area, fir_year) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS pramana_demo.historical_crime_hotspots (
    reporting_area TEXT NOT NULL,
    fir_year SMALLINT NOT NULL,
    crime_group TEXT NOT NULL,
    latitude DOUBLE PRECISION NOT NULL,
    longitude DOUBLE PRECISION NOT NULL,
    report_count INTEGER NOT NULL CHECK (report_count >= 10),
    PRIMARY KEY (reporting_area, fir_year, crime_group, latitude, longitude),
    FOREIGN KEY (reporting_area, fir_year)
        REFERENCES pramana_demo.historical_fir_counts (reporting_area, fir_year) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS historical_hotspot_filters
    ON pramana_demo.historical_crime_hotspots (crime_group, fir_year, reporting_area);
"""

DEMO_USERS = (
    ("demo_officer", "Demo field officer", "DEMO-FO", "Field Officer", "Bengaluru", "Adugodi PS", "PRAMANA_DEMO_OFFICER_PASSWORD"),
    ("demo_inspector", "Demo inspector", "DEMO-IN", "Inspector", "Bengaluru", None, "PRAMANA_DEMO_INSPECTOR_PASSWORD"),
    ("demo_analyst", "Demo analyst", "DEMO-AN", "SCRB Analyst", None, None, "PRAMANA_DEMO_ANALYST_PASSWORD"),
    ("demo_dgp", "Demo DGP", "DEMO-DGP", "DGP", None, None, "PRAMANA_DEMO_DGP_PASSWORD"),
)


def hash_password(password):
    salt = os.urandom(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 600_000)
    return f"{salt.hex()}:{digest.hex()}"


def verify_password(password, stored):
    try:
        salt, expected = stored.split(":")
        actual = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), 600_000)
        return hmac.compare_digest(actual.hex(), expected)
    except (AttributeError, ValueError):
        return False


def run():
    load_dotenv()
    reader = os.environ["PRAMANA_DEMO_READER_ROLE"]
    writer = os.environ["PRAMANA_DEMO_WRITER_ROLE"]
    if reader == writer:
        raise ValueError("Use different database roles for the reader and writer")
    with get_db_cursor(commit=True, migrator=True) as cursor:
        cursor.execute(DDL)
        for username, name, badge, role, district, station, variable in DEMO_USERS:
            password = os.environ.get(variable)
            if not password:
                continue
            if len(password) < 12:
                raise ValueError(f"{variable} must be at least 12 characters")
            cursor.execute("""
                INSERT INTO users (username, password_hash, full_name, badge_number, role, district, station)
                VALUES (%s, %s, %s, %s, %s, %s, %s) ON CONFLICT (username) DO NOTHING
            """, (username, hash_password(password), name, badge, role, district, station))
        reader_role, writer_role = sql.Identifier(reader), sql.Identifier(writer)
        cursor.execute(sql.SQL("REVOKE ALL ON SCHEMA pramana_demo FROM PUBLIC"))
        cursor.execute(sql.SQL("GRANT USAGE ON SCHEMA pramana_demo TO {}, {}").format(reader_role, writer_role))
        cursor.execute(sql.SQL(
            "GRANT SELECT ON pramana_demo.historical_fir_counts, pramana_demo.historical_crime_groups, "
            "pramana_demo.historical_crime_counts, pramana_demo.historical_crime_hotspots TO {}"
        ).format(reader_role))
        cursor.execute(sql.SQL("GRANT SELECT ON pramana_demo.users TO {}").format(writer_role))
        cursor.execute(sql.SQL("GRANT EXECUTE ON FUNCTION pramana_demo.create_demo_guest(text, text) TO {}").format(writer_role))
        cursor.execute(sql.SQL(
            "GRANT SELECT, INSERT, UPDATE, DELETE ON pramana_demo.sessions, pramana_demo.messages, "
            "pramana_demo.login_sessions TO {}"
        ).format(writer_role))
        cursor.execute(sql.SQL("GRANT SELECT, INSERT ON pramana_demo.activity_log TO {}").format(writer_role))
        cursor.execute(sql.SQL("GRANT USAGE ON ALL SEQUENCES IN SCHEMA pramana_demo TO {}").format(writer_role))


if __name__ == "__main__":
    run()
