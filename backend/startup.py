"""Start the API from the build environment containing installed dependencies."""
import os
import sys
from pathlib import Path

bundle = Path(__file__).resolve().with_name("lib")
if bundle.is_dir():
    paths = [str(bundle), os.environ.get("PYTHONPATH", "")]
    os.environ["PYTHONPATH"] = os.pathsep.join(path for path in paths if path)

platform_port = os.environ.get("X_ZOHO_CATALYST_LISTEN_PORT")
port = platform_port or os.environ.get("PORT", "8000")
host = os.environ.get("PRAMANA_BIND_HOST", "0.0.0.0" if platform_port else "127.0.0.1")
os.execv(sys.executable, [sys.executable, "-m", "uvicorn", "main:app", "--host", host, "--port", port, "--no-access-log"])
