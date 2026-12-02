"""Check frontend routing, API readiness, revision and cross-origin access."""
import argparse
import json
from urllib.error import URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen


def origin(value):
    parts = urlsplit(value)
    if (not parts.hostname or parts.username or parts.password or parts.path not in ("", "/")
            or parts.query or parts.fragment
            or (parts.scheme != "https" and not (parts.scheme == "http" and parts.hostname in {"localhost", "127.0.0.1"}))):
        raise argparse.ArgumentTypeError("Provide an HTTPS origin or a local HTTP origin")
    return f"{parts.scheme}://{parts.netloc}"


def get_health(api, path, status, expected_revision):
    with urlopen(api + path, timeout=90) as response:
        result = json.load(response)
    if result.get("status") != status or result.get("revision") != expected_revision:
        raise RuntimeError(f"{path} did not report {status} for revision {expected_revision}")
    if status == "ready" and result.get("database") != "ready":
        raise RuntimeError("The API did not report a ready database")
    print(f"PASS {path} · {expected_revision}")


def verify(frontend, api, revision):
    get_health(api, "/health/live", "alive", revision)
    get_health(api, "/health/ready", "ready", revision)

    with urlopen(frontend + "/release.json", timeout=15) as response:
        release = json.load(response)
    if release.get("revision") != revision or release.get("apiOrigin") != api:
        raise RuntimeError("The frontend build has a different revision or API origin")
    print(f"PASS frontend release · {revision}")

    for path in ("/", "/landing", "/login", "/dashboard", "/my-history", "/sessions", "/audit-history"):
        with urlopen(frontend + path, timeout=15) as response:
            if response.status != 200 or response.headers.get_content_type() != "text/html":
                raise RuntimeError(f"{path} did not serve a frontend HTML page")
        print(f"PASS frontend {path}")

    request = Request(api + "/api/query", method="OPTIONS", headers={
        "Origin": frontend, "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "authorization,content-type",
    })
    with urlopen(request, timeout=15) as response:
        if response.headers.get("Access-Control-Allow-Origin") != frontend:
            raise RuntimeError("The API does not permit the exact frontend origin")
    print("PASS frontend-to-API CORS")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--frontend", required=True, type=origin)
    parser.add_argument("--api", required=True, type=origin)
    parser.add_argument("--revision", required=True)
    args = parser.parse_args()
    try:
        verify(args.frontend, args.api, args.revision)
    except (URLError, RuntimeError, ValueError, TimeoutError) as error:
        parser.exit(1, f"Release check failed: {error}\n")
