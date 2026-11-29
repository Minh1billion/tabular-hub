"""Chay toan bo 39 black-box test case va xuat file Excel dung format cua mau Final testing project.xlsx."""
import datetime
import math
import sys
from copy import copy
from pathlib import Path

import openpyxl
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side

# Dam bao import duoc `tests.blackbox.cases` khi chay truc tiep
SERVER_DIR = Path(__file__).resolve().parents[2]
if str(SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(SERVER_DIR))

from tests.blackbox import cases  # noqa: E402

TEMPLATE_PATH = Path(r"V:\Hoc tap\HK2-Nam3\Final Project Testing\Final testing project.xlsx")
OUTPUT_PATH = Path(r"V:\TLCN\tabular-hub\docs\TabularHub_Blackbox_TestCases.xlsx")

CREATED_BY = "Thế Vinh"
REVIEWED_BY = "NQ Minh"
TESTER_NAME = "Thế Vinh"
VERSION = "1.0"
DATE_TESTED = datetime.datetime(2026, 11, 26)


def _est_height(texts_and_widths, min_h=22, line_h=15):
    lines = 1
    for txt, chars_per_line in texts_and_widths:
        if not txt:
            continue
        s = str(txt)
        cnt = sum(max(1, math.ceil(len(part) / chars_per_line)) for part in s.splitlines())
        lines = max(lines, cnt)
    return max(min_h, lines * line_h + 6)


def _copy_cell_style(src, dst):
    if src.has_style:
        dst.font = copy(src.font)
        dst.border = copy(src.border)
        dst.fill = copy(src.fill)
        dst.number_format = src.number_format
        dst.protection = copy(src.protection)
        dst.alignment = copy(src.alignment)


def fill_sheet(ws, case: cases.Case):
    # Xoa merge cu o vung ket qua step (I18:K20 trong template) de moi buoc co 1 o trang thai rieng
    for rng in list(ws.merged_cells.ranges):
        if rng.min_col == 9 and rng.max_col == 11 and rng.min_row >= 18:
            ws.unmerge_cells(str(rng))

    ws["C1"] = case.id
    ws["F1"] = case.desc
    ws["C2"] = CREATED_BY
    ws["F2"] = REVIEWED_BY
    ws["J2"] = VERSION

    ws["C6"] = TESTER_NAME
    ws["F6"] = DATE_TESTED
    ws["F6"].number_format = "dd/mm/yyyy"
    ws["J6"] = case.result

    # Xoa du lieu cu o Prerequisites (9..13) va Test Data (9..13)
    for idx in range(5):
        r = 9 + idx
        if idx < len(case.prereqs):
            ws[f"A{r}"] = idx + 1
            ws[f"B{r}"] = case.prereqs[idx]
        else:
            ws[f"A{r}"] = None
            ws[f"B{r}"] = None

        if idx < len(case.data):
            ws[f"F{r}"] = idx + 1
            ws[f"G{r}"] = case.data[idx]
        else:
            ws[f"F{r}"] = None
            ws[f"G{r}"] = None

        ws[f"B{r}"].alignment = Alignment(wrap_text=True, vertical="center")
        ws[f"G{r}"].alignment = Alignment(wrap_text=True, vertical="center")
        ws.row_dimensions[r].height = _est_height(
            [(ws[f"B{r}"].value, 42), (ws[f"G{r}"].value, 46)], min_h=20
        )

    # Dien cac buoc (rows 18..23)
    base_style_row = 18
    for idx in range(6):
        r = 18 + idx
        ws.merge_cells(start_row=r, start_column=9, end_row=r, end_column=11)
        # Copy vien cho o I..K
        for col in range(9, 12):
            _copy_cell_style(ws.cell(base_style_row, 9), ws.cell(r, col))

        if idx < len(case.steps):
            st = case.steps[idx]
            ws[f"A{r}"] = idx + 1
            ws[f"B{r}"] = st.details
            ws[f"D{r}"] = st.expected
            ws[f"F{r}"] = st.actual
            ws[f"I{r}"] = st.status
        else:
            ws[f"A{r}"] = None
            ws[f"B{r}"] = None
            ws[f"D{r}"] = None
            ws[f"F{r}"] = None
            ws[f"I{r}"] = None

        for col_letter in ("B", "D", "F"):
            ws[f"{col_letter}{r}"].alignment = Alignment(wrap_text=True, vertical="center")
        ws[f"I{r}"].alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        ws.row_dimensions[r].height = _est_height(
            [(ws[f"B{r}"].value, 28), (ws[f"D{r}"].value, 30), (ws[f"F{r}"].value, 36)], min_h=24
        )

    # Can chinh lai chieu cao dong mo ta
    ws["F1"].alignment = Alignment(wrap_text=True, vertical="center")
    ws.row_dimensions[1].height = _est_height([(case.desc, 60)], min_h=24)


