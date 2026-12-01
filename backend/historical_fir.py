"""Read aggregate FIR counts and hotspots within the requesting role's district scope."""
import re

from fastapi import APIRouter, Depends, HTTPException, Query

from auth import get_current_user
from db import get_db_cursor
from network_agent import build_historical_network_graph
from query_agent import jurisdiction, normalize_query

router = APIRouter(tags=["Historical FIR data"])


def allowed_districts(user):
    districts, station = jurisdiction(user)
    if station is not None:
        raise HTTPException(403, "Historical FIR data requires district-level access.")
    return districts


def read_crime_groups():
    with get_db_cursor(reader=True) as cursor:
        cursor.execute("SELECT crime_group FROM historical_crime_groups ORDER BY crime_group")
        return [row["crime_group"] for row in cursor.fetchall()]


def read_reporting_areas():
    with get_db_cursor(reader=True) as cursor:
        cursor.execute("SELECT DISTINCT reporting_area FROM historical_fir_counts ORDER BY reporting_area")
        return [row["reporting_area"] for row in cursor.fetchall()]


def match_crime_groups(text, groups, parsed_group):
    normalized = normalize_query(text)
    if parsed_group and parsed_group.upper() in groups:
        parsed_group = parsed_group.upper()
    else:
        parsed_group = None
    matches = []
    for group in sorted(groups, key=len, reverse=True):
        label = group.casefold()
        plural = label[:-1] + "ies" if label.endswith("y") else label + "s"
        pattern = r"\b(?:" + re.escape(label) + "|" + re.escape(plural) + r")\b"
        normalized, occurrences = re.subn(pattern, " ", normalized)
        if occurrences:
            matches.append(group)
    return matches or ([parsed_group] if parsed_group else []), normalized


def scoped_counts(cursor, districts, district=None, year=None, crime_group=""):
    params = (districts, districts, district, district, year, year)
    where = """
        WHERE (%s::text[] IS NULL OR reporting_area = ANY(%s::text[]))
          AND (%s::text IS NULL OR reporting_area = %s)
          AND (%s::smallint IS NULL OR fir_year = %s)
    """
    if crime_group:
        cursor.execute("""
            SELECT reporting_area, fir_year AS year, report_count AS count
            FROM historical_crime_counts
        """ + where + " AND crime_group = %s ORDER BY fir_year, reporting_area", (*params, crime_group))
    else:
        cursor.execute("""
            SELECT reporting_area, fir_year AS year, report_count AS count
            FROM historical_fir_counts
        """ + where + " ORDER BY fir_year, reporting_area", params)
    return cursor.fetchall()


@router.get("/api/historical-fir")
def historical_fir_counts(user: dict = Depends(get_current_user)):
    districts = allowed_districts(user)
    with get_db_cursor(reader=True) as cursor:
        return {"counts": scoped_counts(cursor, districts)}


@router.get("/api/historical-fir/map-options")
def historical_map_options(user: dict = Depends(get_current_user)):
    districts = allowed_districts(user)
    with get_db_cursor(reader=True) as cursor:
        rows = scoped_counts(cursor, districts)
    return {
        "areas": sorted({row["reporting_area"] for row in rows}),
        "years": sorted({row["year"] for row in rows}),
        "categories": read_crime_groups(),
    }


