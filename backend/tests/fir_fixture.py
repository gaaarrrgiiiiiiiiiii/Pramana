"""Deterministic aggregate fixtures for a disposable integration database."""
from db import get_db_cursor


def seed_fir_fixture():
    area_rows = [("Bengaluru", 2024, 120), ("Mysuru", 2024, 70), ("Belagavi", 2024, 55), ("Bengaluru", 2018, 40)]
    category_rows = [("Bengaluru", 2024, "THEFT", 60), ("Mysuru", 2024, "THEFT", 30),
                     ("Belagavi", 2024, "THEFT", 20), ("Bengaluru", 2024, "MURDER", 20),
                     ("Bengaluru", 2018, "ARMS ACT 1959", 40)]
    with get_db_cursor(migrator=True, commit=True) as cursor:
        cursor.executemany("""
            INSERT INTO historical_fir_counts (reporting_area, fir_year, report_count)
            VALUES (%s, %s, %s) ON CONFLICT DO NOTHING
        """, area_rows)
        cursor.executemany("INSERT INTO historical_crime_groups VALUES (%s) ON CONFLICT DO NOTHING",
                           [("THEFT",), ("MURDER",), ("ARMS ACT 1959",)])
        cursor.executemany("INSERT INTO historical_crime_counts VALUES (%s, %s, %s, %s) ON CONFLICT DO NOTHING", category_rows)
        cursor.executemany("""
            INSERT INTO historical_crime_hotspots
                (reporting_area, fir_year, crime_group, latitude, longitude, report_count)
            VALUES (%s, %s, %s, %s, %s, %s) ON CONFLICT DO NOTHING
        """, [
            ("Bengaluru", 2024, "", 12.9375, 77.5625, 80),
            ("Bengaluru", 2024, "THEFT", 12.9375, 77.5625, 40),
            ("Mysuru", 2024, "THEFT", 12.3125, 76.6875, 25),
            ("Belagavi", 2024, "THEFT", 15.8125, 74.5625, 15),
        ])
