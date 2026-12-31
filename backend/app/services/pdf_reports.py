"""Zero-dependency, print-ready PDF 1.4 report exporter for PlateWise managers."""

from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone
from typing import Literal

from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from ..database import ensure_utc
from ..models import (
    CanteenSharedPass,
    CanteenTransaction,
    Complaint,
    Ingredient,
    Meal,
    MealCheckin,
    MealPoll,
    MealPollVote,
    MealPreference,
    MealRating,
    SurplusAlert,
    User,
    WasteLog,
)
from ..schedules import IST, format_ist_datetime, ist_today
from .complaints import auto_escalate_overdue_complaints

ReportType = Literal["meals_polls", "canteen_ledger", "issues_sla", "executive_summary"]

# A4 portrait in points (72 pt = 1 inch)
_PAGE_W = 595.28
_PAGE_H = 841.89
_MARGIN_X = 36.0
_CONTENT_W = _PAGE_W - 2 * _MARGIN_X


def _pdf_escape(text: str) -> str:
    """Sanitize text for standard PDF Type1 Helvetica (WinAnsi/ASCII) and escape parens."""
    cleaned = (
        str(text or "")
        .replace("₹", "Rs. ")
        .replace("\u2014", "-")
        .replace("–", "-")
        .replace("·", "|")
        .replace("’", "'")
        .replace("‘", "'")
        .replace("“", '"')
        .replace("”", '"')
        .replace("\r", " ")
        .replace("\n", " ")
    )
    ascii_safe = cleaned.encode("ascii", "replace").decode("ascii")
    return ascii_safe.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _fmt_rs(paise: int) -> str:
    sign = "-" if paise < 0 else ""
    abs_p = abs(int(paise))
    return f"{sign}Rs. {abs_p // 100}.{abs_p % 100:02d}"


def _truncate(text: str, max_chars: int) -> str:
    s = str(text or "").strip()
    if len(s) <= max_chars:
        return s
    return s[: max(1, max_chars - 3)] + "..."


