"""PDF generation for B.Tech Career Guide (fpdf2)."""

import logging
import math
import re
from datetime import datetime
from pathlib import Path
from typing import Annotated, Any, List, Literal

from fpdf import FPDF
from pydantic import BaseModel, Field, StringConstraints, field_validator

logger = logging.getLogger(__name__)

BASE_DIR = Path(__file__).resolve().parent.parent
FONT_DIRS = [
    BASE_DIR / "fonts",
    Path("/usr/share/fonts/truetype/dejavu"),
    Path("/usr/share/fonts/dejavu"),
    Path("/Library/Fonts"),
]
FONT_FILES = {"": "DejaVuSans.ttf", "B": "DejaVuSans-Bold.ttf", "I": "DejaVuSans-Oblique.ttf"}
FONT_FAMILY = "DejaVu"

BRAND_NAME = "B.Tech Career Guide"
BRAND_SUBTITLE = "Student Skill Roadmap & Career Guidance Platform"

MAX_SKILLS = 30
MAX_TOPICS = 25
MAX_RESOURCES = 10
MAX_TITLE = 120
MAX_SKILL_NAME = 300
MAX_TOPIC = 500

_CONTROL_CHARS = re.compile(r"[\x00-\x08\x0b-\x1f\x7f]")
_WHITESPACE = re.compile(r"\s+")


def _clean(value: str) -> str:
    return _WHITESPACE.sub(" ", _CONTROL_CHARS.sub("", value)).strip()


class PdfGenerationError(Exception):
    """Raised when the PDF could not be produced."""


# --------------------------------------------------------------------------
# Request schema
# --------------------------------------------------------------------------
NonEmptyName = Annotated[str, StringConstraints(min_length=1, max_length=MAX_SKILL_NAME)]
NonEmptyTopic = Annotated[str, StringConstraints(min_length=1, max_length=MAX_TOPIC)]


class PdfSkill(BaseModel):
    skill_name: NonEmptyName
    duration: str = Field(default="", max_length=80)
    description: str = Field(default="", max_length=600)
    topics: List[NonEmptyTopic] = Field(min_length=1, max_length=MAX_TOPICS)
    project_idea: str = Field(default="", max_length=400)
    resources: List[str] = Field(default_factory=list, max_length=MAX_RESOURCES)

    @field_validator("skill_name", "duration", "description", "project_idea", mode="before")
    @classmethod
    def _clean_text_fields(cls, value: Any) -> Any:
        return _clean(value) if isinstance(value, str) else value

    @field_validator("topics", "resources", mode="before")
    @classmethod
    def _clean_lists(cls, value: Any) -> Any:
        if not isinstance(value, list):
            return value
        return [_clean(t) for t in value if isinstance(t, str) and _clean(t)]


class PdfRequest(BaseModel):
    category: Literal["Stream", "Job Role"]
    title: str = Field(min_length=1, max_length=MAX_TITLE)
    skills: List[PdfSkill] = Field(min_length=1, max_length=MAX_SKILLS)

    @field_validator("title", mode="before")
    @classmethod
    def _clean_title(cls, value: Any) -> Any:
        return _clean(value) if isinstance(value, str) else value


# --------------------------------------------------------------------------
# Fonts
# --------------------------------------------------------------------------
def _find_fonts() -> dict:
    found = {}
    for style, filename in FONT_FILES.items():
        for directory in FONT_DIRS:
            candidate = directory / filename
            if candidate.is_file():
                found[style] = str(candidate)
                break
    return found


_LATIN1_REPLACEMENTS = {
    "\u2013": "-", "\u2014": "-", "\u2018": "'", "\u2019": "'", "\u201c": '"',
    "\u201d": '"', "\u2022": "*", "\u2026": "...", "\u00a0": " ", "\u2192": "->",
}


def _latin1(text: str) -> str:
    """Fallback only used when no Unicode font is available."""
    for src, dst in _LATIN1_REPLACEMENTS.items():
        text = text.replace(src, dst)
    return text.encode("latin-1", "replace").decode("latin-1")


