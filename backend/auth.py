import os
import secrets
from datetime import datetime, timedelta, timezone
from typing import Literal

import jwt
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field

from db import get_db_cursor
from migrations import verify_password
from rate_limits import limiter

router = APIRouter(tags=["Auth and sessions"])
bearer = HTTPBearer(auto_error=False)
ROLES = {"Field Officer", "Inspector", "Superintendent", "SCRB Analyst", "DGP"}
TOKEN_ISSUER = "pramana-synthetic-demo"
USER_FIELDS = ("id, username, full_name, badge_number, role, district, station, scope_districts, "
               "guest_expires_at IS NOT NULL AS is_demo_guest")


def may_view_audit(user):
    return user["role"] == "DGP"


def may_review_all_sessions(user):
    return may_view_audit(user) and not user["is_demo_guest"]


def log_activity(cursor, request, user, action):
    cursor.execute(
        """INSERT INTO activity_log (request_id, user_id, action, endpoint, actor_username,
                                     actor_full_name, actor_role, actor_badge_number)
           VALUES (%s, %s, %s, %s, %s, %s, %s, %s)""",
        (request.state.request_id, user["id"], action, request.url.path, user["username"],
         user["full_name"], user["role"], user["badge_number"]),
    )


def apply_access_flags(user):
    user["can_view_audit"] = may_view_audit(user)
    user["can_review_all_sessions"] = may_review_all_sessions(user)


def signing_key():
    key = os.environ.get("JWT_SECRET", "")
    if len(key.encode()) < 32:
        raise HTTPException(503, "Authentication is unavailable")
    return key


def unauthorized():
    return HTTPException(401, "Sign in with a valid demo account", headers={"WWW-Authenticate": "Bearer"})


def get_session_identity(credentials: HTTPAuthorizationCredentials | None = Depends(bearer)) -> tuple[int, str]:
    if credentials is None:
        raise unauthorized()
    try:
        payload = jwt.decode(
            credentials.credentials, signing_key(), algorithms=["HS256"],
            issuer=TOKEN_ISSUER, audience=TOKEN_ISSUER,
            options={"require": ["exp", "sub", "jti"]},
        )
        user_id = int(payload["sub"])
        session_key = payload["jti"]
        if not session_key:
            raise ValueError("Missing token identifier")
    except (jwt.InvalidTokenError, TypeError, ValueError):
        raise unauthorized() from None
    return user_id, session_key


def get_current_user(identity: tuple[int, str] = Depends(get_session_identity)):
    user_id, session_key = identity
    with get_db_cursor() as cursor:
        cursor.execute(
            f"SELECT {USER_FIELDS} FROM users WHERE id = %s AND enabled AND "
            "(guest_expires_at IS NULL OR guest_expires_at > NOW()) AND "
            "EXISTS (SELECT 1 FROM login_sessions WHERE token_id = %s AND user_id = users.id AND expires_at > NOW())",
            (user_id, session_key),
        )
        user = cursor.fetchone()
    if not user or user["role"] not in ROLES:
        raise unauthorized()
    apply_access_flags(user)
    return user


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=100)
    password: str = Field(min_length=1, max_length=256)


class DemoLoginRequest(BaseModel):
    role: Literal["field-officer", "inspector", "superintendent", "dgp"]


@router.post("/api/login")
@router.post("/api/auth/login", include_in_schema=False)
@limiter.limit("15/minute")
def login(body: LoginRequest, request: Request):
    key = signing_key()
    with get_db_cursor(commit=True) as cursor:
        cursor.execute(
            f"SELECT {USER_FIELDS}, password_hash FROM users WHERE username = %s AND enabled AND guest_expires_at IS NULL",
            (body.username.strip().lower(),),
        )
        user = cursor.fetchone()
        if not user or user["role"] not in ROLES or not verify_password(body.password, user.pop("password_hash")):
            raise unauthorized()
        return issue_login(cursor, request, user, key, datetime.now(timezone.utc) + timedelta(hours=1))


@router.post("/api/demo-login")
@limiter.limit("10/minute")
def demo_login(request: Request, body: DemoLoginRequest | None = None):
    if os.environ.get("PRAMANA_ENABLE_DEMO_LOGIN") != "true":
        raise HTTPException(404, "Demo sign-in is unavailable")
    key = signing_key()
    with get_db_cursor(commit=True) as cursor:
        cursor.execute(
            f"SELECT {USER_FIELDS}, guest_expires_at FROM pramana_demo.create_demo_guest(%s, %s)",
            (secrets.token_hex(16), body.role if body else "field-officer"),
        )
        user = cursor.fetchone()
        expires_at = user.pop("guest_expires_at")
        return issue_login(cursor, request, user, key, expires_at)


def issue_login(cursor, request, user, key, expires_at):
    apply_access_flags(user)
    token_id = secrets.token_urlsafe(32)
    cursor.execute(
        "INSERT INTO login_sessions (token_id, user_id, expires_at) VALUES (%s, %s, %s)",
        (token_id, user["id"], expires_at),
    )
    log_activity(cursor, request, user, "sign_in")
    token = jwt.encode(
        {"sub": str(user["id"]), "jti": token_id, "exp": expires_at, "iss": TOKEN_ISSUER, "aud": TOKEN_ISSUER},
        key, algorithm="HS256",
    )
    return {"access_token": token, "token_type": "bearer", "user": user}