class _PdfBuilder:
    """Minimal multi-page PDF 1.4 writer with emerald header, KPI boxes, and tables."""

    def __init__(self, title: str, subtitle: str, generated_label: str) -> None:
        self.title = title
        self.subtitle = subtitle
        self.generated_label = generated_label
        self.pages: list[list[str]] = []
        self._cur: list[str] = []
        self.y = 0.0
        self._new_page(first=True)

    def _new_page(self, *, first: bool = False) -> None:
        if self._cur:
            self.pages.append(self._cur)
        self._cur = []
        # Deep Emerald header bar (#059669 -> 0.020, 0.588, 0.412)
        bar_h = 68.0 if first else 42.0
        self._rect(0, _PAGE_H - bar_h, _PAGE_W, bar_h, fill=(0.020, 0.588, 0.412))
        if first:
            self._text(_MARGIN_X, _PAGE_H - 30, "PLATEWISE REPORT", size=9, bold=True, color=(0.86, 0.99, 0.94))
            self._text(_MARGIN_X, _PAGE_H - 50, self.title, size=17, bold=True, color=(1, 1, 1))
            self._text(
                _PAGE_W - _MARGIN_X - 200,
                _PAGE_H - 30,
                self.generated_label,
                size=8,
                color=(0.90, 0.99, 0.95),
            )
            self._text(
                _MARGIN_X,
                _PAGE_H - bar_h - 18,
                self.subtitle,
                size=9,
                color=(0.34, 0.33, 0.31),
            )
            self.y = _PAGE_H - bar_h - 34
        else:
            self._text(_MARGIN_X, _PAGE_H - 26, self.title, size=11, bold=True, color=(1, 1, 1))
            self.y = _PAGE_H - bar_h - 22

    def _rect(
        self,
        x: float,
        y: float,
        w: float,
        h: float,
        *,
        fill: tuple[float, float, float] | None = None,
        stroke: tuple[float, float, float] | None = None,
        line_w: float = 0.6,
    ) -> None:
        cmds: list[str] = []
        if fill is not None:
            cmds.append(f"{fill[0]:.3f} {fill[1]:.3f} {fill[2]:.3f} rg")
        if stroke is not None:
            cmds.append(f"{stroke[0]:.3f} {stroke[1]:.3f} {stroke[2]:.3f} RG {line_w:.2f} w")
        op = "B" if (fill and stroke) else ("f" if fill else "S")
        cmds.append(f"{x:.2f} {y:.2f} {w:.2f} {h:.2f} re {op}")
        self._cur.append(" ".join(cmds))

    def _text(
        self,
        x: float,
        y: float,
        text: str,
        *,
        size: float = 8.5,
        bold: bool = False,
        color: tuple[float, float, float] = (0.11, 0.10, 0.09),
    ) -> None:
        font_name = "/F2" if bold else "/F1"
        self._cur.append(
            f"BT {color[0]:.3f} {color[1]:.3f} {color[2]:.3f} rg "
            f"{font_name} {size:.1f} Tf 1 0 0 1 {x:.2f} {y:.2f} Tm ({_pdf_escape(text)}) Tj ET"
        )

    def add_kpis(self, kpis: list[tuple[str, str]]) -> None:
        if not kpis:
            return
        gap = 8.0
        box_w = (_CONTENT_W - gap * (len(kpis) - 1)) / len(kpis)
        box_h = 46.0
        top = self.y
        for idx, (label, val) in enumerate(kpis):
            bx = _MARGIN_X + idx * (box_w + gap)
            self._rect(bx, top - box_h, box_w, box_h, fill=(0.98, 0.98, 0.976), stroke=(0.906, 0.898, 0.894))
            self._text(bx + 9, top - 16, label.upper(), size=6.8, bold=True, color=(0.45, 0.43, 0.40))
            self._text(bx + 9, top - 35, _truncate(val, 22), size=13, bold=True, color=(0.020, 0.470, 0.341))
        self.y = top - box_h - 18

    def add_section_title(self, heading: str) -> None:
        if self.y < 90:
            self._new_page()
        self._text(_MARGIN_X, self.y, heading, size=10.5, bold=True, color=(0.11, 0.10, 0.09))
        self.y -= 8
        self._rect(_MARGIN_X, self.y, _CONTENT_W, 0.8, fill=(0.85, 0.84, 0.82))
        self.y -= 10

    def add_table(
        self,
        columns: list[tuple[str, float, int]],
        rows: list[list[str]],
        empty_message: str = "No records found for this date range.",
    ) -> None:
        """columns = list of (header, relative_width_pts, max_chars)."""
        row_h = 18.0
        header_h = 20.0

        def draw_header() -> None:
            self._rect(_MARGIN_X, self.y - header_h, _CONTENT_W, header_h, fill=(0.94, 0.94, 0.93), stroke=(0.86, 0.85, 0.84))
            cx = _MARGIN_X + 5
            for hdr, width, _ in columns:
                self._text(cx, self.y - 13, hdr, size=7.2, bold=True, color=(0.30, 0.28, 0.26))
                cx += width
            self.y -= header_h

        if self.y < 100:
            self._new_page()
        draw_header()

        if not rows:
            self._rect(_MARGIN_X, self.y - 24, _CONTENT_W, 24, stroke=(0.90, 0.89, 0.88))
            self._text(_MARGIN_X + 8, self.y - 15, empty_message, size=8.0, color=(0.45, 0.43, 0.40))
            self.y -= 36
            return

        for idx, row in enumerate(rows):
            if self.y < 58:
                self._new_page()
                draw_header()
            if idx % 2 == 1:
                self._rect(_MARGIN_X, self.y - row_h, _CONTENT_W, row_h, fill=(0.985, 0.985, 0.98))
            cx = _MARGIN_X + 5
            for col_idx, (_, width, max_chars) in enumerate(columns):
                val = row[col_idx] if col_idx < len(row) else ""
                self._text(cx, self.y - 12.2, _truncate(val, max_chars), size=7.5, color=(0.15, 0.14, 0.13))
                cx += width
            self._rect(_MARGIN_X, self.y - row_h, _CONTENT_W, 0.4, fill=(0.91, 0.90, 0.89))
            self.y -= row_h
        self.y -= 14

    def build(self) -> bytes:
        if self._cur:
            self.pages.append(self._cur)
            self._cur = []

        total_pages = len(self.pages)
        # Stamp page footers
        for page_idx, ops in enumerate(self.pages, start=1):
            ops.append(
                f"BT 0.450 0.430 0.400 rg /F1 7.5 Tf 1 0 0 1 {_MARGIN_X:.2f} 22.00 Tm "
                f"({_pdf_escape('PlateWise Hostel & Day Scholar Management')}) Tj ET"
            )
            ops.append(
                f"BT 0.450 0.430 0.400 rg /F1 7.5 Tf 1 0 0 1 {_PAGE_W - _MARGIN_X - 58:.2f} 22.00 Tm "
                f"({_pdf_escape(f'Page {page_idx} of {total_pages}')}) Tj ET"
            )

        objects: list[bytes] = []

        def add_obj(body: bytes) -> int:
            objects.append(body)
            return len(objects)

        catalog_id = add_obj(b"")  # placeholder 1
        pages_id = add_obj(b"")    # placeholder 2
        font_regular = add_obj(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
        font_bold = add_obj(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>")

        page_ids: list[int] = []
        for ops in self.pages:
            stream = "\n".join(ops).encode("ascii", "replace")
            content_id = add_obj(
                f"<< /Length {len(stream)} >>\nstream\n".encode("ascii")
                + stream
                + b"\nendstream"
            )
            page_id = add_obj(
                f"<< /Type /Page /Parent {pages_id} 0 R "
                f"/MediaBox [0 0 {_PAGE_W:.2f} {_PAGE_H:.2f}] "
                f"/Resources << /Font << /F1 {font_regular} 0 R /F2 {font_bold} 0 R >> >> "
                f"/Contents {content_id} 0 R >>".encode("ascii")
            )
            page_ids.append(page_id)

        kids = " ".join(f"{pid} 0 R" for pid in page_ids)
        objects[catalog_id - 1] = f"<< /Type /Catalog /Pages {pages_id} 0 R >>".encode("ascii")
        objects[pages_id - 1] = f"<< /Type /Pages /Kids [{kids}] /Count {len(page_ids)} >>".encode("ascii")

        out = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
        offsets: list[int] = [0]
        for idx, body in enumerate(objects, start=1):
            offsets.append(len(out))
            out.extend(f"{idx} 0 obj\n".encode("ascii"))
            out.extend(body)
            out.extend(b"\nendobj\n")

        xref_pos = len(out)
        out.extend(f"xref\n0 {len(objects) + 1}\n".encode("ascii"))
        out.extend(b"0000000000 65535 f \n")
        for off in offsets[1:]:
            out.extend(f"{off:010d} 00000 n \n".encode("ascii"))

        out.extend(
            f"trailer\n<< /Size {len(objects) + 1} /Root {catalog_id} 0 R >>\n"
            f"startxref\n{xref_pos}\n%%EOF\n".encode("ascii")
        )
        return bytes(out)


def _date_bounds_utc(from_date: date, to_date: date) -> tuple[datetime, datetime]:
    start_ist = datetime.combine(from_date, time.min, tzinfo=IST)
    end_ist = datetime.combine(to_date + timedelta(days=1), time.min, tzinfo=IST)
    return start_ist.astimezone(timezone.utc), end_ist.astimezone(timezone.utc)


def generate_manager_report_pdf(
    db: Session,
    report_type: ReportType,
    from_date: date,
    to_date: date,
    now_utc: datetime | None = None,
) -> bytes:
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    start_utc, end_utc = _date_bounds_utc(from_date, to_date)
    range_label = f"Date Range: {from_date.isoformat()} to {to_date.isoformat()} (IST)"
    gen_label = f"Generated: {format_ist_datetime(effective_now)}"

    if report_type == "executive_summary":
        auto_escalate_overdue_complaints(db, now_utc=effective_now)
        builder = _PdfBuilder(
            "Executive Summary (Dean / Principal)",
            f"{range_label} | Non-PII Institutional Overview",
            gen_label,
        )
        hostel_cnt = int(
            db.execute(select(func.count(User.id)).where(User.role == "student")).scalar_one()
        )
        ds_cnt = int(
            db.execute(select(func.count(User.id)).where(User.role == "day_scholar")).scalar_one()
        )
        meals_in_range = (
            db.execute(select(Meal.id).where(Meal.meal_date >= from_date, Meal.meal_date <= to_date))
            .scalars()
            .all()
        )
        served_cnt = 0
        skipped_cnt = 0
        if meals_in_range:
            served_cnt = int(
                db.execute(
                    select(func.count(MealCheckin.id)).where(MealCheckin.meal_id.in_(meals_in_range))
                ).scalar_one()
            )
            skipped_cnt = int(
                db.execute(
                    select(func.count(MealPreference.id)).where(
                        MealPreference.meal_id.in_(meals_in_range),
                        MealPreference.status == "skipped",
                    )
                ).scalar_one()
            )
        est_avoided_kg = round(skipped_cnt * 0.35, 1)
        est_savings_paise = skipped_cnt * 3500  # Illustrative avg ₹35/meal avoided estimate.

        rating_row = db.execute(
            select(func.count(MealRating.id), func.avg(MealRating.rating)).where(
                MealRating.created_at >= start_utc, MealRating.created_at < end_utc
            )
        ).first()
        rating_cnt = int(rating_row[0] or 0) if rating_row else 0
        avg_rating_str = f"{float(rating_row[1]):.2f} / 5" if (rating_row and rating_row[1] is not None) else "No ratings yet"

        waste_rows_exec = db.execute(
            select(func.coalesce(func.sum(WasteLog.cooked_kg), 0), func.coalesce(func.sum(WasteLog.leftover_kg), 0))
            .join(Meal, Meal.id == WasteLog.meal_id)
            .where(Meal.meal_date >= from_date, Meal.meal_date <= to_date)
        ).first()
        total_cooked = float(waste_rows_exec[0] or 0) if waste_rows_exec else 0.0
        total_leftover = float(waste_rows_exec[1] or 0) if waste_rows_exec else 0.0
        waste_pct_str = f"{(total_leftover / total_cooked) * 100:.1f}%" if total_cooked > 0 else "No logs"

        active_g = int(
            db.execute(select(func.count(Complaint.id)).where(Complaint.status != "resolved")).scalar_one()
        )
        overdue_g = int(
            db.execute(
                select(func.count(Complaint.id)).where(
                    Complaint.status.in_(("escalated_overdue", "escalated_warden", "escalated_fscw"))
                )
            ).scalar_one()
        )
        resolved_g = int(
            db.execute(select(func.count(Complaint.id)).where(Complaint.status == "resolved")).scalar_one()
        )
        donated_alerts = int(
            db.execute(
                select(func.count(SurplusAlert.id)).where(
                    SurplusAlert.created_at >= start_utc, SurplusAlert.created_at < end_utc
                )
            ).scalar_one()
        )
        donated_plates = int(
            db.execute(
                select(func.coalesce(func.sum(SurplusAlert.available_plates), 0)).where(
                    SurplusAlert.created_at >= start_utc, SurplusAlert.created_at < end_utc
                )
            ).scalar_one()
        )
        inv_total = int(db.execute(select(func.count(Ingredient.id))).scalar_one())
        inv_low = int(
            db.execute(
                select(func.count(Ingredient.id)).where(Ingredient.current_stock <= Ingredient.reorder_level)
            ).scalar_one()
        )
        today_ist_d = ist_today(effective_now)
        inv_expiring = int(
            db.execute(
                select(func.count(Ingredient.id)).where(
                    Ingredient.expiry_date.is_not(None),
                    Ingredient.expiry_date <= today_ist_d + timedelta(days=3),
                )
            ).scalar_one()
        )

        builder.add_kpis(
            [
                ("Students (HS / DS)", f"{hostel_cnt} / {ds_cnt}"),
                ("Served / Skipped", f"{served_cnt} / {skipped_cnt}"),
                ("Est. Waste Avoided", f"{est_avoided_kg} kg (est.)"),
                ("Meal Satisfaction", avg_rating_str),
            ]
        )
        builder.add_section_title("Operational & Sustainability Summary (No Individual PII)")
        builder.add_table(
            [("METRIC", 220, 46), ("VALUE", 140, 26), ("BASIS / NOTE", 162, 34)],
            [
                ["Scheduled Meals in Period", str(len(meals_in_range)), "IST calendar window"],
                ["Logged Cooked vs Leftover", f"{total_cooked:.1f} / {total_leftover:.1f} kg", f"Waste share: {waste_pct_str}"],
                ["Est. Skip Cost Savings (est.)", _fmt_rs(est_savings_paise), "Skipped x Rs. 35 avg (estimate)"],
                ["Verified Meal Ratings", str(rating_cnt), "Check-in gated only (no fakes)"],
                ["Active / Overdue Grievances", f"{active_g} / {overdue_g}", f"Resolved total: {resolved_g}"],
                ["Food Donation Alerts", f"{donated_alerts} alerts", f"{donated_plates} plates offered"],
                ["Inventory Items / Low Stock", f"{inv_total} / {inv_low}", f"{inv_expiring} expiring in <= 3 days"],
            ],
        )
        builder.add_section_title("Calculation & Governance Notes")
        builder.add_table(
            [("TOPIC", 140, 28), ("DISCLOSURE", 382, 82)],
            [
                ["Estimated Savings", "Derived as skipped meals x 0.35 kg and Rs. 35 illustrative average; not audited savings."],
                ["Privacy Guarantee", "Report excludes student names, IDs, emails, phones, room numbers, and medical notes."],
                ["External Portals", "FS&CW Odisha links are informational; complaints are not auto-filed with govt systems."],
            ],
        )
        return builder.build()

    if report_type == "meals_polls":
        builder = _PdfBuilder("Meal Counts & Poll Summary", range_label, gen_label)
        meals = (
            db.execute(
                select(Meal)
                .where(Meal.meal_date >= from_date, Meal.meal_date <= to_date)
                .order_by(Meal.meal_date.asc(), Meal.starts_at.asc())
            )
            .scalars()
            .all()
        )
        # Batched GROUP BY queries eliminate per-meal N+1 loops.
        meal_ids = [m.id for m in meals]
        eating_map: dict[int, int] = {}
        skipped_map: dict[int, int] = {}
        scanned_map: dict[int, int] = {}
        if meal_ids:
            pref_agg = db.execute(
                select(MealPreference.meal_id, MealPreference.status, func.count(MealPreference.id))
                .where(MealPreference.meal_id.in_(meal_ids))
                .group_by(MealPreference.meal_id, MealPreference.status)
            ).all()
            for mid, st, cnt in pref_agg:
                if st == "eating":
                    eating_map[int(mid)] = int(cnt)
                elif st == "skipped":
                    skipped_map[int(mid)] = int(cnt)
            ci_agg = db.execute(
                select(MealCheckin.meal_id, func.count(MealCheckin.id))
                .where(MealCheckin.meal_id.in_(meal_ids))
                .group_by(MealCheckin.meal_id)
            ).all()
            scanned_map = {int(mid): int(cnt) for mid, cnt in ci_agg}

        total_checkins = sum(scanned_map.values())
        meal_rows: list[list[str]] = [
            [
                m.meal_date.isoformat(),
                m.meal_type.title(),
                m.menu_items,
                str(eating_map.get(m.id, 0)),
                str(skipped_map.get(m.id, 0)),
                str(scanned_map.get(m.id, 0)),
            ]
            for m in meals
        ]

        polls = (
            db.execute(
                select(MealPoll)
                .options(selectinload(MealPoll.options))
                .where(MealPoll.meal_date >= from_date, MealPoll.meal_date <= to_date)
                .order_by(MealPoll.meal_date.asc(), MealPoll.id.asc())
            )
            .scalars()
            .all()
        )
        poll_ids = [p.id for p in polls]
        poll_vote_totals: dict[int, int] = {}
        if poll_ids:
            pv_rows = db.execute(
                select(MealPollVote.poll_id, func.count(MealPollVote.id))
                .where(MealPollVote.poll_id.in_(poll_ids))
                .group_by(MealPollVote.poll_id)
            ).all()
            poll_vote_totals = {int(pid): int(cnt) for pid, cnt in pv_rows}

        poll_rows: list[list[str]] = []
        for p in polls:
            total_votes = poll_vote_totals.get(p.id, 0)
            winner_label = "No winner / Open"
            if p.winning_option_id:
                match = next((o for o in p.options if o.id == p.winning_option_id), None)
                if match:
                    winner_label = match.label
            elif total_votes == 0:
                winner_label = "No votes - Default kept"
            poll_rows.append(
                [
                    p.meal_date.isoformat(),
                    p.meal_type.title(),
                    p.title,
                    p.status.upper(),
                    str(total_votes),
                    winner_label,
                ]
            )

        builder.add_kpis(
            [
                ("Meals Scheduled", str(len(meals))),
                ("Counter Check-Ins", str(total_checkins)),
                ("Dish Polls", str(len(polls))),
                ("Closed Polls", str(sum(1 for p in polls if p.status == "closed"))),
            ]
        )
        builder.add_section_title("Hostel Meal Headcounts & Turnout")
        builder.add_table(
            [
                ("DATE", 68, 12),
                ("SLOT", 62, 11),
                ("MENU ITEMS", 230, 46),
                ("EAT", 52, 8),
                ("SKIP", 52, 8),
                ("SCANNED", 58, 9),
            ],
            meal_rows,
        )
        builder.add_section_title("Dish Choice Poll Results")
        builder.add_table(
            [
                ("DATE", 66, 12),
                ("SLOT", 58, 10),
                ("POLL TITLE", 142, 28),
                ("STATUS", 56, 10),
                ("VOTES", 44, 7),
                ("WINNER / RESULT", 156, 30),
            ],
            poll_rows,
        )
        return builder.build()

    if report_type == "canteen_ledger":
        builder = _PdfBuilder("Canteen QR Pass & Top-Up Ledger", range_label, gen_label)
        rows = db.execute(
            select(CanteenTransaction, User.name, User.student_id, CanteenSharedPass.share_code)
            .join(User, User.id == CanteenTransaction.user_id)
            .outerjoin(CanteenSharedPass, CanteenSharedPass.id == CanteenTransaction.shared_pass_id)
            .where(CanteenTransaction.created_at >= start_utc, CanteenTransaction.created_at < end_utc)
            .order_by(CanteenTransaction.created_at.desc(), CanteenTransaction.id.desc())
        ).all()
        total_topup = sum(tx.delta_paise for tx, *_ in rows if tx.tx_type == "topup")
        total_spent = sum(-tx.delta_paise for tx, *_ in rows if tx.delta_paise < 0)
        shared_count = sum(1 for tx, *_ in rows if tx.tx_type == "shared_scan")
        day_scholars = int(
            db.execute(select(func.count(User.id)).where(User.role == "day_scholar")).scalar_one()
        )
        builder.add_kpis(
            [
                ("Day Scholars", str(day_scholars)),
                ("Total Top-Ups", _fmt_rs(total_topup)),
                ("Canteen Spend", _fmt_rs(total_spent)),
                ("Shared Scans", str(shared_count)),
            ]
        )
        tx_rows = [
            [
                format_ist_datetime(ensure_utc(tx.created_at)),
                f"{name} ({sid or '-'})",
                tx.tx_type.replace("_", " ").title(),
                code or "-",
                _fmt_rs(tx.delta_paise),
                _fmt_rs(tx.balance_after_paise),
            ]
            for tx, name, sid, code in rows
        ]
        builder.add_section_title("Day Scholar Canteen Transactions")
        builder.add_table(
            [
                ("TIMESTAMP (IST)", 108, 22),
                ("DAY SCHOLAR", 122, 24),
                ("TYPE", 72, 14),
                ("SHARE CODE", 82, 16),
                ("DELTA", 68, 12),
                ("BALANCE", 70, 13),
            ],
            tx_rows,
        )
        return builder.build()

    # Default: issues_sla
    auto_escalate_overdue_complaints(db, now_utc=effective_now)
    builder = _PdfBuilder("Issues & 7-Day SLA Escalation Log", range_label, gen_label)
    rows = db.execute(
        select(Complaint, User.name, User.student_id)
        .join(User, User.id == Complaint.student_id)
        .where(Complaint.created_at >= start_utc, Complaint.created_at < end_utc)
        .order_by(Complaint.created_at.desc(), Complaint.id.desc())
    ).all()
    open_count = sum(1 for c, *_ in rows if c.status != "resolved")
    resolved_count = sum(1 for c, *_ in rows if c.status == "resolved")
    overdue_count = sum(
        1 for c, *_ in rows if c.status in ("escalated_overdue", "escalated_warden", "escalated_fscw")
    )
    builder.add_kpis(
        [
            ("Total Issues", str(len(rows))),
            ("Unresolved", str(open_count)),
            ("Escalated / Overdue", str(overdue_count)),
            ("Student Resolved", str(resolved_count)),
        ]
    )
    issue_rows = []
    for c, name, sid in rows:
        created = ensure_utc(c.created_at)
        end_ref = ensure_utc(c.resolved_at) if c.resolved_at else effective_now
        age_days = max(0, int((end_ref - created).total_seconds() // 86400))
        issue_rows.append(
            [
                f"#{c.id}",
                created.astimezone(IST).strftime("%Y-%m-%d"),
                f"{name} ({sid or '-'})",
                c.title,
                c.status.replace("_", " ").upper(),
                f"{age_days}d",
            ]
        )
    builder.add_section_title("Hostel Issue Tracker & SLA Compliance")
    builder.add_table(
        [
            ("ID", 34, 6),
            ("FILED", 64, 11),
            ("STUDENT", 112, 22),
            ("ISSUE TITLE", 174, 34),
            ("STATUS", 102, 20),
            ("AGE", 36, 6),
        ],
        issue_rows,
    )
    return builder.build()
