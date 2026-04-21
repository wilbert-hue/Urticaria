"""
Import Pivot_Global Chronic Spontaneous Urticaria Market_Coherent Market Insights.xlsx
into public/data/value.json and volume.json.

Pivot rules:
- Row Labels column uses Excel indentation for hierarchy.
- indent 0: geography (skip title rows).
- indent 1: segment type (By Drug Class, By Country, ...).
- indent 2 / 3: segments; parents with indent-3 children keep year totals on the parent
  object alongside child objects (same pattern as convert_excel.py) — charts must pick
  leaves OR parents via aggregation flags in the app, not sum both.

Does not fabricate volume from value — reads the Volume sheet.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

import openpyxl

ROOT = Path(__file__).resolve().parent
EXCEL = ROOT / "Pivot_Global Chronic Spontaneous Urticaria Market_Coherent Market Insights.xlsx"
VALUE_OUT = ROOT / "public/data/value.json"
VOLUME_OUT = ROOT / "public/data/volume.json"
SEG_OUT = ROOT / "public/data/segmentation_analysis.json"

# Nested regions for segmentation_analysis.json (processor expands geography hierarchy).
BY_REGION_COUNTRIES: dict[str, list[str]] = {
    "North America": ["U.S.", "Canada"],
    "Europe": [
        "U.K.",
        "Germany",
        "France",
        "Italy",
        "Spain",
        "Russia",
        "Rest of Europe",
    ],
    "Asia Pacific": [
        "China",
        "India",
        "Japan",
        "South Korea",
        "Australia",
        "ASEAN",
        "Rest of Asia Pacific",
    ],
    "Latin America": ["Brazil", "Mexico", "Argentina", "Rest of Latin America"],
    "Middle East": ["GCC", "Israel", "Rest of Middle East"],
    "Africa": ["South Africa", "North Africa", "Central Africa"],
}


def norm_label(s: str) -> str:
    s = s.replace("\xa0", " ").strip()
    s = re.sub(r"\s+", " ", s)
    return s


def is_title_row(label: str) -> bool:
    u = label.upper()
    if "ROW LABELS" in u:
        return False
    return "ANALYSIS AND FORECAST" in u or "MARKET VALUE" in u or "MARKET VOLUME" in u


def find_header_row(ws: openpyxl.worksheet.worksheet.Worksheet) -> int:
    for r in range(1, min(50, ws.max_row + 1)):
        v = ws.cell(r, 1).value
        if v and norm_label(str(v)) == "Row Labels":
            return r
    raise ValueError("Could not find 'Row Labels' header")


def read_year_headers(ws, header_row: int) -> list[str]:
    years: list[str] = []
    for c in range(2, ws.max_column + 1):
        v = ws.cell(header_row, c).value
        if v is None:
            continue
        s = norm_label(str(v))
        if s.isdigit() and len(s) == 4:
            years.append(s)
    if not years:
        raise ValueError("No year columns found")
    return years


def read_row_year_data(ws, r: int, years: list[str]) -> dict[str, float] | None:
    out: dict[str, float] = {}
    has = False
    for i, y in enumerate(years):
        val = ws.cell(r, 2 + i).value
        if val is not None and isinstance(val, (int, float)):
            out[y] = float(val)
            has = True
        else:
            out[y] = 0.0
    return out if has else None


def sheet_to_rows(ws, years: list[str], header_row: int) -> list[dict]:
    rows: list[dict] = []
    for r in range(header_row + 1, ws.max_row + 1):
        c1 = ws.cell(r, 1)
        if c1.value is None:
            continue
        ind = int(c1.alignment.indent) if c1.alignment and c1.alignment.indent else 0
        label = norm_label(str(c1.value))
        if not label:
            continue
        yd = read_row_year_data(ws, r, years)
        rows.append({"indent": ind, "label": label, "year_data": yd})
    return rows


def build_nested(rows: list[dict]) -> dict:
    result: dict = {}
    current_geo: str | None = None
    current_seg: str | None = None
    current_indent2: str | None = None

    i = 0
    n = len(rows)
    while i < n:
        row = rows[i]
        ind, label, yd = row["indent"], row["label"], row["year_data"]

        if ind == 0:
            if label == "Row Labels" or is_title_row(label):
                i += 1
                continue
            current_geo = label
            current_seg = None
            current_indent2 = None
            result.setdefault(current_geo, {})
            i += 1
            continue

        if current_geo is None:
            i += 1
            continue

        if ind == 1:
            current_seg = label
            current_indent2 = None
            result[current_geo].setdefault(current_seg, {})
            i += 1
            continue

        if current_seg is None:
            i += 1
            continue

        bucket = result[current_geo][current_seg]

        if ind == 2:
            current_indent2 = label
            has_child = False
            for j in range(i + 1, n):
                if rows[j]["indent"] == 3:
                    has_child = True
                    break
                if rows[j]["indent"] <= 2:
                    break

            if yd is None:
                i += 1
                continue

            if has_child:
                if label not in bucket:
                    bucket[label] = {}
                for k, v in yd.items():
                    bucket[label][k] = v
            else:
                bucket[label] = yd
            i += 1
            continue

        if ind == 3:
            if current_indent2 is None:
                i += 1
                continue
            parent = bucket.get(current_indent2)
            if not isinstance(parent, dict):
                i += 1
                continue
            if yd:
                parent[label] = yd
            i += 1
            continue

        i += 1

    return result


def strip_to_structure(obj: dict) -> dict:
    if not isinstance(obj, dict):
        return {}
    out: dict = {}
    for k, v in obj.items():
        if isinstance(v, dict):
            if v and all(str(x).isdigit() and len(str(x)) == 4 for x in v.keys()):
                out[k] = {}
            else:
                out[k] = strip_to_structure(v)
        else:
            continue
    return out


def process_sheet(wb, name: str) -> dict:
    ws = wb[name]
    hr = find_header_row(ws)
    years = read_year_headers(ws, hr)
    rows = sheet_to_rows(ws, years, hr)
    return build_nested(rows)


def main() -> None:
    wb = openpyxl.load_workbook(EXCEL, data_only=True)
    try:
        value_json = process_sheet(wb, "Value")
        volume_json = process_sheet(wb, "Volume")
    finally:
        wb.close()

    VALUE_OUT.parent.mkdir(parents=True, exist_ok=True)
    with VALUE_OUT.open("w", encoding="utf-8") as f:
        json.dump(value_json, f, indent=2)
        f.write("\n")
    with VOLUME_OUT.open("w", encoding="utf-8") as f:
        json.dump(volume_json, f, indent=2)
        f.write("\n")

    global_block = strip_to_structure(value_json.get("Global", {}))
    global_block["By Region"] = {r: {c: {} for c in cs} for r, cs in BY_REGION_COUNTRIES.items()}
    seg_doc = {"Global": global_block}
    with SEG_OUT.open("w", encoding="utf-8") as f:
        json.dump(seg_doc, f, indent=2)
        f.write("\n")

    print("Wrote", VALUE_OUT)
    print("Wrote", VOLUME_OUT)
    print("Wrote", SEG_OUT)
    print("Top-level geographies:", len(value_json), list(value_json.keys())[:8], "...")


if __name__ == "__main__":
    main()
