"""Import annual crime counts and approximate hotspot groups from a historical FIR CSV."""
import argparse
import csv
from collections import Counter
from pathlib import Path

from dotenv import load_dotenv
from psycopg2.extras import execute_values

from db import get_db_cursor


REPORTING_AREAS = {
    "Bengaluru City": "Bengaluru",
    "Bengaluru Dist": "Bengaluru",
    "Mysuru City": "Mysuru",
    "Mysuru Dist": "Mysuru",
    "Belagavi City": "Belagavi",
    "Belagavi Dist": "Belagavi",
}
NON_GEOGRAPHIC_AREAS = {"CID", "Coastal Security Police", "ISD Bengaluru", "Karnataka Railways"}
CELLS_PER_DEGREE = 8
MIN_REPORTS = 10


def read_catalog(path):
    counts = Counter()
    categories = Counter()
    cells = Counter()
    groups = set()
    with path.open(encoding="utf-8-sig", newline="") as source:
        rows = csv.reader(source, strict=True)
        header = next(rows, [])
        if not {"District_Name", "FIR_YEAR"}.issubset(header):
            raise ValueError("Expected District_Name and FIR_YEAR columns")
        area_column, year_column = header.index("District_Name"), header.index("FIR_YEAR")
        if "CrimeGroup_Name" not in header:
            raise ValueError("Expected a CrimeGroup_Name column")
        category_column = header.index("CrimeGroup_Name")
        coordinates = "Latitude" in header and "Longitude" in header
        if coordinates:
            lat_column, lon_column = header.index("Latitude"), header.index("Longitude")
        for row in rows:
            if not row:
                continue
            if len(row) != len(header):
                raise ValueError(f"Unexpected column count near line {rows.line_num}")
            area, year = row[area_column].strip(), row[year_column].strip()
            if not area or not year.isascii() or not year.isdigit() or len(year) != 4 or not 1900 <= int(year) <= 2100:
                raise ValueError(f"Invalid reporting area or year near line {rows.line_num}")
            area = REPORTING_AREAS.get(area, area)
            key = (area, int(year))
            counts[key] += 1
            category = " ".join(row[category_column].upper().split()) or "UNCLASSIFIED"
            categories[key + (category,)] += 1
            groups.add(category)
            if not coordinates or area in NON_GEOGRAPHIC_AREAS:
                continue
            try:
                latitude, longitude = float(row[lat_column]), float(row[lon_column])
            except ValueError:
                continue
            if 11.5 <= latitude <= 18.6 and 73.9 <= longitude <= 78.7:
                cell = int(latitude * CELLS_PER_DEGREE), int(longitude * CELLS_PER_DEGREE)
                cells[key + ("",) + cell] += 1
                cells[key + (category,) + cell] += 1
    if not counts:
        raise ValueError("The source has no FIR records")
    totals = [(*key, count) for key, count in counts.items()]
    crime_totals = [(*key, count) for key, count in categories.items() if count >= MIN_REPORTS]
    hotspots = [
        (area, year, category, (lat + .5) / CELLS_PER_DEGREE, (lon + .5) / CELLS_PER_DEGREE, count)
        for (area, year, category, lat, lon), count in cells.items() if count >= MIN_REPORTS
    ]
    return totals, sorted(groups), crime_totals, hotspots


def import_counts(path):
    totals, groups, crime_totals, hotspots = read_catalog(path)
    with get_db_cursor(commit=True, migrator=True) as cursor:
        cursor.execute("LOCK TABLE historical_fir_counts IN SHARE ROW EXCLUSIVE MODE")
        cursor.execute("DELETE FROM historical_fir_counts")
        cursor.execute("DELETE FROM historical_crime_groups")
        execute_values(
            cursor,
            "INSERT INTO historical_fir_counts (reporting_area, fir_year, report_count) VALUES %s",
            totals,
        )
        execute_values(cursor, "INSERT INTO historical_crime_groups (crime_group) VALUES %s", [(name,) for name in groups])
        if crime_totals:
            execute_values(
                cursor,
                "INSERT INTO historical_crime_counts (reporting_area, fir_year, crime_group, report_count) VALUES %s",
                crime_totals,
            )
        if hotspots:
            execute_values(
                cursor,
                "INSERT INTO historical_crime_hotspots (reporting_area, fir_year, crime_group, latitude, longitude, report_count) VALUES %s",
                hotspots,
            )
    return sum(row[2] for row in totals), len(totals), len(groups), len(hotspots)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv_file", type=Path)
    args = parser.parse_args()
    load_dotenv()
    try:
        records, area_years, groups, hotspots = import_counts(args.csv_file)
    except (OSError, ValueError, csv.Error) as error:
        parser.exit(1, f"Import failed: {error}\n")
    print(f"Loaded {records:,} FIR records across {area_years:,} reporting-area and year totals.")
    print(f"Loaded {groups} crime groups and {hotspots:,} hotspot groups.")