@router.post("/api/logout", status_code=204)
def logout(
    identity: tuple[int, str] = Depends(get_session_identity),
    current_user: dict = Depends(get_current_user),
):
    _, session_key = identity
    with get_db_cursor(commit=True) as cursor:
        cursor.execute("DELETE FROM login_sessions WHERE token_id = %s AND user_id = %s", (session_key, current_user["id"]))


@router.get("/api/me")
def read_current_user(current_user: dict = Depends(get_current_user)):
    return current_user


class CreateSessionRequest(BaseModel):
    title: str = Field(default="New session", max_length=100)


@router.post("/api/sessions", status_code=201)
def create_session(_req: CreateSessionRequest, current_user: dict = Depends(get_current_user)):
    with get_db_cursor(commit=True) as cursor:
        cursor.execute(
            "INSERT INTO sessions (user_id, title) VALUES (%s, %s) RETURNING id, user_id, title, started_at, updated_at",
            (current_user["id"], "FIR search"),
        )
        return cursor.fetchone()


@router.get("/api/sessions")
def list_sessions(
    limit: int = Query(50, ge=1, le=100),
    offset: int = Query(0, ge=0, le=10000),
    mine: bool = False,
    current_user: dict = Depends(get_current_user),
):
    with get_db_cursor() as cursor:
        cursor.execute("""
            SELECT s.id, s.user_id, COALESCE((
                       SELECT query FROM messages
                       WHERE session_id = s.id AND intent IN ('historical_hotspot', 'fir_clarification')
                       ORDER BY id LIMIT 1), s.title) AS title, s.started_at, s.updated_at,
                   u.username, u.full_name, u.badge_number, u.role AS user_role,
                   COALESCE(u.district, array_to_string(u.scope_districts, ' + '), 'Statewide') AS district,
                   COUNT(m.id)::int AS message_count
            FROM sessions s JOIN users u ON s.user_id = u.id
            LEFT JOIN messages m ON m.session_id = s.id AND m.intent IN ('historical_hotspot', 'fir_clarification')
            WHERE (%s OR s.user_id = %s)
            GROUP BY s.id, u.id
            HAVING COUNT(m.id) > 0 OR NOT EXISTS (SELECT 1 FROM messages old WHERE old.session_id = s.id)
            ORDER BY s.updated_at DESC, s.id DESC
            LIMIT %s OFFSET %s
        """, (not mine and may_review_all_sessions(current_user), current_user["id"], limit, offset))
        return cursor.fetchall()


@router.get("/api/sessions/{session_id}")
def get_session_details(session_id: int, current_user: dict = Depends(get_current_user)):
    with get_db_cursor() as cursor:
        cursor.execute("""
            SELECT s.id, s.user_id, COALESCE((
                       SELECT query FROM messages
                       WHERE session_id = s.id AND intent IN ('historical_hotspot', 'fir_clarification')
                       ORDER BY id LIMIT 1), s.title) AS title, s.started_at, s.updated_at, u.username,
                   u.full_name, u.badge_number, u.role AS user_role,
                   COALESCE(u.district, array_to_string(u.scope_districts, ' + '), 'Statewide') AS district
            FROM sessions s JOIN users u ON s.user_id = u.id
            WHERE s.id = %s AND (%s OR s.user_id = %s)
              AND (NOT EXISTS (SELECT 1 FROM messages old WHERE old.session_id = s.id)
                   OR EXISTS (SELECT 1 FROM messages recent WHERE recent.session_id = s.id
                              AND recent.intent IN ('historical_hotspot', 'fir_clarification')))
        """, (session_id, may_review_all_sessions(current_user), current_user["id"]))
        session = cursor.fetchone()
        if not session:
            raise HTTPException(404, "Session not found")
        cursor.execute("""
            SELECT id, query, answer_english, answer_translated, language, intent,
                   confidence, feedback, citations, created_at, result_data, evidence_status, audit_trail
            FROM messages WHERE session_id = %s AND intent IN ('historical_hotspot', 'fir_clarification')
            ORDER BY created_at ASC, id ASC
        """, (session_id,))
        messages = cursor.fetchall()
        latest_result = None
        if messages:
            last = messages[-1]
            latest_result = {
                "answer_english": last["answer_english"], "answer_translated": last["answer_translated"],
                "language": last["language"], "intent": last["intent"], "confidence": last["confidence"],
                "evidence_status": last["evidence_status"], "audit_trail": last["audit_trail"],
                "citations": last["citations"], "raw_data": last["result_data"],
                "session_id": session_id, "message_id": last["id"], "created_at": last["created_at"],
            }
        return {"session": session, "messages": messages, "latest_result": latest_result}


@router.delete("/api/sessions/{session_id}")
def delete_session(session_id: int, current_user: dict = Depends(get_current_user)):
    with get_db_cursor(commit=True) as cursor:
        cursor.execute(
            "DELETE FROM sessions WHERE id = %s AND user_id = %s RETURNING id",
            (session_id, current_user["id"]),
        )
        if not cursor.fetchone():
            raise HTTPException(404, "Session not found")
    return {"status": "deleted", "session_id": session_id}