@router.get("/api/historical-fir/map")
def historical_fir_map(
    district: str | None = Query(None, max_length=100),
    year: int | None = Query(None, ge=1900, le=2100),
    crime_group: str = Query("", max_length=150),
    user: dict = Depends(get_current_user),
):
    districts = allowed_districts(user)
    crime_group = crime_group.strip().upper()
    with get_db_cursor(reader=True) as cursor:
        cursor.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        counts = scoped_counts(cursor, districts, district, year, crime_group)
        cursor.execute("""
            SELECT reporting_area, latitude, longitude, SUM(report_count)::integer AS count
            FROM historical_crime_hotspots
            WHERE crime_group = %s
              AND (%s::text[] IS NULL OR reporting_area = ANY(%s::text[]))
              AND (%s::text IS NULL OR reporting_area = %s)
              AND (%s::smallint IS NULL OR fir_year = %s)
            GROUP BY reporting_area, latitude, longitude
            ORDER BY reporting_area, latitude, longitude
        """, (crime_group, districts, districts, district, district, year, year))
        return {
            "total": sum(row["count"] for row in counts),
            "hotspots": cursor.fetchall(),
            "graph": build_historical_network_graph(counts, crime_group),
        }


def historical_crime_answer(user, filters, crime_group):
    districts = allowed_districts(user)
    year, district = filters["year"], filters["district"]
    with get_db_cursor(reader=True) as cursor:
        annual = scoped_counts(cursor, districts)
        years = sorted({row["year"] for row in annual})
        rows = scoped_counts(cursor, districts, district, year, crime_group)
    data = {
        "count": 0,
        "historical_filters": {"crime_group": crime_group, "year": year, "district": district},
        **build_historical_network_graph(rows, crime_group),
    }
    if not years:
        return ("No historical FIR data is available in your assigned areas.",
                "ನಿಮ್ಮ ನಿಯೋಜಿತ ಪ್ರದೇಶಗಳಿಗೆ ಐತಿಹಾಸಿಕ ಎಫ್‌ಐಆರ್ ದತ್ತಾಂಶ ಲಭ್ಯವಿಲ್ಲ.", data)
    if year is not None and year not in years:
        return (f"The FIR dataset covers {years[0]}–{years[-1]} in your scope and has no records for {year}.",
                f"ನಿಮ್ಮ ವ್ಯಾಪ್ತಿಯ ಎಫ್‌ಐಆರ್ ದತ್ತಾಂಶವು {years[0]}–{years[-1]} ಅವಧಿಯನ್ನು ಒಳಗೊಂಡಿದೆ. "
                f"{year}ಕ್ಕೆ ದಾಖಲೆಗಳಿಲ್ಲ.", data)
    if not rows:
        return ("No reportable historical FIR totals match these filters in your scope.",
                "ನಿಮ್ಮ ವ್ಯಾಪ್ತಿಯಲ್ಲಿ ಈ ಶೋಧಕಗಳಿಗೆ ಹೊಂದುವ ಪ್ರಕಟಿಸಬಹುದಾದ ಐತಿಹಾಸಿಕ ಎಫ್‌ಐಆರ್ ಮೊತ್ತಗಳಿಲ್ಲ.", data)
    areas = {}
    for row in rows:
        area = row["reporting_area"]
        areas[area] = areas.get(area, 0) + row["count"]
    data["count"] = sum(areas.values())
    top = ", ".join(f"{area} ({count:,})" for area, count in sorted(areas.items(), key=lambda item: (-item[1], item[0]))[:5])
    category = crime_group.title() if crime_group else "All crime groups"
    return (
        f"{category}: {data['count']:,} FIR reports in {len(areas)} reporting areas within your scope. "
        f"Largest totals: {top}. The map shows clusters of reports with usable coordinates.",
        f"{category}: ನಿಮ್ಮ ವ್ಯಾಪ್ತಿಯ {len(areas)} ವರದಿ ಪ್ರದೇಶಗಳಲ್ಲಿ {data['count']:,} ಎಫ್‌ಐಆರ್ ದಾಖಲೆಗಳು. "
        f"ಅತಿ ಹೆಚ್ಚಿನ ಮೊತ್ತಗಳು: {top}. ನಕ್ಷೆಯು ಸ್ಥಳ ಮಾಹಿತಿ ಇರುವ ದಾಖಲೆಗಳ ಗುಂಪುಗಳನ್ನು ತೋರಿಸುತ್ತದೆ.",
        data,
    )
