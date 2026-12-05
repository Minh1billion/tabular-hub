"""Render 7 do thi dong dieu khien (CFG) cua Chuong 5 ra anh PNG do phan giai cao de chen vao Word."""
from pathlib import Path
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch, Polygon, Ellipse, FancyArrowPatch

OUT_DIR = Path(r"V:\TLCN\tabular-hub\docs\cfg_images")
OUT_DIR.mkdir(parents=True, exist_ok=True)

plt.rcParams["font.sans-serif"] = ["DejaVu Sans", "Arial"]
plt.rcParams["axes.unicode_minus"] = False


def draw_cfg(filename: str, title: str, nodes: dict, edges: list, figsize=(10, 12)):
    """
    nodes: {id: (x, y, label, kind)}  kind in {'term', 'dec', 'stmt'}
    edges: [(u, v, label, rad)]
    """
    fig, ax = plt.subplots(figsize=figsize, dpi=200)
    ax.set_title(title, fontsize=13, fontweight="bold", pad=14, color="#1F4E78")
    ax.axis("off")

    xs = [p[0] for p in nodes.values()]
    ys = [p[1] for p in nodes.values()]
    ax.set_xlim(min(xs) - 2.2, max(xs) + 2.2)
    ax.set_ylim(min(ys) - 1.2, max(ys) + 1.2)

    # Ve canh truoc (zorder thap)
    for item in edges:
        u, v = item[0], item[1]
        lbl = item[2] if len(item) > 2 else ""
        rad = item[3] if len(item) > 3 else 0.0
        x1, y1 = nodes[u][0], nodes[u][1]
        x2, y2 = nodes[v][0], nodes[v][1]
        arrow = FancyArrowPatch(
            (x1, y1),
            (x2, y2),
            connectionstyle=f"arc3,rad={rad}",
            arrowstyle="-|>,head_length=6,head_width=3.5",
            color="#334155",
            lw=1.3,
            shrinkA=22,
            shrinkB=22,
            zorder=1,
        )
        ax.add_patch(arrow)
        if lbl:
            mx = (x1 + x2) / 2 + (rad * (y2 - y1) * 0.45)
            my = (y1 + y2) / 2 - (rad * (x2 - x1) * 0.45)
            ax.text(
                mx,
                my,
                lbl,
                fontsize=8.5,
                fontweight="bold",
                color="#B91C1C" if lbl == "F" else "#15803D",
                ha="center",
                va="center",
                bbox=dict(boxstyle="round,pad=0.15", fc="white", ec="none", alpha=0.85),
                zorder=4,
            )

    # Ve nut
    for nid, (x, y, label, kind) in nodes.items():
        if kind == "entry":
            patch = Ellipse((x, y), width=2.5, height=0.76, fc="#DCFCE7", ec="#15803D", lw=1.8, zorder=3)
            ax.add_patch(patch)
            text_color = "#14532D"
            weight = "bold"
        elif kind == "exit":
            patch = Ellipse((x, y), width=2.4, height=0.74, fc="#FEE2E2", ec="#B91C1C", lw=1.8, zorder=3)
            ax.add_patch(patch)
            text_color = "#7F1D1D"
            weight = "bold"
        elif kind == "dec":
            poly = Polygon(
                [(x, y + 0.52), (x + 1.45, y), (x, y - 0.52), (x - 1.45, y)],
                closed=True,
                fc="#FEF3C7",
                ec="#B45309",
                lw=1.5,
                zorder=3,
            )
            ax.add_patch(poly)
            text_color = "#0F172A"
            weight = "normal"
        else:
            patch = FancyBboxPatch(
                (x - 1.35, y - 0.36),
                2.7,
                0.72,
                boxstyle="round,pad=0.06,rounding_size=0.12",
                fc="#F8FAFC",
                ec="#475569",
                lw=1.3,
                zorder=3,
            )
            ax.add_patch(patch)
            text_color = "#0F172A"
            weight = "normal"
        ax.text(x, y, label, fontsize=8.0, fontweight=weight, ha="center", va="center", color=text_color, zorder=5)

    plt.tight_layout()
    out = OUT_DIR / filename
    fig.savefig(out, bbox_inches="tight", facecolor="white")
    plt.close(fig)
    print("Saved", out)


