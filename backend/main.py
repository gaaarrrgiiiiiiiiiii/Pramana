import os
import re
from typing import Literal

import psycopg2
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from psycopg2.extras import Json
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware

from audio_processor import router as audio_router, voice_key
from auth import get_current_user, log_activity, may_review_all_sessions, may_view_audit, router as auth_router
from db import get_db_cursor
from historical_fir import historical_crime_answer, match_crime_groups, read_crime_groups, read_reporting_areas
from historical_fir import router as historical_fir_router
from logger import get_logger, new_request_id
from query_agent import DISTRICTS, SOURCE_ID, normalize_query, query_clarification, query_filters
from rbac_agent import check_rbac
from rate_limits import limiter
from request_size import JsonBodyLimit

load_dotenv()
app = FastAPI(title="Pramana FIR Explorer", version="4.0.0")
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)
app.add_middleware(SlowAPIMiddleware)
app.add_middleware(JsonBodyLimit)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        origin.strip() for origin in os.environ.get(
            "PRAMANA_ALLOWED_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000",
        ).split(",") if origin.strip() and origin.strip() != "*"
    ],
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)
app.include_router(auth_router)
app.include_router(historical_fir_router)
app.include_router(audio_router)
log = get_logger("main")
HISTORICAL_AUDIT = ["Account scope applied", "Historical FIR totals checked"]


@app.middleware("http")
async def request_metadata(request: Request, call_next):
    request.state.request_id = new_request_id()
    response = await call_next(request)
    response.headers["X-Request-ID"] = request.state.request_id
    if request.url.path.startswith(("/api/", "/voice-query")):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.exception_handler(RequestValidationError)
async def invalid_request(request: Request, error: RequestValidationError):
    return JSONResponse({"detail": "Check the request fields and try again."}, status_code=422)


@app.exception_handler(psycopg2.Error)
async def database_unavailable(request: Request, error: psycopg2.Error):
    log.error("database_request_failed", extra={"request_id": request.state.request_id, "error_type": type(error).__name__})
    return JSONResponse({"detail": "The demo database is unavailable. Please try again."}, status_code=503)


@app.get("/health/live")
def liveness():
    return {"status": "alive", "version": app.version, "revision": release_revision()}


def release_revision():
    return os.environ.get("PRAMANA_REVISION") or os.environ.get("RENDER_GIT_COMMIT", "unknown")


@app.get("/health")
@app.get("/health/ready")
def readiness():
    try:
        with get_db_cursor() as cursor:
            for table in ("users", "login_sessions", "sessions", "messages", "activity_log"):
                # Identifiers come from the fixed schema above.
                cursor.execute(f"SELECT 1 FROM {table} LIMIT 0")
        with get_db_cursor(reader=True) as cursor:
            cursor.execute("SELECT 1 FROM historical_fir_counts LIMIT 1")
            if not cursor.fetchone():
                return JSONResponse({"status": "degraded", "database": "unseeded"}, status_code=503)
    except psycopg2.Error:
        return JSONResponse({"status": "degraded", "database": "unavailable"}, status_code=503)
    if len(os.environ.get("JWT_SECRET", "").encode()) < 32:
        return JSONResponse({"status": "degraded", "authentication": "unconfigured"}, status_code=503)
    return {"status": "ready", "database": "ready", "voice": "configured" if voice_key() else "disabled", "revision": release_revision()}


class QueryRequest(BaseModel):
    query: str = Field(min_length=1, max_length=500)
    language: Literal["English", "Kannada"] = "English"
    session_id: int | None = Field(default=None, gt=0)


class FeedbackRequest(BaseModel):
    message_id: int = Field(gt=0)
    feedback: Literal[1, -1]


