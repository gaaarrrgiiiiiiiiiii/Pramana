"""White-box tests for the historical data and request processing modules."""
import csv
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

from auth import may_review_all_sessions, may_view_audit
from historical_fir import match_crime_groups
from import_fir_counts import read_catalog
from migrations import hash_password, verify_password
from network_agent import build_historical_network_graph
from query_agent import jurisdiction, query_clarification, query_filters
from request_size import JsonBodyLimit
from retention import run as run_retention


class DataUnits(unittest.TestCase):
    def test_parser_keeps_category_numbers_out_of_year_filter(self):
        groups, text = match_crime_groups("Arms Act 1959 in Bengaluru in 2018", ["ARMS ACT 1959"], None)
        self.assertEqual(groups, ["ARMS ACT 1959"])
        self.assertIsNone(query_clarification(text))
        self.assertEqual(query_filters(text)["year"], 2018)

    def test_multi_category_and_overlapping_labels(self):
        labels = ["MURDER", "ATTEMPT TO MURDER", "THEFT"]
        self.assertEqual(match_crime_groups("attempt to murder", labels, None)[0], ["ATTEMPT TO MURDER"])
        self.assertCountEqual(match_crime_groups("murders and theft", labels, None)[0], ["MURDER", "THEFT"])
        self.assertEqual(match_crime_groups("ಕಳ್ಳತನ", labels, "Theft")[0], ["THEFT"])

    def test_parser_rejects_bad_years_and_unrecognized_locations(self):
        self.assertEqual(query_filters("೨೦೨೪ ಬೆಂಗಳೂರಿನಲ್ಲಿ ಕಳ್ಳತನ"), {
            "district": "Bengaluru", "crime_group": "Theft", "year": 2024,
        })
        for text in ("20245", "2024 and 2025", "in Atlantis", "in Bengaluru and Mysuru"):
            self.assertIsNotNone(query_clarification(text), text)

    def test_invalid_and_out_of_bounds_coordinates_do_not_inflate_map_counts(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "fir.csv"
            with source.open("w", newline="", encoding="utf-8") as stream:
                writer = csv.writer(stream)
                writer.writerow(("District_Name", "FIR_YEAR", "CrimeGroup_Name", "Latitude", "Longitude"))
                writer.writerows([("Bengaluru City", "2024", "Theft", 12.96, 77.6)] * 10)
                writer.writerows([("Bengaluru Dist", "2024", "THEFT", "", "")] * 3)
                writer.writerow(("Bengaluru Dist", "2024", "Theft", 77.6, 12.96))
                writer.writerow(("Mysuru City", "2024", "Murder", 12.3, 76.6))
            totals, categories, aggregates, hotspots = read_catalog(source)
        self.assertCountEqual(totals, [("Bengaluru", 2024, 14), ("Mysuru", 2024, 1)])
        self.assertEqual(categories, ["MURDER", "THEFT"])
        self.assertEqual(aggregates, [("Bengaluru", 2024, "THEFT", 14)])
        self.assertCountEqual(hotspots, [
            ("Bengaluru", 2024, "", 12.9375, 77.5625, 10),
            ("Bengaluru", 2024, "THEFT", 12.9375, 77.5625, 10),
        ])

    def test_importer_rejects_empty_or_invalid_source(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "fir.csv"
            for text in ("", "District_Name,FIR_YEAR,CrimeGroup_Name\n",
                         "District_Name,FIR_YEAR,CrimeGroup_Name\nBengaluru,20245,THEFT\n"):
                path.write_text(text, encoding="utf-8")
                with self.assertRaises(ValueError):
                    read_catalog(path)

    def test_graph_aggregates_reporting_areas_and_has_no_empty_nodes(self):
        rows = [{"reporting_area": "Bengaluru", "count": 10}, {"reporting_area": "Mysuru", "count": 20},
                {"reporting_area": "Bengaluru", "count": 40}]
        graph = build_historical_network_graph(rows, "THEFT")
        self.assertEqual([edge["count"] for edge in graph["edges"]], [50, 20])
        self.assertTrue(all(edge["source"] == graph["target"] for edge in graph["edges"]))
        self.assertEqual(build_historical_network_graph([], ""), {"nodes": [], "edges": []})

    def test_explicit_role_boundaries_and_password_verification(self):
        self.assertEqual(jurisdiction({"role": "Inspector", "district": "Bengaluru"}), (["Bengaluru"], None))
        self.assertEqual(jurisdiction({"role": "Superintendent"}), ([], None))
        self.assertEqual(jurisdiction({"role": "Field Officer", "station": "Adugodi"}), ([], "Adugodi"))
        self.assertEqual(jurisdiction({"role": "SCRB Analyst"}), (None, None))
        for role, guest, audit, statewide in (("Inspector", False, False, False), ("Superintendent", False, False, False),
                                             ("SCRB Analyst", False, False, False), ("DGP", True, True, False),
                                             ("DGP", False, True, True)):
            user = {"role": role, "is_demo_guest": guest}
            self.assertEqual(may_view_audit(user), audit)
            self.assertEqual(may_review_all_sessions(user), statewide)
        fixture = "unit-fixture-password"
        hashed = hash_password(fixture)
        self.assertTrue(verify_password(fixture, hashed))
        self.assertFalse(verify_password(fixture + "x", hashed))
        self.assertFalse(verify_password(fixture, "invalid hash"))

    def test_retention_orders_account_cleanup_and_log_expiry(self):
        with patch("retention.get_db_cursor") as factory:
            run_retention()
        factory.assert_called_once_with(commit=True, migrator=True)
        statements = [call.args[0] for call in factory.return_value.__enter__.return_value.execute.call_args_list]
        self.assertTrue(any("guest_expires_at" in statement and "1 day" in statement for statement in statements))
        self.assertTrue(any("activity_log" in statement and "90 days" in statement for statement in statements))


class MiddlewareUnits(unittest.IsolatedAsyncioTestCase):
    async def test_chunked_body_is_replayed_with_the_same_bytes(self):
        received = []

        async def app(_scope, receive, _send):
            received.append(await receive())

        middleware = JsonBodyLimit(app, max_bytes=4)
        await middleware({"type": "http", "method": "POST", "path": "/api/query"}, AsyncMock(side_effect=[
            {"type": "http.request", "body": b"ab", "more_body": True},
            {"type": "http.request", "body": b"cd", "more_body": False},
        ]), AsyncMock())
        self.assertEqual(received, [{"type": "http.request", "body": b"abcd", "more_body": False}])

    async def test_oversized_and_disconnected_requests_never_reach_application(self):
        for message, error in (({"type": "http.request", "body": b"abc"}, True), ({"type": "http.disconnect"}, False)):
            app, send = AsyncMock(), AsyncMock()
            middleware = JsonBodyLimit(app, max_bytes=2)
            await middleware({"type": "http", "method": "POST", "path": "/api/query"}, AsyncMock(return_value=message), send)
            app.assert_not_awaited()
            if error:
                self.assertEqual(send.await_args_list[0].args[0]["status"], 413)
            else:
                send.assert_not_awaited()