class RoadmapPDF(FPDF):
    def __init__(self) -> None:
        super().__init__(orientation="P", unit="mm", format="A4")
        self.unicode_ok = False
        self.ui_font = "Helvetica"
        fonts = _find_fonts()
        if all(style in fonts for style in FONT_FILES):
            for style, path in fonts.items():
                self.add_font(FONT_FAMILY, style, path)
            self.ui_font = FONT_FAMILY
            self.unicode_ok = True
        else:
            logger.warning("Unicode fonts not found; falling back to Helvetica.")
        self.set_margins(18, 18, 18)
        self.set_auto_page_break(auto=True, margin=22)
        self.alias_nb_pages()

    def t(self, text: str) -> str:
        return text if self.unicode_ok else _latin1(text)

    def footer(self) -> None:
        self.set_y(-15)
        self.set_font(self.ui_font, "", 9)
        self.set_text_color(100, 112, 135)
        self.cell(0, 8, f"Page {self.page_no()} of {{nb}}", align="C")


def _line_count(pdf: FPDF, width: float, line_height: float, text: str) -> int:
    try:
        lines = pdf.multi_cell(
            width, line_height, text, dry_run=True, output="LINES"
        )
        return max(1, len(lines))
    except Exception:  # noqa: BLE001
        chars_per_line = max(1, int(width / (pdf.font_size * 0.5)))
        return max(1, math.ceil(len(text) / chars_per_line))


def _ensure_space(pdf: FPDF, needed: float) -> None:
    if pdf.get_y() + needed > pdf.page_break_trigger and pdf.get_y() > pdf.t_margin:
        pdf.add_page()


def _write_title_block(pdf: RoadmapPDF, req: PdfRequest) -> None:
    category_label = "B.Tech Stream" if req.category == "Stream" else "Target Job Role"

    pdf.set_font(pdf.ui_font, "B", 16)
    pdf.set_text_color(35, 66, 184)
    pdf.cell(0, 7.5, pdf.t(BRAND_NAME), new_x="LMARGIN", new_y="NEXT")

    pdf.set_font(pdf.ui_font, "", 10)
    pdf.set_text_color(82, 96, 128)
    pdf.cell(0, 5.5, pdf.t(BRAND_SUBTITLE), new_x="LMARGIN", new_y="NEXT")

    pdf.ln(2)
    pdf.set_draw_color(35, 66, 184)
    pdf.set_line_width(0.6)
    pdf.line(pdf.l_margin, pdf.get_y(), pdf.w - pdf.r_margin, pdf.get_y())
    pdf.ln(5)

    pdf.set_font(pdf.ui_font, "", 10)
    pdf.set_text_color(68, 80, 107)
    pdf.cell(
        0,
        5.5,
        pdf.t(f"Generated on: {datetime.now().strftime('%d %B %Y')}   |   Category: {category_label}"),
        new_x="LMARGIN",
        new_y="NEXT",
    )
    pdf.ln(3)

    pdf.set_font(pdf.ui_font, "B", 18)
    pdf.set_text_color(16, 27, 51)
    pdf.multi_cell(0, 9, pdf.t(req.title), new_x="LMARGIN", new_y="NEXT")
    pdf.ln(1.5)
    pdf.set_font(pdf.ui_font, "I", 10)
    pdf.set_text_color(68, 80, 107)
    pdf.cell(
        0,
        6,
        pdf.t(f"{len(req.skills)} structured modules, ordered from foundations to industry readiness"),
        new_x="LMARGIN",
        new_y="NEXT",
    )
    pdf.ln(6)


def _measure_skill_height(pdf: RoadmapPDF, heading: str, skill: PdfSkill) -> float:
    """Calculate the total height of a skill block so it stays on one page."""
    head_lh = 6.2
    body_lh = 5.2
    topic_lh = 5.4
    bullet_w = 5.5
    indent = 4.0

    text_w = pdf.epw - 8
    topic_w = pdf.epw - indent - bullet_w

    pdf.set_font(pdf.ui_font, "B", 11.5)
    head_h = _line_count(pdf, text_w, head_lh, heading) * head_lh + 4
    total_h = head_h + 2.5

    if skill.description:
        pdf.set_font(pdf.ui_font, "I", 9.8)
        total_h += _line_count(pdf, pdf.epw - indent, body_lh, pdf.t(skill.description)) * body_lh + 2

    pdf.set_font(pdf.ui_font, "", 10)
    for topic in skill.topics:
        total_h += _line_count(pdf, topic_w, topic_lh, pdf.t(topic)) * topic_lh + 1

    if skill.resources:
        res_text = pdf.t(f"Tools & Resources: {', '.join(skill.resources)}")
        pdf.set_font(pdf.ui_font, "", 9.3)
        total_h += 0.8 + _line_count(pdf, pdf.epw - indent, body_lh, res_text) * body_lh

    return total_h