def get_scoped_answer(query, user):
    def clarify(english, kannada):
        return "fir_clarification", english, kannada, [], {}, "unsupported"

    normalized = normalize_query(query)
    if SOURCE_ID.search(normalized):
        return clarify(
            "That example record has been removed. Search by crime group, reporting area, or year.",
            "ಆ ಉದಾಹರಣೆಯ ದಾಖಲೆಯನ್ನು ತೆಗೆದುಹಾಕಲಾಗಿದೆ. ಅಪರಾಧ ವರ್ಗ, ವರದಿ ಪ್ರದೇಶ ಅಥವಾ ವರ್ಷದ ಮೂಲಕ ಹುಡುಕಿ.",
        )
    if user["role"] == "Field Officer":
        return clarify(
            "The FIR dataset is available by reporting area. This station-only account cannot access area totals.",
            "ಎಫ್‌ಐಆರ್ ದತ್ತಾಂಶವು ವರದಿ ಪ್ರದೇಶದ ಪ್ರಕಾರ ಲಭ್ಯವಿದೆ. ಈ ಠಾಣಾ ಖಾತೆಗೆ ಪ್ರದೇಶದ ಮೊತ್ತಗಳಿಗೆ ಪ್ರವೇಶವಿಲ್ಲ.",
        )
    aliases = {**DISTRICTS, **{name.casefold(): name for name in read_reporting_areas()}}
    groups, filter_text = match_crime_groups(query, read_crime_groups(), query_filters(query)["crime_group"])
    if len(groups) > 1:
        return clarify("Search one crime group at a time, or ask for all FIR reports.",
                       "ಒಂದು ಬಾರಿ ಒಂದು ಅಪರಾಧ ವರ್ಗವನ್ನು ಹುಡುಕಿ ಅಥವಾ ಎಲ್ಲಾ ಎಫ್‌ಐಆರ್ ದಾಖಲೆಗಳನ್ನು ಕೇಳಿ.")
    clarification = query_clarification(filter_text, aliases)
    if clarification:
        return clarify(*clarification)
    filters = query_filters(filter_text, aliases)
    category = groups[0] if groups else None
    all_reports = re.search(
        r"\b(?:all (?:crime groups|categories|crimes|fir reports)|fir reports|cases|reports|hotspots)\b",
        normalized,
    ) or re.fullmatch(r"(?:show |list |count )?(?:19|20)[0-9]{2}[?. ]*", normalized)
    if category is None and not all_reports:
        return clarify(
            "Try a crime group and a year, such as “Theft in 2024”, or ask for all FIR reports.",
            "“2024 ಕಳ್ಳತನ” ಎಂಬಂತೆ ಅಪರಾಧ ವರ್ಗ ಹಾಗೂ ವರ್ಷವನ್ನು ಬಳಸಿ ಅಥವಾ ಎಲ್ಲಾ ಎಫ್‌ಐಆರ್ ದಾಖಲೆಗಳನ್ನು ಕೇಳಿ.",
        )
    english, kannada, data = historical_crime_answer(user, filters, category or "")
    return "historical_hotspot", english, kannada, [], data, "supported" if data["count"] else "no_evidence"


