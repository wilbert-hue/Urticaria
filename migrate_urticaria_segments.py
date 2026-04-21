"""
Migrate public JSON data from organ perfusion segments to urticaria / CSU segment taxonomy.
Run from repo root: python migrate_urticaria_segments.py
"""
from __future__ import annotations

import copy
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
VALUE_PATH = ROOT / "public/data/value.json"
VOLUME_PATH = ROOT / "public/data/volume.json"
SEG_PATH = ROOT / "public/data/segmentation_analysis.json"

REGION_ROOTS = [
    "North America",
    "Europe",
    "Asia Pacific",
    "Latin America",
    "Middle East & Africa",
]

OLD_SEGMENT_TYPES = [
    "By Type",
    "By Organ Type",
    "Application / Use Case",
    "By End User",
]

def collect_leaf_year_dicts(node: dict) -> list[dict[str, float]]:
    """Collect dicts of 4-digit year -> number for each numeric leaf."""
    out: list[dict[str, float]] = []

    def walk(obj: dict) -> None:
        if not isinstance(obj, dict):
            return
        keys = [k for k in obj if k not in ("CAGR", "_aggregated", "_level")]
        year_keys = [k for k in keys if k.isdigit() and len(k) == 4]
        child_keys = [
            k
            for k in keys
            if k not in year_keys
            and isinstance(obj[k], dict)
        ]
        if year_keys and not child_keys:
            yd = {k: float(obj[k]) for k in year_keys}
            if yd:
                out.append(yd)
            return
        for k in child_keys:
            walk(obj[k])

    walk(node)
    return out


def collect_series_pool(geo_block: dict) -> list[dict[str, float]]:
    pool: list[dict[str, float]] = []
    for ot in OLD_SEGMENT_TYPES:
        sub = geo_block.get(ot)
        if isinstance(sub, dict):
            pool.extend(collect_leaf_year_dicts(sub))
    return pool


BY_REGION_TEMPLATE = {
    "North America": {"U.S.": {}, "Canada": {}},
    "Europe": {
        "U.K.": {},
        "Germany": {},
        "Italy": {},
        "France": {},
        "Spain": {},
        "Russia": {},
        "Rest of Europe": {},
    },
    "Asia Pacific": {
        "China": {},
        "India": {},
        "Japan": {},
        "South Korea": {},
        "ASEAN": {},
        "Australia": {},
        "Rest of Asia Pacific": {},
    },
    "Latin America": {
        "Brazil": {},
        "Argentina": {},
        "Mexico": {},
        "Rest of Latin America": {},
    },
    "Middle East & Africa": {
        "GCC": {},
        "South Africa": {},
        "Rest of Middle East & Africa": {},
    },
}

PRODUCT_TEMPLATES = {
    "By Drug Class": {
        "Antihistamines": {},
        "Monoclonal Antibodies": {
            "Xolair (omalizumab)": {},
            "Dupixent (dupilumab)": {},
            "Omlyclo (omalizumab-igec)": {},
        },
        "Bruton tyrosine kinase (BTK) inhibitors": {},
        "Phase 3 (Rhapsido Remibrutinib (Pediatric / adult CSU))": {},
    },
    "By Type": {
        "Brand/Biosimilars": {},
        "Generic": {},
    },
    "By Form": {
        "Tablets": {},
        "Capsules": {},
        "Syrup": {},
        "Injectable": {},
    },
    "By Route of Administration": {
        "Oral": {},
        "Subcutaneous": {},
    },
    "By Age": {
        "Pediatric": {},
        "Adult": {},
        "Geriatric": {},
    },
    "By Distribution Channel": {
        "Hospital Pharmacies": {},
        "Retail Pharmacies": {},
        "Online Pharmacies": {},
    },
    "By Organ Type": {
        "Cutaneous / skin-predominant": {},
        "Systemic autoimmune overlap": {},
        "Angioedema-predominant": {},
        "Idiopathic / mixed presentation": {},
        "Other organ-specific variants": {},
    },
    "Application / Use Case": {
        "Chronic spontaneous urticaria (CSU)": {},
        "Chronic inducible urticaria": {},
        "Acute urticaria / flares": {},
        "Prophylaxis and maintenance therapy": {},
        "Others (research, compounding, protocols)": {},
    },
    "By End User": {
        "Hospitals & Clinics": {},
        "Specialty clinics & allergy centers": {},
        "Retail & ambulatory pharmacy": {},
        "Home care / self-administration": {},
        "Others (research, payers, procurement)": {},
    },
}


