#!/usr/bin/env python3
"""List the test IDs used in this repository (and, optionally, in Tabular Manner) and check they are well formed.

    WB-nnn  whitebox   @pytest.mark.test_id("WB-022") above the test function
    TC_nn   black-box  Case("TC_12", ...) in tests/blackbox/cases.py
    E2E-nn  Playwright start of the test title: test('E2E-08 creates a workspace ...')
    PF-nn   k6         scenario list at the top of tests/load/k6_tabular_hub.js
    UI-nn   Vitest     start of the test title: it('UI-05 writes simple arithmetic', ...)
    UT-nnn / IT-nnn    unit / integration tests of Tabular Manner, same marker as WB

Every test has an ID; --check also fails when a test has none.

Usage, from the repository root:

    python tests/list_ids.py                        # one line per ID: id, place, name
    python tests/list_ids.py --check                # exit 1 on a duplicate or malformed ID
    python tests/list_ids.py --manner ../tabular-manner
"""

import argparse
import ast
import re
import sys
from pathlib import Path

HUB = Path(__file__).resolve().parent.parent
FORMAT = re.compile(r"^(WB|UT|IT)-\d{3}$|^(E2E|PF|UI)-\d{2}$|^TC_\d{2}$")


def python_ids(root, folders):
    for folder in folders:
        for path in sorted((root / folder).rglob("test_*.py")):
            for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
                if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                    continue
                for dec in node.decorator_list:
                    if (
                        isinstance(dec, ast.Call)
                        and isinstance(dec.func, ast.Attribute)
                        and dec.func.attr == "test_id"
                        and dec.args
                        and isinstance(dec.args[0], ast.Constant)
                    ):
                        yield dec.args[0].value, str(path.relative_to(root)), node.name


def untagged(root, folders):
    """Test functions without a test_id marker."""
    for folder in folders:
        for path in sorted((root / folder).rglob("test_*.py")):
            tree = ast.parse(path.read_text(encoding="utf-8"))
            stack = [tree.body]
            while stack:
                for node in stack.pop():
                    if isinstance(node, ast.ClassDef):
                        stack.append(node.body)
                    elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and node.name.startswith("test"):
                        tagged = any(
                            isinstance(d, ast.Call) and isinstance(d.func, ast.Attribute) and d.func.attr == "test_id"
                            for d in node.decorator_list
                        )
                        if not tagged:
                            yield f"{path.relative_to(root)}::{node.name} has no test_id"


def ui_ids():
    for path in sorted((HUB / "client/src").rglob("*.test.ts")):
        for m in re.finditer(
            r"\bit(?:\.each\([^)]*\))?\(\s*[`'\"](?:(UI-\d+) )?([^`'\"]*)", path.read_text(encoding="utf-8")
        ):
            yield m.group(1) or "", str(path.relative_to(HUB)), m.group(2).strip()


def blackbox_ids():
    text = (HUB / "tests/blackbox/cases.py").read_text(encoding="utf-8")
    for m in re.finditer(r'Case\(\s*"(TC_\d+)",\s*"([^"]*)"', text):
        yield m.group(1), "tests/blackbox/cases.py", m.group(2)


def e2e_ids():
    for path in sorted((HUB / "tests/e2e/specs").glob("*.spec.ts")):
        for m in re.finditer(r"test\(\s*[`'\"]E2E-(\$\{[^}]*\}|\d+) ([^`'\"]*)", path.read_text(encoding="utf-8")):
            numbers = re.findall(r"'(\d+)'", m.group(1)) if m.group(1).startswith("$") else [m.group(1)]
            for n in numbers:
                yield f"E2E-{int(n):02d}", str(path.relative_to(HUB)), m.group(2).strip()


def k6_ids():
    for m in re.finditer(
        r"^//\s+(PF-\d+)\s+(\w+)", (HUB / "tests/load/k6_tabular_hub.js").read_text(encoding="utf-8"), re.M
    ):
        yield m.group(1), "tests/load/k6_tabular_hub.js", m.group(2)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--manner", type=Path, default=HUB.parent / "tabular-manner", help="Tabular Manner checkout")
    ap.add_argument("--check", action="store_true")
    a = ap.parse_args()
    rows = [*python_ids(HUB / "tests", ["whitebox"]), *blackbox_ids(), *e2e_ids(), *k6_ids(), *ui_ids()]
    missing = list(untagged(HUB / "tests", ["whitebox"]))
    if (a.manner / "tests").is_dir():
        rows += python_ids(a.manner / "tests", ["unit", "integration"])
        missing += untagged(a.manner / "tests", ["unit", "integration"])
    problems, seen = list(missing), {}
    for tid, where, name in rows:
        if not tid:
            problems.append(f"{where}: no id on {name!r}")
            continue
        if not FORMAT.match(tid):
            problems.append(f"{where}: malformed id {tid!r} ({name})")
        if tid in seen:
            problems.append(f"{where}: {tid} is already used in {seen[tid]}")
        seen.setdefault(tid, where)
    if a.check:
        print(f"{len(rows)} ids, {len(problems)} problem(s)")
        print("\n".join(f"  - {p}" for p in problems))
        sys.exit(1 if problems else 0)
    for tid, where, name in rows:
        print(f"{tid}\t{where}\t{name}")


if __name__ == "__main__":
    main()