@app.post("/api/query")
@limiter.limit("60/minute")
def process_query(req: QueryRequest, request: Request, current_user: dict = Depends(get_current_user)):
    query = req.query.strip()
    if not query:
        raise HTTPException(422, "Enter a demo question")
    if not check_rbac(query, current_user["role"])["is_allowed"]:
        with get_db_cursor(commit=True) as cursor:
            log_activity(cursor, request, current_user, "query_blocked")
        raise HTTPException(403, "This question is outside the demo's permitted scope")

    if req.session_id:
        with get_db_cursor() as cursor:
            cursor.execute("SELECT 1 FROM sessions WHERE id = %s AND user_id = %s", (req.session_id, current_user["id"]))
            if not cursor.fetchone():
                raise HTTPException(404, "Session not found")

    intent, english, kannada, citations, data, evidence = get_scoped_answer(query, current_user)
    confidence = 1.0 if evidence == "supported" else 0.0
    audit = ["Account scope applied"] if evidence == "unsupported" else HISTORICAL_AUDIT
    filters = data.get("historical_filters", {})
    # Persist a bounded description of the supported search, never the raw prompt.
    saved_query = " · ".join(str(value) for value in filters.values() if value not in (None, "")) or (
        "All crime groups" if intent == "historical_hotspot" else "FIR search clarification"
    )

    with get_db_cursor(commit=True) as cursor:
        if req.session_id:
            cursor.execute(
                "UPDATE sessions SET updated_at = NOW() WHERE id = %s AND user_id = %s RETURNING id",
                (req.session_id, current_user["id"]),
            )
        else:
            cursor.execute(
                "INSERT INTO sessions (user_id, title) VALUES (%s, %s) RETURNING id",
                (current_user["id"], saved_query[:100]),
            )
        session = cursor.fetchone()
        if not session:
            raise HTTPException(404, "Session not found")
        cursor.execute("""
            INSERT INTO messages (session_id, user_id, query, answer_english, answer_translated,
                                  language, intent, confidence, citations, result_data, evidence_status, audit_trail)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING id, created_at
        """, (session["id"], current_user["id"], saved_query, english, kannada, req.language,
              intent, confidence, Json(citations), Json(data), evidence,
              Json(audit)))
        message = cursor.fetchone()
        log_activity(cursor, request, current_user, "query")

    return {
        "answer_english": english, "answer_translated": kannada, "language": req.language,
        "confidence": confidence, "intent": intent, "evidence_status": evidence,
        "audit_trail": audit,
        "citations": citations, "raw_data": data, "session_id": session["id"],
        "message_id": message["id"], "created_at": message["created_at"],
    }


@app.post("/api/feedback")
def submit_feedback(req: FeedbackRequest, request: Request, current_user: dict = Depends(get_current_user)):
    with get_db_cursor(commit=True) as cursor:
        cursor.execute(
            "UPDATE messages SET feedback = %s WHERE id = %s AND user_id = %s AND intent = 'historical_hotspot' RETURNING id",
            (req.feedback, req.message_id, current_user["id"]),
        )
        if not cursor.fetchone():
            raise HTTPException(404, "Message not found")
        log_activity(cursor, request, current_user, "feedback")
    return {"status": "ok", "message_id": req.message_id, "feedback": req.feedback}


@app.get("/api/activity-log")
def get_activity_log(limit: int = Query(100, ge=1, le=200),
                     before_id: int | None = Query(None, gt=0),
                     action: Literal["sign_in"] | None = None,
                     current_user: dict = Depends(get_current_user)):
    if not may_review_all_sessions(current_user):
        raise HTTPException(403, "An assigned DGP account is required to view statewide audit history")
    return activity_log(None, limit, before_id, action)


@app.get("/api/audit-log/me")
def get_my_activity_log(limit: int = Query(100, ge=1, le=200),
                        before_id: int | None = Query(None, gt=0),
                        action: Literal["sign_in"] | None = None,
                        current_user: dict = Depends(get_current_user)):
    if not may_view_audit(current_user):
        raise HTTPException(403, "Audit history is available to DGP accounts")
    return activity_log(current_user["id"], limit, before_id, action)


def activity_log(user_id, limit, before_id, action):
    with get_db_cursor() as cursor:
        cursor.execute("""
            SELECT a.id, a.request_id, a.action, a.endpoint, a.created_at,
                   a.actor_username AS username, a.actor_full_name AS full_name,
                   a.actor_role AS role, a.actor_badge_number AS badge_number
            FROM activity_log a
            WHERE (%s::int IS NULL OR a.user_id = %s)
              AND (%s::int IS NULL OR a.id < %s)
              AND (%s::text IS NULL OR a.action = %s)
            ORDER BY a.id DESC LIMIT %s
        """, (user_id, user_id, before_id, before_id, action, action, limit))
        return cursor.fetchall()