def main():
    # 1. WB-01: handle_webhook_event (N=20, E=28, V(G)=10)
    draw_cfg(
        "cfg_wb01_handle_webhook_event.png",
        "Hình 5.1: CFG handle_webhook_event (N=20, E=28, V(G)=10)",
        nodes={
            1: (0, 14, "1: Entry\nconstruct_event", "entry"),
            2: (0, 12.5, "2: D1\nevent đã xử lý?", "dec"),
            3: (4.0, 12.5, "3: return", "stmt"),
            4: (0, 11.0, "4: data = object", "stmt"),
            5: (0, 9.5, "5: D2\ncheckout.completed?", "dec"),
            6: (3.6, 9.5, "6: kích hoạt gói\ncommit", "stmt"),
            7: (0, 7.8, "7: D3\nsub created/updated?", "dec"),
            8: (3.6, 7.8, "8: D4\ntìm thấy sub?", "dec"),
            9: (6.8, 7.8, "9: tier_for_price", "stmt"),
            10: (6.8, 6.2, "10: D5\ntier hợp lệ?", "dec"),
            11: (9.6, 6.2, "11: sub.tier=tier", "stmt"),
            12: (6.8, 4.6, "12: cập nhật status\ncommit", "stmt"),
            13: (0, 5.8, "13: D6\nsub deleted?", "dec"),
            14: (3.4, 5.8, "14: D7\ntìm thấy sub?", "dec"),
            15: (3.4, 4.2, "15: hạ về free\ncanceled", "stmt"),
            16: (0, 3.8, "16: D8\npayment_failed?", "dec"),
            17: (0, 2.2, "17: D9\ntìm thấy sub?", "dec"),
            18: (3.2, 2.2, "18: status=past_due", "stmt"),
            19: (0, 0.5, "19: ghi ProcessedEvent\ncommit", "stmt"),
            20: (4.0, -1.0, "20: Exit", "exit"),
        },
        edges=[
            (1, 2), (2, 3, "T"), (3, 20, "", -0.25), (2, 4, "F"),
            (4, 5), (5, 6, "T"), (6, 19, "", -0.22), (5, 7, "F"),
            (7, 8, "T"), (8, 9, "T"), (8, 19, "F", -0.18),
            (9, 10), (10, 11, "T"), (11, 12), (10, 12, "F"), (12, 19, "", -0.12),
            (7, 13, "F"), (13, 14, "T"), (14, 15, "T"), (15, 19, "", -0.1), (14, 19, "F", -0.18),
            (13, 16, "F"), (16, 17, "T"), (17, 18, "T"), (18, 19), (17, 19, "F"),
            (16, 19, "F", 0.35), (19, 20),
        ],
        figsize=(12, 13),
    )

    # 2. WB-02: confirm_upload (N=13, E=16, V(G)=5)
    draw_cfg(
        "cfg_wb02_confirm_upload.png",
        "Hình 5.2: CFG confirm_upload (N=13, E=16, V(G)=5)",
        nodes={
            1: (0, 10, "1: Entry\nget_run", "entry"),
            2: (0, 8.6, "2: D1\nrun None / != import?", "dec"),
            3: (3.8, 8.6, "3: raise 404", "stmt"),
            4: (0, 7.1, "4: D2\nfile không tồn tại?", "dec"),
            5: (3.8, 7.1, "5: raise 400", "stmt"),
            6: (0, 5.7, "6: limits, upload_size", "stmt"),
            7: (0, 4.3, "7: D3\nsize > max_file?", "dec"),
            8: (3.8, 4.3, "8: xóa staging\nraise 413", "stmt"),
            9: (0, 2.9, "9: current_usage", "stmt"),
            10: (0, 1.5, "10: D4\nusage+size > max_total?", "dec"),
            11: (3.8, 1.5, "11: xóa staging\nraise 413", "stmt"),
            12: (0, 0.0, "12: mark_queued, enqueue\nreturn run", "stmt"),
            13: (3.8, -1.2, "13: Exit", "exit"),
        },
        edges=[
            (1, 2), (2, 3, "T"), (3, 13, "", -0.25), (2, 4, "F"),
            (4, 5, "T"), (5, 13, "", -0.2), (4, 6, "F"),
            (6, 7), (7, 8, "T"), (8, 13, "", -0.15), (7, 9, "F"),
            (9, 10), (10, 11, "T"), (11, 13), (10, 12, "F"), (12, 13),
        ],
        figsize=(9, 11),
    )

    # 3. WB-03: request_cancel_run (N=13, E=16, V(G)=5)
    draw_cfg(
        "cfg_wb03_request_cancel_run.png",
        "Hình 5.3: CFG request_cancel_run (N=13, E=16, V(G)=5)",
        nodes={
            1: (0, 9.5, "1: Entry", "entry"),
            2: (0, 8.1, "2: D1\nstatus == cancelling?", "dec"),
            3: (4.2, 8.1, "3: return run", "stmt"),
            4: (0, 6.5, "4: D2\nstatus == queued?", "dec"),
            5: (-3.2, 5.0, "5: update -> cancelled", "stmt"),
            6: (0.8, 5.0, "6: D3\nstatus == running?", "dec"),
            7: (-0.5, 3.5, "7: update -> cancelling", "stmt"),
            8: (3.8, 3.5, "8: raise ConflictError", "stmt"),
            9: (-1.8, 2.0, "9: commit, refresh", "stmt"),
            10: (-1.8, 0.5, "10: D4\nupdated == 0?", "dec"),
            11: (1.8, 0.5, "11: raise ConflictError", "stmt"),
            12: (-1.8, -1.0, "12: return run", "stmt"),
            13: (3.8, -1.0, "13: Exit", "exit"),
        },
        edges=[
            (1, 2), (2, 3, "T"), (3, 13, "", -0.15), (2, 4, "F"),
            (4, 5, "T"), (5, 9), (4, 6, "F"),
            (6, 7, "T"), (7, 9), (6, 8, "F"), (8, 13),
            (9, 10), (10, 11, "T"), (11, 13), (10, 12, "F"), (12, 13),
        ],
        figsize=(10, 10),
    )

    # 4. WB-04: _should_persist_progress (N=19, E=23, V(G)=6)
    draw_cfg(
        "cfg_wb04_should_persist_progress.png",
        "Hình 5.4: CFG _should_persist_progress (N=19, E=23, V(G)=6)",
        nodes={
            1: (0, 13.5, "1: Entry\nnode_id", "entry"),
            2: (0, 12.1, "2: D1\nnode_id is None?", "dec"),
            3: (4.2, 12.1, "3: return True", "stmt"),
            4: (0, 10.7, "4: now, processed, total", "stmt"),
            5: (0, 9.3, "5: D2\ntính được percent?", "dec"),
            6: (-2.5, 8.0, "6: percent = p/t*100", "stmt"),
            7: (2.5, 8.0, "7: percent = None", "stmt"),
            8: (0, 6.7, "8: last = state.get", "stmt"),
            9: (0, 5.3, "9: D3\nlast is None?", "dec"),
            10: (4.2, 5.3, "10: lưu state\nreturn True", "stmt"),
            11: (0, 3.9, "11: last_ts, elapsed", "stmt"),
            12: (0, 2.5, "12: D4\ntính được delta?", "dec"),
            13: (-2.5, 1.2, "13: delta = p - last_p", "stmt"),
            14: (2.5, 1.2, "14: delta = None", "stmt"),
            15: (0, -0.1, "15: tính should_persist", "stmt"),
            16: (0, -1.5, "16: D5\nshould_persist?", "dec"),
            17: (-2.8, -2.8, "17: cập nhật state", "stmt"),
            18: (0, -3.9, "18: return should_persist", "stmt"),
            19: (4.2, -3.9, "19: Exit", "exit"),
        },
        edges=[
            (1, 2), (2, 3, "T"), (3, 19, "", -0.12), (2, 4, "F"),
            (4, 5), (5, 6, "T"), (5, 7, "F"), (6, 8), (7, 8),
            (8, 9), (9, 10, "T"), (10, 19, "", -0.12), (9, 11, "F"),
            (11, 12), (12, 13, "T"), (12, 14, "F"), (13, 15), (14, 15),
            (15, 16), (16, 17, "T"), (17, 18), (16, 18, "F"), (18, 19),
        ],
        figsize=(10, 13),
    )

    # 5. WB-05: is_web_supported (N=11, E=14, V(G)=5)
    draw_cfg(
        "cfg_wb05_is_web_supported.png",
        "Hình 5.5: CFG is_web_supported (N=11, E=14, V(G)=5)",
        nodes={
            1: (0, 8.5, "1: Entry\noverride = get(key)", "entry"),
            2: (0, 7.1, "2: D1\noverride != None?", "dec"),
            3: (3.8, 7.1, "3: return override", "stmt"),
            4: (0, 5.6, "4: D2\ncategory != io?", "dec"),
            5: (3.8, 5.6, "5: return True", "stmt"),
            6: (0, 4.1, "6: D3\nUNSAFE_CONTEXT?", "dec"),
            7: (3.8, 4.1, "7: return False", "stmt"),
            8: (0, 2.6, "8: D4\nUNSAFE_FIELDS?", "dec"),
            9: (3.8, 2.6, "9: return False", "stmt"),
            10: (0, 1.1, "10: return True", "stmt"),
            11: (3.8, -0.2, "11: Exit", "exit"),
        },
        edges=[
            (1, 2), (2, 3, "T"), (3, 11, "", -0.22), (2, 4, "F"),
            (4, 5, "T"), (5, 11, "", -0.18), (4, 6, "F"),
            (6, 7, "T"), (7, 11, "", -0.12), (6, 8, "F"),
            (8, 9, "T"), (9, 11), (8, 10, "F"), (10, 11),
        ],
        figsize=(8.5, 9.5),
    )

    # 6a. WB-06A: _extract_token (N=7, E=8, V(G)=3)
    draw_cfg(
        "cfg_wb06a_extract_token.png",
        "Hình 5.6a: CFG _extract_token (N=7, E=8, V(G)=3)",
        nodes={
            1: (0, 6.0, "1: Entry", "entry"),
            2: (0, 4.6, "2: D1\ncó cookie token?", "dec"),
            3: (3.6, 4.6, "3: return cookie_token", "stmt"),
            4: (0, 3.0, "4: D2\ncó header Bearer?", "dec"),
            5: (3.6, 3.0, "5: return header[7:]", "stmt"),
            6: (0, 1.4, "6: return query token", "stmt"),
            7: (3.6, 0.2, "7: Exit", "exit"),
        },
        edges=[
            (1, 2), (2, 3, "T"), (3, 7, "", -0.18), (2, 4, "F"),
            (4, 5, "T"), (5, 7), (4, 6, "F"), (6, 7),
        ],
        figsize=(8, 7),
    )

    # 6b. WB-06B: get_current_user (N=11, E=13, V(G)=4)
    draw_cfg(
        "cfg_wb06b_get_current_user.png",
        "Hình 5.6b: CFG get_current_user (N=11, E=13, V(G)=4)",
        nodes={
            1: (0, 8.8, "1: Entry\n_extract_token", "entry"),
            2: (0, 7.4, "2: D1\nkhông có token?", "dec"),
            3: (3.8, 7.4, "3: raise 401\nNot authenticated", "stmt"),
            4: (0, 6.0, "4: decode_access_token", "stmt"),
            5: (0, 4.6, "5: D2\nuser_id rỗng?", "dec"),
            6: (3.8, 4.6, "6: raise 401\nInvalid/expired", "stmt"),
            7: (0, 3.2, "7: query User", "stmt"),
            8: (0, 1.8, "8: D3\nkhông có user?", "dec"),
            9: (3.8, 1.8, "9: raise 401\nUser not found", "stmt"),
            10: (0, 0.3, "10: return user", "stmt"),
            11: (3.8, -0.9, "11: Exit", "exit"),
        },
        edges=[
            (1, 2), (2, 3, "T"), (3, 11, "", -0.2), (2, 4, "F"),
            (4, 5), (5, 6, "T"), (6, 11, "", -0.14), (5, 7, "F"),
            (7, 8), (8, 9, "T"), (9, 11), (8, 10, "F"), (10, 11),
        ],
        figsize=(8.5, 9.5),
    )


if __name__ == "__main__":
    main()