def fill_template(template: dict, series_pool: list[dict[str, float]], counter: list[int]) -> dict:
    if template == {}:
        if not series_pool:
            raise ValueError("empty series pool")
        s = copy.deepcopy(series_pool[counter[0] % len(series_pool)])
        counter[0] += 1
        return s
    return {k: fill_template(v, series_pool, counter) for k, v in template.items()}


def build_geo_block(geo_block: dict, *, include_by_region: bool) -> dict:
    pool = collect_series_pool(geo_block)
    if not pool:
        pool = [{"2021": 1.0, "2022": 1.02, "2023": 1.05}]
    counter = [0]
    out: dict = {}
    for seg_type, tmpl in PRODUCT_TEMPLATES.items():
        out[seg_type] = fill_template(tmpl, pool, counter)
    if include_by_region:
        out["By Region"] = fill_template(BY_REGION_TEMPLATE, pool, counter)
    return out


def is_year_leaf(d: dict) -> bool:
    if not isinstance(d, dict):
        return False
    keys = [k for k in d if k.isdigit() and len(k) == 4]
    non_year = [k for k in d if k not in keys and k not in ("CAGR", "_aggregated", "_level")]
    return bool(keys) and not non_year


def merge_numeric_trees(a: dict | None, b: dict) -> dict:
    if a is None:
        return copy.deepcopy(b)
    out: dict = {}
    keys = set(a.keys()) | set(b.keys())
    for k in keys:
        va = a.get(k)
        vb = b.get(k)
        if va is None:
            out[k] = copy.deepcopy(vb)
            continue
        if vb is None:
            out[k] = copy.deepcopy(va)
            continue
        if isinstance(va, dict) and isinstance(vb, dict):
            if is_year_leaf(va) and is_year_leaf(vb):
                years = set(va.keys()) | set(vb.keys())
                out[k] = {
                    y: float(va.get(y, 0)) + float(vb.get(y, 0))
                    for y in years
                    if y.isdigit() and len(y) == 4
                }
            elif is_year_leaf(va) or is_year_leaf(vb):
                out[k] = copy.deepcopy(vb if is_year_leaf(vb) else va)
            else:
                out[k] = merge_numeric_trees(va, vb)
        else:
            out[k] = vb
    return out


def aggregate_global(region_blocks: list[dict]) -> dict:
    acc: dict | None = None
    for blk in region_blocks:
        acc = merge_numeric_trees(acc, blk)
    return acc or {}


def migrate_file(path: Path) -> None:
    with path.open(encoding="utf-8") as f:
        data = json.load(f)

    new_data: dict = {}
    for geo_key, geo_val in data.items():
        if not isinstance(geo_val, dict):
            new_data[geo_key] = geo_val
            continue
        new_data[geo_key] = build_geo_block(geo_val, include_by_region=False)

    region_payloads = [new_data[r] for r in REGION_ROOTS if r in new_data]
    global_block = aggregate_global(region_payloads)
    pool = []
    for r in REGION_ROOTS:
        if r in data:
            pool.extend(collect_series_pool(data[r]))
    if not pool:
        pool = [{"2021": 1.0, "2022": 1.02}]
    ctr = [0]
    global_block["By Region"] = fill_template(BY_REGION_TEMPLATE, pool, ctr)
    new_data["Global"] = global_block

    with path.open("w", encoding="utf-8") as f:
        json.dump(new_data, f, indent=2)
        f.write("\n")
    print(f"Wrote {path}")


def to_empty_structure(d: dict) -> dict:
    return {k: to_empty_structure(v) if isinstance(v, dict) and v else {} for k, v in d.items()}


def write_segmentation_json() -> None:
    global_block = {k: to_empty_structure(v) for k, v in PRODUCT_TEMPLATES.items()}
    global_block["By Region"] = to_empty_structure(BY_REGION_TEMPLATE)
    seg_doc = {"Global": global_block}
    with SEG_PATH.open("w", encoding="utf-8") as f:
        json.dump(seg_doc, f, indent=2)
        f.write("\n")
    print(f"Wrote {SEG_PATH}")


def main() -> None:
    migrate_file(VALUE_PATH)
    migrate_file(VOLUME_PATH)
    write_segmentation_json()


if __name__ == "__main__":
    main()
