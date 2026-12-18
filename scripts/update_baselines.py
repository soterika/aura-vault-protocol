#!/usr/bin/env python3
"""Update gas baseline values from an NDJSON measurement file."""

import argparse
import json
import sys
from datetime import date
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baselines", type=Path, required=True)
    parser.add_argument("--measurements", type=Path, required=True)
    args = parser.parse_args()

    try:
        document = json.loads(args.baselines.read_text(encoding="utf-8"))
        measurement_lines = args.measurements.read_text(encoding="utf-8").splitlines()
    except (OSError, json.JSONDecodeError) as error:
        print(f"Unable to load gas baseline input: {error}", file=sys.stderr)
        return 2
    if not isinstance(document, dict) or not isinstance(document.get("baselines"), dict):
        print("Baseline document must contain a `baselines` object.", file=sys.stderr)
        return 2

    updates = {}
    for line_number, line in enumerate(measurement_lines, start=1):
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
                or cpu <= 0
                or isinstance(memory, bool)
                or not isinstance(memory, int)
                or memory < 0
            ):
                raise ValueError("invalid function name or measurement values")
        except (json.JSONDecodeError, KeyError, TypeError, ValueError) as error:
            print(f"Invalid measurement on line {line_number}: {error}", file=sys.stderr)
            return 2
        if name in updates:
            print(f"Duplicate measurement for {name!r}.", file=sys.stderr)
            return 2
        updates[name] = {"cpu_instructions": cpu, "memory_bytes": memory}

    if not updates:
        print("No gas measurements were supplied.", file=sys.stderr)
        return 2

    document["baselines"].update(updates)
    document["_updated"] = date.today().isoformat()
    args.baselines.write_text(json.dumps(document, indent=2) + "\n", encoding="utf-8")
    print(f"Updated {len(updates)} gas baselines in {args.baselines}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
