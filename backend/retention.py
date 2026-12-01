"""Run from a scheduler using the maintenance database identity."""
from dotenv import load_dotenv

from db import get_db_cursor


def run():
    load_dotenv()
    with get_db_cursor(commit=True, migrator=True) as cursor:
        cursor.execute("DELETE FROM login_sessions WHERE expires_at <= NOW()")
        cursor.execute("DELETE FROM users WHERE guest_expires_at < NOW() - INTERVAL '1 day'")
        cursor.execute("DELETE FROM activity_log WHERE created_at < NOW() - INTERVAL '90 days'")
        cursor.execute("DELETE FROM messages WHERE created_at < NOW() - INTERVAL '365 days'")
        cursor.execute("DELETE FROM sessions WHERE updated_at < NOW() - INTERVAL '365 days'")


if __name__ == "__main__":
    run()
