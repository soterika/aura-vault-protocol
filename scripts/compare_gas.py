#!/usr/bin/env python3
"""Compare gas measurements with the benchmark inventory and reviewed baselines."""

import argparse
import json
import math
import re
import sys
from collections import Counter
from datetime import date
from pathlib import Path


class JSONObject(dict):
    def __init__(self, pairs):
        super().__init__()
        self.duplicate_keys = []
        for key, value in pairs:
            if key in self:
                self.duplicate_keys.append(key)
            self[key] = value


def load_json(path):
    with path.open(encoding="utf-8") as file:
        return json.load(file, object_pairs_hook=JSONObject)


def format_keys(values):
    return ", ".join(f"`{key}`" for key in sorted(values)) or "None"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baselines", type=Path, required=True)
    parser.add_argument("--measurements", type=Path, required=True)
    parser.add_argument(
        "--inventory",
        type=Path,
        default=Path(__file__).resolve().parents[1] / "aura-vault/src/gas_test.rs",
    )
    parser.add_argument("--summary-json", type=Path)
    args = parser.parse_args()

    try:
        baseline_document = load_json(args.baselines)
        inventory_source = args.inventory.read_text(encoding="utf-8")
    except (OSError, json.JSONDecodeError) as error:
        print(f"Unable to load gas comparison input: {error}", file=sys.stderr)
        return 2

    if not isinstance(baseline_document, dict):
        print("Baseline document must be a JSON object.", file=sys.stderr)
        return 2
    baseline_values = baseline_document.get("baselines")
    if not isinstance(baseline_values, JSONObject):
        print("Baseline document must contain a `baselines` object.", file=sys.stderr)
        return 2

    inventory_entries = re.findall(r'measure\s*\(\s*&env\s*,\s*"([^"]+)"', inventory_source)
    duplicate_inventory = [
        name for name, count in Counter(inventory_entries).items() if count > 1
    ]
    inventory = set(inventory_entries)
    if not inventory:
        print(f"No measured benchmark names found in {args.inventory}.", file=sys.stderr)
        return 2

    measurements = {}
    duplicate_measurements = []
    malformed_measurements = []
    try:
        lines = args.measurements.read_text(encoding="utf-8").splitlines()
    except OSError as error:
        print(f"Unable to read measurements: {error}", file=sys.stderr)
        return 2

    for line_number, line in enumerate(lines, start=1):
        if not line.strip():
            continue
        try:
            record = json.loads(line)
            name = record["function"]
            cpu = record["cpu_instructions"]
            memory = record["memory_bytes"]
            if (
                not isinstance(name, str)
                or not name
                or isinstance(cpu, bool)
                or not isinstance(cpu, int)
                or cpu < 0
                or isinstance(memory, bool)
                or not isinstance(memory, int)
                or memory < 0
            ):
                raise ValueError("invalid function name or measurement values")
        except (json.JSONDecodeError, KeyError, TypeError, ValueError) as error:
            malformed_measurements.append(f"line {line_number}: {error}")
            continue
        if name in measurements:
            duplicate_measurements.append(name)
        measurements[name] = {"cpu_instructions": cpu, "memory_bytes": memory}

    baselines = set(baseline_values)
    measured = set(measurements)
    exclusions = {}
    exclusion_errors = []
    exclusion_entries = baseline_document.get("_exclusions", [])
    if not isinstance(exclusion_entries, list):
        exclusion_errors.append("`_exclusions` must be an array")
        exclusion_entries = []
    for exclusion in exclusion_entries:
        if not isinstance(exclusion, dict):
            exclusion_errors.append("exclusion entries must be objects")
            continue
        name = exclusion.get("function")
        reason = exclusion.get("reason")
        review_by = exclusion.get("review_by")
        try:
            review_date = date.fromisoformat(review_by)
        except (TypeError, ValueError):
            review_date = None
        if not isinstance(name, str) or not name or not isinstance(reason, str) or not reason.strip():
            exclusion_errors.append("each exclusion needs a function and a non-empty reason")
            continue
        if review_date is None:
            exclusion_errors.append(f"`{name}` has an invalid or missing review_by date")
            continue
        if review_date < date.today():
            exclusion_errors.append(f"`{name}` exclusion expired on {review_date.isoformat()}")
            continue
        exclusions[name] = {"reason": reason.strip(), "review_by": review_date.isoformat()}

    missing_baselines = inventory - baselines
    missing_measurements = inventory - measured
    obsolete_baselines = baselines - inventory
    unexpected_measurements = measured - inventory
    all_gaps = (
        missing_baselines
        | missing_measurements
        | obsolete_baselines
        | unexpected_measurements
    )
    unused_exclusions = set(exclusions) - all_gaps
    if unused_exclusions:
        exclusion_errors.append(
            "unused exclusions must be removed: " + format_keys(unused_exclusions)
        )

    excluded = all_gaps & set(exclusions)
    report_errors = list(exclusion_errors)
    report_errors.extend(malformed_measurements)
    duplicate_baselines = list(baseline_values.duplicate_keys)
    duplicate_baselines.extend(baseline_document.duplicate_keys)
    duplicate_keys = (
        set(duplicate_baselines)
        | set(duplicate_measurements)
        | set(duplicate_inventory)
    )
    if duplicate_keys:
        report_errors.append("duplicate benchmark keys are not allowed")
    if unexpected_measurements - set(exclusions):
        report_errors.append("measurements contain names outside the benchmark inventory")

    threshold = baseline_document.get("_threshold_pct", 10)
    if (
        isinstance(threshold, bool)
        or not isinstance(threshold, (int, float))
        or not math.isfinite(threshold)
        or threshold < 0
    ):
        report_errors.append("`_threshold_pct` must be a non-negative number")
        threshold = 10

    results = []
    passed = failed = skipped = 0
    for name in sorted(inventory | baselines | measured):
        baseline = baseline_values.get(name)
        current = measurements.get(name)
        if name in excluded:
            skipped += 1
            status = "excluded"
            delta = None
        elif name not in inventory or baseline is None or current is None:
            status = "fail"
            delta = None
            failed += 1
        else:
            cpu_baseline = baseline.get("cpu_instructions") if isinstance(baseline, dict) else None
            if (
                isinstance(cpu_baseline, bool)
                or not isinstance(cpu_baseline, int)
                or cpu_baseline <= 0
            ):
                report_errors.append(f"`{name}` has an invalid CPU baseline")
                status = "fail"
                delta = None
                failed += 1
            else:
                delta = (current["cpu_instructions"] - cpu_baseline) / cpu_baseline * 100
                if delta > threshold:
                    status = "fail"
                    failed += 1
                else:
                    status = "pass"
                    passed += 1
        results.append(
            {
                "function": name,
                "baseline": baseline.get("cpu_instructions") if isinstance(baseline, dict) else None,
                "current": current["cpu_instructions"] if current else None,
                "delta_percent": round(delta, 2) if delta is not None else None,
                "status": status,
            }
        )

    failed += len(report_errors)
    summary = {
        "pass": passed,
        "fail": failed,
        "skip": skipped,
        "threshold_percent": threshold,
        "results": results,
    }
    if args.summary_json:
        args.summary_json.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")

    lines = [
        "## ⛽ Gas Usage Report — Benchmark coverage",
        "",
        f"- Inventory: **{len(inventory)}**; baselines: **{len(baselines)}**; measurements: **{len(measured)}**",
        f"- Threshold: **+{threshold}% CPU instructions**",
        f"- Results: **{passed} passed**, **{failed} failed**, **{skipped} excluded**",
        "",
        "| Coverage check | Keys |",
        "|---|---|",
        f"| Missing baselines | {format_keys(missing_baselines - excluded)} |",
        f"| Missing measurements | {format_keys(missing_measurements - excluded)} |",
        f"| Duplicate baseline keys | {format_keys(set(duplicate_baselines))} |",
        f"| Duplicate measurement keys | {format_keys(set(duplicate_measurements))} |",
        f"| Duplicate inventory keys | {format_keys(set(duplicate_inventory))} |",
        f"| Obsolete baseline keys | {format_keys(obsolete_baselines - excluded)} |",
        f"| Unexpected measurements | {format_keys(unexpected_measurements - excluded)} |",
    ]
    if exclusions:
        lines.extend(["", "### Documented exclusions", "", "| Benchmark | Reason | Review by |", "|---|---|---|"])
        lines.extend(
            f"| `{name}` | {item['reason']} | {item['review_by']} |"
            for name, item in sorted(exclusions.items())
        )
    if report_errors:
        lines.extend(["", "### Errors", ""])
        lines.extend(f"- {error}" for error in report_errors)
    lines.extend(["", "| Benchmark | Baseline CPU | Current CPU | Delta | Status |", "|---|---:|---:|---:|:---:|"])
    for result in results:
        delta = f"{result['delta_percent']:+.2f}%" if result["delta_percent"] is not None else "—"
        baseline = result["baseline"] if result["baseline"] is not None else "—"
        current = result["current"] if result["current"] is not None else "—"
        lines.append(
            f"| `{result['function']}` | {baseline} | {current} | {delta} | {result['status']} |"
        )
    print("\n".join(lines))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
