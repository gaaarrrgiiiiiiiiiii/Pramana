import os

from fastapi import APIRouter, Depends, HTTPException, Request
from google import genai
from google.genai import types
from starlette.concurrency import run_in_threadpool

from auth import get_current_user
from rate_limits import limiter

router = APIRouter(tags=["Voice"])
MAX_AUDIO_BYTES = 5 * 1024 * 1024
AUDIO_TYPES = {"audio/webm", "audio/wav", "audio/x-wav", "audio/mpeg", "audio/mp4", "audio/ogg"}


def provider_transcript(key, data, mime_type):
    with genai.Client(api_key=key, http_options=types.HttpOptions(timeout=15000)) as client:
        result = client.models.generate_content(
            model=os.environ.get("PRAMANA_GEMINI_MODEL", "gemini-2.5-flash"),
            contents=["Transcribe only the spoken English or Kannada words, without commentary.",
                      types.Part.from_bytes(data=data, mime_type=mime_type)],
        )
        return (result.text or "").strip()


def voice_key():
    if os.environ.get("PRAMANA_ENABLE_VOICE") == "true":
        return os.environ.get("GEMINI_API_KEY")
    return None


@router.get("/api/voice/status")
def voice_status(_current_user: dict = Depends(get_current_user)):
    return {"enabled": bool(voice_key())}


@router.post("/voice-query")
@limiter.limit("10/minute")
async def transcribe(request: Request, _current_user: dict = Depends(get_current_user)):
    """Return a transcript for the signed-in user to review before searching."""
    key = voice_key()
    if not key:
        raise HTTPException(503, "Voice transcription is unavailable. You can type a question.")
    mime_type = request.headers.get("Content-Type", "").split(";", 1)[0]
    if mime_type not in AUDIO_TYPES:
        raise HTTPException(415, "Unsupported recording format")
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > MAX_AUDIO_BYTES:
            raise HTTPException(413, "Use a recording smaller than 5 MB")
        data.extend(chunk)
    if not data:
        raise HTTPException(422, "The recording is empty")
    try:
        text = await run_in_threadpool(provider_transcript, key, bytes(data), mime_type)
    except Exception:
        raise HTTPException(503, "Voice transcription is temporarily unavailable. You can type a question.") from None
    if not text:
        raise HTTPException(422, "No speech detected in the recording")
    return {"transcription": text[:500]}
