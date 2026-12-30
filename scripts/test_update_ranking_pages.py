"""Regression tests for numeric-only Zillow ranking updates."""

from __future__ import annotations

import sys
import unittest
import csv
from datetime import datetime
from pathlib import Path


REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO_ROOT / "scripts"))

from update_ranking_pages import (  # noqa: E402
    CALIFORNIA_CITY_ASSET,
    CALIFORNIA_CITY_PREFIX,
    CITY_ASSET,
    CITY_SOURCE,
    CITY_PREFIX,
    DEFAULT_TOP_CITY_MAX_SIZE_RANK,
    HUB_PAGE,
    MANIFEST_PATH,
    NEIGHBORHOOD_ASSET,
    NEIGHBORHOOD_SOURCE,
    NEIGHBORHOOD_PREFIX,
    REGIONAL_PAGES,
    build_update,
    city_signature,
    is_forwarding_page,
    load_js_asset,
    neighborhood_signature,
    parse_regional_rows,
    update_neighborhood_asset,
    RankingUpdateError,
)


class RankingPageUpdateTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.outputs, cls.manifest, cls.report = build_update()

    def test_all_generated_ranking_files_are_current(self) -> None:
        for path, expected in self.outputs.items():
            with self.subTest(path=path.name):
                self.assertTrue(path.exists())
                self.assertEqual(path.read_text(encoding="utf-8-sig"), expected)

    def test_national_membership_and_labels_are_preserved(self) -> None:
        old_city = load_js_asset(CITY_ASSET, CITY_PREFIX)
        new_city_text = self.outputs[CITY_ASSET]
        new_city = __import__("json").loads(new_city_text[len(CITY_PREFIX) :].strip()[:-1])
        self.assertEqual(city_signature(old_city), city_signature(new_city))

        old_neighborhood = load_js_asset(NEIGHBORHOOD_ASSET, NEIGHBORHOOD_PREFIX)
        new_neighborhood_text = self.outputs[NEIGHBORHOOD_ASSET]
        new_neighborhood = __import__("json").loads(
            new_neighborhood_text[len(NEIGHBORHOOD_PREFIX) :].strip()[:-1]
        )
        self.assertEqual(
            neighborhood_signature(old_neighborhood), neighborhood_signature(new_neighborhood)
        )

    def test_california_asset_is_the_california_rows_of_the_national_asset(self) -> None:
        national = load_js_asset(CITY_ASSET, CITY_PREFIX)
        california = load_js_asset(CALIFORNIA_CITY_ASSET, CALIFORNIA_CITY_PREFIX)
        expected = {
            metro: [row for row in rows if row.get("state") == "CA"]
            for metro, rows in national.items()
        }
        expected = {metro: rows for metro, rows in expected.items() if rows}
        self.assertEqual(california, expected)
        records = sum(len(rows) for rows in california.values())
        self.assertGreater(records, 800)
        self.assertEqual(self.manifest["outputs"]["california_cities"]["records"], records)

    def test_regional_membership_is_unchanged_and_complete(self) -> None:
        for page in REGIONAL_PAGES:
            with self.subTest(page=page.name):
                old_text = page.read_text(encoding="utf-8-sig")
                if is_forwarding_page(old_text):
                    # The page forwards to an appreciation map and has no data to refresh.
                    self.assertNotIn(page, self.outputs)
                    self.assertTrue(self.report["regional_pages"][page.name]["forwarded"])
                    continue
                _old_match, old_rows = parse_regional_rows(old_text, page.name)
                _new_match, new_rows = parse_regional_rows(self.outputs[page], page.name)
                self.assertEqual([row["city"] for row in old_rows], [row["city"] for row in new_rows])
                self.assertEqual(len(new_rows), 50)
                self.assertTrue(all(row["typical_price"] is not None for row in new_rows))

    def test_default_top_us_cities_have_current_prices(self) -> None:
        data = load_js_asset(CITY_ASSET, CITY_PREFIX)
        top_rows = [
            row
            for rows in data.values()
            for row in rows
            if int(row["sizeRank"]) <= DEFAULT_TOP_CITY_MAX_SIZE_RANK
        ]
        self.assertGreater(len(top_rows), 100)
        self.assertTrue(all(row["typical_price"] is not None for row in top_rows))

    def test_new_concord_excludes_only_unreliable_periods(self) -> None:
        national = load_js_asset(CITY_ASSET, CITY_PREFIX)
        matches = [row for group in national.values() for row in group
                   if (row["city"], row["state"], row["county"]) ==
                   ("New Concord", "KY", "Calloway County")]
        self.assertEqual(len(matches), 1)
        row = matches[0]
        self.assertGreater(row["typical_price"], 0)
        for field in ("total_return", "cagr"):
            for years in (1, 3, 5):
                self.assertIsNotNone(row[f"{field}_{years}y"])
            for years in (10, 20, 25):
                self.assertIsNone(row[f"{field}_{years}y"])

    def test_shared_latest_source_endpoint(self) -> None:
        endpoints = []
        for path in (CITY_SOURCE, NEIGHBORHOOD_SOURCE):
            with path.open(encoding="utf-8-sig", newline="") as handle:
                fields = next(csv.reader(handle))
            endpoints.append(max(field for field in fields if field[:4].isdigit()))
        self.assertEqual(endpoints[0], endpoints[1])
        expected = endpoints[0]
        self.assertEqual(self.manifest["as_of"], expected)
        self.assertEqual(self.manifest["sources"]["city_sfr_zhvi"]["latest_date"], expected)
        self.assertEqual(self.manifest["sources"]["neighborhood_sfr_zhvi"]["latest_date"], expected)
        self.assertIn(MANIFEST_PATH, self.outputs)
        label = datetime.strptime(expected, "%Y-%m-%d").strftime("%b %d, %Y")
        self.assertIn(f"Data updated through {label}.", self.outputs[HUB_PAGE])

    def test_approved_source_spelling_changes_preserve_displayed_labels(self) -> None:
        cases = [
            ("Algeirs Point", "Algiers Point", "New Orleans", "LA", 272745),
            ("Propect-Southland Park", "Prospect-Southland Park", "West Palm Beach", "FL", 269193),
            ("West Price HIll", "West Price Hill", "Cincinnati", "OH", 275981),
        ]
        dates = ["2025-10-31", "2026-10-31"]
        for displayed, source_name, city, state, region_id in cases:
            with self.subTest(neighborhood=displayed):
                group = f"{city}, {state}"
                original = {group: [{"city": displayed, "sizeRank": 100, "typical_price": 90}]}
                row = {"RegionID": str(region_id), "RegionName": source_name,
                       "State": state, "City": city, "SizeRank": "100",
                       "2025-10-31": "100", "2026-10-31": "110"}
                updated, report = update_neighborhood_asset(original, [row], dates, dates[-1])
                self.assertEqual(updated[group][0]["city"], displayed)
                self.assertEqual(updated[group][0]["typical_price"], 110)
                self.assertEqual(updated[group][0]["total_return_1y"], 10)
                self.assertEqual(report["compatibility_matches"], 1)
                self.assertEqual(original[group][0]["typical_price"], 90)
                with self.assertRaises(RankingUpdateError):
                    update_neighborhood_asset(original, [{**row, "RegionID": "123"}], dates, dates[-1])


if __name__ == "__main__":
    unittest.main()