def _write_skill(pdf: RoadmapPDF, number: int, skill: PdfSkill) -> None:
    head_lh = 6.2
    body_lh = 5.2
    topic_lh = 5.4
    bullet_w = 5.5
    indent = 4.0

    heading = pdf.t(f"{number}. {skill.skill_name}")
    text_w = pdf.epw - 8
    topic_w = pdf.epw - indent - bullet_w

    pdf.set_font(pdf.ui_font, "B", 11.5)
    head_h = _line_count(pdf, text_w, head_lh, heading) * head_lh + 4

    # Keep the entire skill block together on one page if it fits on a page.
    full_h = _measure_skill_height(pdf, heading, skill)
    usable_page_h = pdf.page_break_trigger - pdf.t_margin
    if full_h <= usable_page_h:
        _ensure_space(pdf, full_h)
    else:
        pdf.set_font(pdf.ui_font, "", 10)
        first_topic_h = _line_count(pdf, topic_w, topic_lh, pdf.t(skill.topics[0])) * topic_lh
        _ensure_space(pdf, head_h + 10 + first_topic_h)

    x = pdf.l_margin
    y = pdf.get_y()
    pdf.set_fill_color(230, 236, 251)
    pdf.rect(x, y, pdf.epw, head_h, style="F")
    pdf.set_fill_color(35, 66, 184)
    pdf.rect(x, y, 1.8, head_h, style="F")

    pdf.set_font(pdf.ui_font, "B", 11.5)
    pdf.set_text_color(16, 27, 51)
    pdf.set_xy(x + 5, y + 2)
    pdf.multi_cell(text_w, head_lh, heading, new_x="LMARGIN", new_y="NEXT")
    pdf.set_y(y + head_h + 2.5)

    # Overview description
    if skill.description:
        desc_text = pdf.t(skill.description)
        pdf.set_font(pdf.ui_font, "I", 9.8)
        pdf.set_text_color(68, 80, 107)
        desc_h = _line_count(pdf, pdf.epw - indent, body_lh, desc_text) * body_lh
        _ensure_space(pdf, desc_h + 2)
        pdf.set_x(pdf.l_margin + indent)
        pdf.multi_cell(pdf.epw - indent, body_lh, desc_text, new_x="LMARGIN", new_y="NEXT")
        pdf.ln(2)

    # Topics list
    for topic in skill.topics:
        text = pdf.t(topic)
        pdf.set_font(pdf.ui_font, "", 10)
        pdf.set_text_color(30, 41, 66)
        height = _line_count(pdf, topic_w, topic_lh, text) * topic_lh
        _ensure_space(pdf, height)
        y = pdf.get_y()
        x0 = pdf.l_margin + indent
        pdf.set_xy(x0, y)
        pdf.cell(bullet_w, topic_lh, pdf.t("\u2022"))
        pdf.set_xy(x0 + bullet_w, y)
        pdf.multi_cell(topic_w, topic_lh, text, new_x="LMARGIN", new_y="NEXT")
        pdf.ln(1)

    # Recommended tools & resources
    if skill.resources:
        res_text = pdf.t(f"Tools & Resources: {', '.join(skill.resources)}")
        pdf.set_font(pdf.ui_font, "", 9.3)
        pdf.set_text_color(75, 88, 115)
        res_h = _line_count(pdf, pdf.epw - indent, body_lh, res_text) * body_lh
        _ensure_space(pdf, res_h + 2)
        pdf.ln(0.8)
        pdf.set_x(pdf.l_margin + indent)
        pdf.multi_cell(pdf.epw - indent, body_lh, res_text, new_x="LMARGIN", new_y="NEXT")

    pdf.ln(4.5)


def make_filename(title: str) -> str:
    slug = re.sub(r"[^A-Za-z0-9]+", "-", title).strip("-")[:60].strip("-")
    return f"btech-{slug or 'roadmap'}-roadmap.pdf"


def generate_roadmap_pdf(req: PdfRequest) -> bytes:
    """Build the roadmap PDF and return its bytes."""
    try:
        pdf = RoadmapPDF()
        pdf.set_title(pdf.t(f"{req.title} - Skill Roadmap"))
        pdf.set_author("B.Tech Career Guide")
        pdf.set_creator("B.Tech Career Guide")
        pdf.add_page()
        _write_title_block(pdf, req)
        for index, skill in enumerate(req.skills, start=1):
            _write_skill(pdf, index, skill)
        return bytes(pdf.output())
    except Exception as exc:  # noqa: BLE001
        logger.error("PDF generation failed (%s)", type(exc).__name__)
        raise PdfGenerationError("The PDF could not be generated.") from exc