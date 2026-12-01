"""Normalize filters and calculate reporting-area permissions for FIR searches."""
import re

DISTRICTS = {
    "bengaluru": "Bengaluru", "bangalore": "Bengaluru", "bengalore": "Bengaluru", "ಬೆಂಗಳೂರು": "Bengaluru",
    "ಬೆಂಗಳೂರಿನಲ್ಲಿ": "Bengaluru",
    "mysuru": "Mysuru", "mysore": "Mysuru", "ಮೈಸೂರು": "Mysuru",
    "ಮೈಸೂರಿನಲ್ಲಿ": "Mysuru",
    "belagavi": "Belagavi", "belgaum": "Belagavi", "ಬೆಳಗಾವಿ": "Belagavi",
    "ಬೆಳಗಾವಿಯಲ್ಲಿ": "Belagavi",
}
GROUPS = {
    "theft": "Theft", "ಕಳ್ಳತನ": "Theft", "cyber crime": "Cyber Crime",
    "cybercrime": "Cyber Crime", "ಸೈಬರ್ ಅಪರಾಧ": "Cyber Crime",
    "robbery": "Robbery", "ದರೋಡೆ": "Robbery",
}
SOURCE_ID = re.compile(r"\bdemo-[0-9]{3,}\b")
YEAR_TOKEN = re.compile(r"\b[0-9]{4,}\b")
PLACE_CLAUSE = re.compile(r"\b(?:in|near|around|at)\s+(.+?)(?=\s+(?:in|near|around|at)\s+|[?!.]|$)")
KANNADA_PLACE = re.compile(r"[\u0c80-\u0cff]+ಲ್ಲಿ(?![\u0c80-\u0cff])")
KANNADA_DIGITS = str.maketrans("೦೧೨೩೪೫೬೭೮೯", "0123456789")


def jurisdiction(user):
    if user["role"] in ("DGP", "SCRB Analyst"):
        return None, None
    if user["role"] == "Superintendent":
        return user.get("scope_districts") or [], None
    districts = [user["district"]] if user.get("district") else []
    station = (user.get("station") or "") if user["role"] == "Field Officer" else None
    return districts, station


def normalize_query(text):
    return " ".join(text.casefold().translate(KANNADA_DIGITS).split())


def mentioned_districts(normalized, aliases):
    names = {}
    for alias in sorted(aliases, key=len, reverse=True):
        pattern = re.escape(alias)
        if alias.isascii():
            pattern = r"(?<!\w)" + pattern + r"(?!\w)"
        normalized, matches = re.subn(pattern, " ", normalized)
        if matches:
            names[aliases[alias]] = None
    return names


def query_filters(text, districts=DISTRICTS):
    normalized = normalize_query(text)
    year = re.search(r"\b20[0-9]{2}\b", SOURCE_ID.sub("", normalized))
    return {
        "district": next(iter(mentioned_districts(normalized, districts)), None),
        "crime_group": next((name for alias, name in GROUPS.items() if alias in normalized), None),
        "year": int(year.group()) if year else None,
    }


def query_clarification(text, district_aliases=DISTRICTS):
    normalized = normalize_query(text)
    years = set(YEAR_TOKEN.findall(SOURCE_ID.sub("", normalized)))
    if any(not re.fullmatch(r"20[0-9]{2}", year) for year in years):
        return ("Enter a four-digit year between 2000 and 2099, such as 2024 or 2025.",
                "2024 ಅಥವಾ 2025 ರಂತೆ 2000 ರಿಂದ 2099 ರ ನಡುವಿನ ನಾಲ್ಕು ಅಂಕಿಯ ವರ್ಷವನ್ನು ನಮೂದಿಸಿ.")
    if len(years) > 1:
        return ("Search one year at a time.", "ಒಂದು ಬಾರಿ ಒಂದು ವರ್ಷವನ್ನು ಮಾತ್ರ ಹುಡುಕಿ.")

    districts = mentioned_districts(normalized, district_aliases)
    if len(districts) > 1:
        return ("Search one district at a time to compare results.",
                "ಫಲಿತಾಂಶಗಳನ್ನು ಹೋಲಿಸಲು ಒಂದೊಂದು ಜಿಲ್ಲೆಯನ್ನು ಪ್ರತ್ಯೇಕವಾಗಿ ಹುಡುಕಿ.")

    for clause in PLACE_CLAUSE.findall(normalized) + KANNADA_PLACE.findall(normalized):
        clause = clause.removesuffix(" please").strip()
        if clause in years:
            continue
        place = " ".join(YEAR_TOKEN.sub("", clause).strip(" ,").split())
        if place in district_aliases or place in {"my scope", "the demo"}:
            continue
        return ("That location isn’t a recognized reporting area in the FIR dataset. Try Bengaluru, Mysuru, or Belagavi.",
                "ಆ ಸ್ಥಳವು ಎಫ್‌ಐಆರ್ ದತ್ತಾಂಶದಲ್ಲಿ ಗುರುತಿಸಲಾದ ವರದಿ ಪ್ರದೇಶವಲ್ಲ. ಬೆಂಗಳೂರು, ಮೈಸೂರು ಅಥವಾ ಬೆಳಗಾವಿ ಪ್ರಯತ್ನಿಸಿ.")
