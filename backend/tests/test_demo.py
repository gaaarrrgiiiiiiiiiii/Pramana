import os
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from fastapi.testclient import TestClient
from jose import jwt
from psycopg2 import OperationalError

from auth import TOKEN_ISSUER
from db import get_db_cursor
from fir_fixture import seed_fir_fixture
from main import app
from migrations import run


class RuntimeTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)

    def test_liveness_without_keys(self):
        with patch.dict(os.environ, {"GEMINI_API_KEY": "", "JWT_SECRET": ""}):
            response = self.client.get("/health/live")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "alive")

    def test_liveness_reports_host_commit_and_allows_local_override(self):
        with patch.dict(os.environ, {"PRAMANA_REVISION": "", "RENDER_GIT_COMMIT": "host-commit"}):
            self.assertEqual(self.client.get("/health/live").json()["revision"], "host-commit")
        with patch.dict(os.environ, {"PRAMANA_REVISION": "local", "RENDER_GIT_COMMIT": "host-commit"}):
            self.assertEqual(self.client.get("/health/live").json()["revision"], "local")

    def test_readiness_reports_database_without_error_details(self):
        with patch("main.get_db_cursor", side_effect=OperationalError("sensitive details")):
            response = self.client.get("/health/ready")
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json(), {"status": "degraded", "database": "unavailable"})

    def test_required_identity(self):
        for method, path, fields in (
            ("GET", "/api/me", {}),
            ("GET", "/api/historical-fir/map", {}),
            ("GET", "/api/historical-fir/map-options", {}),
            ("GET", "/api/sessions", {}),
            ("POST", "/voice-query", {"content": b"test recording"}),
            ("POST", "/api/query", {"json": {"query": "Theft"}}),
        ):
            with self.subTest(path=path):
                self.assertEqual(self.client.request(method, path, **fields).status_code, 401)

    def test_cors_allowlist(self):
        headers = {"Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "authorization,content-type"}
        allowed = self.client.options("/api/query", headers={**headers, "Origin": "http://localhost:3000"})
        self.assertEqual(allowed.status_code, 200)
        self.assertEqual(allowed.headers["Access-Control-Allow-Origin"], "http://localhost:3000")
        denied = self.client.options("/api/query", headers={**headers, "Origin": "https://unrelated.example"})
        self.assertEqual(denied.status_code, 400)
        self.assertNotIn("Access-Control-Allow-Origin", denied.headers)

    def test_get_routes_cannot_write(self):
        for path in ("/api/query", "/api/feedback"):
            self.assertEqual(self.client.get(path).status_code, 405)

    def test_guest_login_is_disabled_unless_enabled(self):
        with patch.dict(os.environ, {"PRAMANA_ENABLE_DEMO_LOGIN": "false"}):
            self.assertEqual(self.client.post("/api/demo-login").status_code, 404)

    def test_json_request_size_is_bounded(self):
        response = self.client.post("/api/query", json={"query": "x" * 9000})
        self.assertEqual(response.status_code, 413)

    def test_login_fails_closed_when_database_unavailable(self):
        with patch.dict(os.environ, {"JWT_SECRET": "unit-test-placeholder-longer-than-32-bytes"}):
            with patch("auth.get_db_cursor", side_effect=OperationalError("private host detail")):
                response = self.client.post("/api/login", json={"username": "demo_officer", "password": "fixture password"})
        self.assertEqual(response.status_code, 503)
        self.assertNotIn("private host detail", response.text)

    def test_rejects_invalid_and_expired_tokens(self):
        key = "unit-test-placeholder-longer-than-32-bytes"
        token = jwt.encode({
            "sub": "1", "jti": "fixture", "exp": datetime.now(timezone.utc) - timedelta(hours=1),
            "iss": TOKEN_ISSUER, "aud": TOKEN_ISSUER,
        }, key, algorithm="HS256")
        with patch.dict(os.environ, {"JWT_SECRET": key}):
            for value in ("malformed", token):
                self.assertEqual(self.client.get("/api/me", headers={"Authorization": f"Bearer {value}"}).status_code, 401)


@unittest.skipUnless(os.environ.get("PRAMANA_RUN_DB_TESTS") == "1", "Requires disposable synthetic PostgreSQL")
class PostgreSQLTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        run()
        run()  # The schema and seed must be safe to run twice.
        seed_fir_fixture()
        cls.client = TestClient(app)
        cls.officer = cls.login("demo_officer", "PRAMANA_DEMO_OFFICER_PASSWORD")
        cls.inspector = cls.login("demo_inspector", "PRAMANA_DEMO_INSPECTOR_PASSWORD")
        cls.analyst = cls.login("demo_analyst", "PRAMANA_DEMO_ANALYST_PASSWORD")
        cls.dgp = cls.login("demo_dgp", "PRAMANA_DEMO_DGP_PASSWORD")

    @classmethod
    def login(cls, user, variable):
        response = cls.client.post("/api/login", json={"username": user, "password": os.environ[variable]})
        if response.status_code != 200:
            raise AssertionError(f"Fixture login failed with HTTP {response.status_code}")
        return {"Authorization": "Bearer " + response.json()["access_token"]}

    def query(self, headers, query, **fields):
        response = self.client.post("/api/query", headers=headers, json={"query": query, **fields})
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def test_scope_shared_by_query_map_graph_and_filters(self):
        for headers, expected in ((self.inspector, 60), (self.analyst, 110), (self.dgp, 110)):
            answer = self.query(headers, "Theft in 2024")
            response = self.client.get("/api/historical-fir/map?year=2024&crime_group=THEFT", headers=headers)
            self.assertEqual(response.status_code, 200)
            result = response.json()
            self.assertEqual(answer["raw_data"]["count"], expected)
            self.assertEqual(result["total"], expected)
            self.assertEqual(result["graph"]["edges"], answer["raw_data"]["edges"])
        self.assertEqual(self.client.get("/api/hotspots", headers=self.inspector).status_code, 404)

    def test_bilingual_evidence_empty_and_unsupported(self):
        answer = self.query(self.inspector, "೨೦೨೪ ಬೆಂಗಳೂರಿನಲ್ಲಿ ಕಳ್ಳತನ", language="Kannada")
        self.assertEqual(answer["raw_data"]["count"], 60)
        self.assertEqual(self.query(self.inspector, "theft in 2099")["evidence_status"], "no_evidence")
        self.assertEqual(self.query(self.inspector, "What is the weather?")["evidence_status"], "unsupported")
        self.assertEqual(self.query(self.officer, "Theft in 2024")["evidence_status"], "unsupported")

    def test_invalid_search_filters_never_return_broader_results(self):
        queries = (
            ("thefts in bengalore in 20245", "four-digit year"),
            ("Map theft in Bengaluru in 20245", "four-digit year"),
            ("Theft in Atlantis in 2025", "location"),
            ("೨೦೨೫ ಹಾಸನದಲ್ಲಿ ಕಳ್ಳತನ", "location"),
            ("Compare 2025 theft in Bengaluru and Mysuru", "one district"),
            ("Theft in Bengaluru in 2024 and 2025", "one year"),
        )
        for prompt, explanation in queries:
            with self.subTest(prompt=prompt):
                result = self.query(self.analyst, prompt)
                self.assertEqual(result["intent"], "fir_clarification")
                self.assertEqual(result["evidence_status"], "unsupported")
                self.assertEqual(result["citations"], [])
                self.assertEqual(result["raw_data"], {})
                self.assertIn(explanation, result["answer_english"])
                self.assertTrue(result["answer_translated"])

    def test_bengaluru_alias_respects_corrected_year_and_map_filters(self):
        result = self.query(self.analyst, "Theft in Bengalore in 2024")
        self.assertEqual(result["raw_data"]["count"], 60)
        self.assertEqual(result["raw_data"]["historical_filters"]["district"], "Bengaluru")

    def test_kannada_location_and_year_match_english(self):
        english = self.query(self.analyst, "Theft in Bengaluru in 2024")
        kannada = self.query(self.analyst, "೨೦೨೪ ಬೆಂಗಳೂರಿನಲ್ಲಿ ಕಳ್ಳತನ", language="Kannada")
        self.assertEqual(kannada["raw_data"], english["raw_data"])

    def test_category_numbers_do_not_broaden_date_filters(self):
        answer = self.query(self.inspector, "Arms Act 1959 in Bengaluru in 2018")
        self.assertEqual(answer["raw_data"]["count"], 40)
        self.assertEqual(answer["raw_data"]["historical_filters"]["year"], 2018)
        mixed = self.query(self.inspector, "Theft and murder in 2024")
        self.assertEqual(mixed["evidence_status"], "unsupported")
        self.assertIn("one crime group", mixed["answer_english"])

    def test_historical_crime_chat_sets_map_filters_and_coverage(self):
        rows = [
            {"reporting_area": "Bengaluru", "year": 2024, "count": 112},
            {"reporting_area": "Bengaluru", "year": 2023, "count": 240},
        ]
        def select_counts(cursor, districts, area=None, year=None, crime_group=""):
            self.assertEqual(districts, ["Bengaluru"])
            if crime_group == "MURDER":
                return [{"reporting_area": "Bengaluru", "year": 2024, "count": 31}]
            return [row for row in rows if year is None or row["year"] == year]

        with patch("main.read_crime_groups", return_value=["THEFT", "MURDER"]), patch(
            "main.read_reporting_areas", return_value=["Bengaluru"],
        ), patch("historical_fir.scoped_counts", side_effect=select_counts):
            matching = self.query(self.inspector, "Where were the thefts in 2024?")
            murder = self.query(self.inspector, "Show murders in 2024")
            missing = self.query(self.inspector, "Where were the thefts in 2025?")
            ambiguous = self.query(self.inspector, "What are the steps in 2025?")
        self.assertEqual(matching["intent"], "historical_hotspot")
        for result, group, count in ((matching, "THEFT", 112), (murder, "MURDER", 31)):
            data = result["raw_data"]
            self.assertEqual(data["count"], count)
            self.assertEqual(data["historical_filters"], {"crime_group": group, "year": 2024, "district": None})
            self.assertEqual({node["label"] for node in data["nodes"]}, {group.title(), "Bengaluru"})
            self.assertEqual(data["edges"][0]["count"], count)
        self.assertIn("Bengaluru (112)", matching["answer_english"])
        self.assertEqual(matching["citations"], [])
        self.assertEqual(missing["evidence_status"], "no_evidence")
        self.assertIn("no records for 2025", missing["answer_english"])
        self.assertEqual(missing["raw_data"]["historical_filters"]["year"], 2025)
        self.assertEqual(missing["raw_data"]["nodes"], [])
        self.assertEqual(ambiguous["intent"], "fir_clarification")
        self.assertIn("Try a crime group", ambiguous["answer_english"])
        history = self.client.get(f"/api/sessions/{matching['session_id']}", headers=self.inspector).json()
        self.assertEqual(history["latest_result"]["raw_data"], matching["raw_data"])

    def test_two_sessions_restore_their_own_result_and_message_order(self):
        first = self.query(self.inspector, "Theft in 2024")
        second = self.query(self.inspector, "Murder in 2024")
        followup = self.query(self.inspector, "Theft in 2025", session_id=first["session_id"])
        for answer, count in ((followup, 2), (second, 1)):
            restored = self.client.get(f"/api/sessions/{answer['session_id']}", headers=self.inspector).json()
            self.assertEqual(len(restored["messages"]), count)
            self.assertEqual(restored["latest_result"]["raw_data"], answer["raw_data"])

    def test_retired_examples_are_hidden_in_saved_history(self):
        identity = self.client.get("/api/me", headers=self.inspector).json()["id"]
        with get_db_cursor(commit=True, migrator=True) as cursor:
            cursor.execute("INSERT INTO sessions (user_id, title) VALUES (%s, 'DEMO-001') RETURNING id", (identity,))
            session_id = cursor.fetchone()["id"]
            cursor.execute("""
                INSERT INTO messages (session_id, user_id, query, answer_english, answer_translated, language, intent, confidence)
                VALUES (%s, %s, 'DEMO-001', 'Retired example', '', 'English', 'factual', 1)
            """, (session_id, identity))
        self.assertEqual(self.client.get(f"/api/sessions/{session_id}", headers=self.inspector).status_code, 404)
        self.assertNotIn(session_id, {row["id"] for row in self.client.get("/api/sessions", headers=self.inspector).json()})
        historical = self.query(self.inspector, "Theft in 2024", session_id=session_id)
        restored = self.client.get(f"/api/sessions/{session_id}", headers=self.inspector).json()
        self.assertEqual(len(restored["messages"]), 1)
        self.assertEqual(restored["latest_result"]["raw_data"], historical["raw_data"])
        self.assertNotIn("DEMO-001", restored["session"]["title"])

    def test_history_and_feedback_ownership(self):
        result = self.query(self.inspector, "Theft in 2024")
        session = f"/api/sessions/{result['session_id']}"
        self.assertEqual(self.client.get(session, headers=self.officer).status_code, 404)
        self.assertEqual(self.client.get(session, headers=self.analyst).status_code, 404)
        self.assertEqual(self.client.get(session, headers=self.dgp).status_code, 200)
        self.assertEqual(self.client.delete(session, headers=self.dgp).status_code, 404)
        payload = {"message_id": result["message_id"], "feedback": 1}
        self.assertEqual(self.client.post("/api/feedback", headers=self.officer, json=payload).status_code, 404)
        self.assertEqual(self.client.post("/api/feedback", headers=self.inspector, json=payload).status_code, 200)
        message = self.client.get(session, headers=self.inspector).json()["messages"][0]
        self.assertEqual(message["feedback"], 1)
        self.assertEqual(self.client.delete(session, headers=self.inspector).status_code, 200)

    def test_voice_permission_bounds_and_provider_outage(self):
        self.assertEqual(self.client.post("/voice-query", headers=self.officer, content=b"x").status_code, 503)
        headers = {**self.officer, "Content-Type": "audio/webm"}
        with patch.dict(os.environ, {"PRAMANA_ENABLE_VOICE": "true", "GEMINI_API_KEY": "test-placeholder"}):
            with patch("audio_processor.provider_transcript", return_value="theft") as service:
                response = self.client.post("/voice-query", headers=headers, content=b"synthetic audio bytes")
                too_big = self.client.post("/voice-query", headers=headers, content=b"x" * (5 * 1024 * 1024 + 1))
            self.assertEqual(response.json(), {"transcription": "theft"})
            self.assertEqual(too_big.status_code, 413)
            service.assert_called_once()
            with patch("audio_processor.provider_transcript", side_effect=TimeoutError):
                self.assertEqual(self.client.post("/voice-query", headers=headers, content=b"fixture").status_code, 503)

    def test_database_reader_privileges_and_readiness(self):
        self.assertEqual(self.client.get("/health/ready").status_code, 200)
        with get_db_cursor(reader=True) as cursor:
            cursor.execute("""
                SELECT current_setting('transaction_read_only') AS read_only,
                       has_table_privilege(current_user, 'pramana_demo.historical_fir_counts', 'SELECT') AS can_read_catalog,
                       has_table_privilege(current_user, 'pramana_demo.users', 'SELECT') AS can_read_users,
                       has_table_privilege(current_user, 'pramana_demo.historical_fir_counts', 'INSERT') AS can_insert_cases
            """)
            self.assertEqual(dict(cursor.fetchone()), {
                "read_only": "on", "can_read_catalog": True, "can_read_users": False, "can_insert_cases": False,
            })

    def test_logout_revokes_token(self):
        headers = self.login("demo_officer", "PRAMANA_DEMO_OFFICER_PASSWORD")
        self.assertEqual(self.client.get("/api/me", headers=headers).status_code, 200)
        self.assertEqual(self.client.post("/api/logout", headers=headers).status_code, 204)
        self.assertEqual(self.client.get("/api/me", headers=headers).status_code, 401)

    def test_guest_accounts_have_separate_chats_and_only_officer_scope(self):
        with patch.dict(os.environ, {"PRAMANA_ENABLE_DEMO_LOGIN": "true"}):
            self.assertEqual(self.client.post("/api/demo-login", json={"role": "admin"}).status_code, 422)
            first = self.client.post("/api/demo-login")
            second = self.client.post("/api/demo-login")
        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 200)
        self.assertNotEqual(first.json()["user"]["id"], second.json()["user"]["id"])
        self.assertEqual(first.json()["user"]["role"], "Field Officer")
        headers = {"Authorization": "Bearer " + first.json()["access_token"]}
        other = {"Authorization": "Bearer " + second.json()["access_token"]}
        self.assertEqual(self.client.get("/api/historical-fir/map", headers=headers).status_code, 403)
        result = self.query(headers, "Theft in 2024")
        path = f"/api/sessions/{result['session_id']}"
        self.assertEqual(self.client.get(path, headers=headers).status_code, 200)
        self.assertEqual(self.client.get(path, headers=other).status_code, 404)
        self.assertEqual(self.client.get("/api/sessions", headers=other).json(), [])
        self.assertEqual(self.client.post("/api/logout", headers=headers).status_code, 204)
        self.assertEqual(self.client.get("/api/me", headers=headers).status_code, 401)

    def test_audit_history_is_dgp_only_and_guest_logs_are_isolated(self):
        for account in (self.officer, self.inspector, self.analyst):
            for endpoint in ("/api/audit-log/me", "/api/activity-log"):
                self.assertEqual(self.client.get(endpoint, headers=account).status_code, 403)
        with patch.dict(os.environ, {"PRAMANA_ENABLE_DEMO_LOGIN": "true"}):
            first, second = [self.client.post("/api/demo-login", json={"role": "dgp"}).json() for _ in range(2)]
        guest = {"Authorization": "Bearer " + first["access_token"]}
        other = {"Authorization": "Bearer " + second["access_token"]}
        self.assertTrue(first["user"]["can_view_audit"])
        self.assertFalse(first["user"]["can_review_all_sessions"])
        activity = self.client.get("/api/audit-log/me", headers=guest).json()
        self.assertEqual([row["action"] for row in activity], ["sign_in"])
        other_query = self.query(other, "Theft in 2024")
        self.assertEqual(self.client.get("/api/audit-log/me", headers=guest).json(), activity)
        self.assertEqual(self.client.get("/api/activity-log", headers=guest).status_code, 403)
        assigned = self.client.get("/api/activity-log", headers=self.dgp)
        self.assertEqual(assigned.status_code, 200)
        self.assertIn(second["user"]["username"], {row["username"] for row in assigned.json()})
        statewide = self.client.get("/api/sessions", headers=self.dgp).json()
        personal = self.client.get("/api/sessions?mine=true", headers=self.dgp).json()
        self.assertIn(other_query["session_id"], {item["id"] for item in statewide})
        self.assertNotIn(other_query["session_id"], {item["id"] for item in personal})

    def test_three_demo_roles_enforce_case_scope_and_private_history(self):
        scopes = [
            ("inspector", {"Bengaluru"}, 60),
            ("superintendent", {"Bengaluru", "Mysuru"}, 90),
            ("dgp", {"Bengaluru", "Mysuru", "Belagavi"}, 110),
        ]
        first_session_id = None
        inspector = None
        for role, districts, count in scopes:
            with self.subTest(role=role), patch.dict(os.environ, {"PRAMANA_ENABLE_DEMO_LOGIN": "true"}):
                body = self.client.post("/api/demo-login", json={"role": role}).json()
                if role == "inspector":
                    inspector = body["user"]
                headers = {"Authorization": "Bearer " + body["access_token"]}
                areas = self.client.get("/api/historical-fir/map-options", headers=headers).json()["areas"]
                self.assertEqual(set(areas), districts)
                answer = self.query(headers, "Theft in 2024")
                self.assertEqual(answer["raw_data"]["count"], count)
                self.assertEqual(self.client.get("/api/activity-log", headers=headers).status_code, 403)
                self.assertEqual(self.client.get("/api/audit-log/me", headers=headers).status_code, 200 if role == "dgp" else 403)
                if first_session_id is None:
                    first_session_id = answer["session_id"]
                else:
                    self.assertEqual(self.client.get(f"/api/sessions/{first_session_id}", headers=headers).status_code, 404)
        logged = self.client.get("/api/activity-log?action=sign_in", headers=self.dgp).json()
        self.assertTrue({"Inspector", "Superintendent"}.issubset({event["role"] for event in logged}))
        with get_db_cursor(commit=True, migrator=True) as cursor:
            cursor.execute("DELETE FROM users WHERE id = %s", (inspector["id"],))
        retained = self.client.get("/api/activity-log?action=sign_in", headers=self.dgp).json()
        self.assertIn(inspector["username"], {event["username"] for event in retained})
        first = self.client.get("/api/activity-log?action=sign_in&limit=1", headers=self.dgp).json()[0]
        older = self.client.get(f"/api/activity-log?action=sign_in&before_id={first['id']}", headers=self.dgp).json()
        self.assertTrue(older and all(row["id"] < first["id"] and row["action"] == "sign_in" for row in older))
