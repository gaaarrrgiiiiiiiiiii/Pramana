"""Start the API from the build environment containing installed dependencies."""
import os
import sys

port = os.environ.get("PORT", "8000")
host = os.environ.get("PRAMANA_BIND_HOST", "127.0.0.1")
os.execv(sys.executable, [sys.executable, "-m", "uvicorn", "main:app", "--host", host, "--port", port, "--no-access-log"])