def add_summary_sheet(wb, results: list[cases.Case]):
    ws = wb.create_sheet(title="Summary", index=0)
    headers = ["STT", "Test Case ID", "Mô tả", "Kỹ thuật kiểm thử", "Số bước", "Kết quả", "Người tạo", "Người review"]
    thin = Side(style="thin", color="888888")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)
    hdr_fill = PatternFill("solid", fgColor="1F4E78")
    hdr_font = Font(bold=True, color="FFFFFF")

    ws.append(headers)
    for col in range(1, len(headers) + 1):
        cell = ws.cell(1, col)
        cell.fill = hdr_fill
        cell.font = hdr_font
        cell.border = border
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    ws.row_dimensions[1].height = 24

    fills = {
        "Pass": PatternFill("solid", fgColor="E2EFDA"),
        "Fail": PatternFill("solid", fgColor="FCE4D6"),
        "Not Executed": PatternFill("solid", fgColor="EDEDED"),
    }

    for i, c in enumerate(results, start=1):
        row = [i, c.id, c.desc, c.technique, len(c.steps), c.result, CREATED_BY, REVIEWED_BY]
        ws.append(row)
        r = i + 1
        for col in range(1, len(headers) + 1):
            cell = ws.cell(r, col)
            cell.border = border
            cell.alignment = Alignment(
                horizontal="center" if col in (1, 2, 5, 6, 7, 8) else "left",
                vertical="center",
                wrap_text=True,
            )
            if col == 6 and c.result in fills:
                cell.fill = fills[c.result]
        ws.row_dimensions[r].height = _est_height([(c.desc, 55), (c.technique, 28)], min_h=20)

    widths = {1: 6, 2: 13, 3: 58, 4: 32, 5: 10, 6: 14, 7: 12, 8: 12}
    for col, w in widths.items():
        ws.column_dimensions[openpyxl.utils.get_column_letter(col)].width = w


def main():
    h = cases.Harness()
    results: list[cases.Case] = []
    try:
        for fn in cases.CASES:
            h.reset()
            results.append(fn(h))
    finally:
        h.close()

    wb = openpyxl.load_workbook(TEMPLATE_PATH)
    # Giu lai duy nhat sheet Testcase_01 lam khuon mau, xoa cac sheet khac
    template_ws = wb["Testcase_01"]
    for name in list(wb.sheetnames):
        if name != "Testcase_01":
            del wb[name]

    for idx, case in enumerate(results, start=1):
        if idx == 1:
            ws = template_ws
        else:
            ws = wb.copy_worksheet(template_ws)
            ws.title = f"Testcase_{idx:02d}"
        fill_sheet(ws, case)

    add_summary_sheet(wb, results)
    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    wb.save(OUTPUT_PATH)

    passed = sum(1 for c in results if c.result == "Pass")
    failed = [c for c in results if c.result == "Fail"]
    not_exec = sum(1 for c in results if c.result == "Not Executed")
    print(f"Exported {len(results)} test cases to {OUTPUT_PATH}")
    print(f"Pass: {passed} | Fail: {len(failed)} | Not Executed: {not_exec}")
    for c in failed:
        print(f"  FAIL {c.id}: {c.desc}")
        for i, s in enumerate(c.steps, 1):
            if not s.ok:
                print(f"    Step {i}: expected={s.expected} | actual={s.actual}")


if __name__ == "__main__":
    main()
