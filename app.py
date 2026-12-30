"""B.Tech Career Guide - Flask application entry point."""

import logging
import os
from io import BytesIO
from pathlib import Path

from dotenv import load_dotenv

# Load the root .env automatically on startup (before importing services).
load_dotenv(Path(__file__).resolve().parent / ".env")

from flask import Flask, jsonify, render_template, request, send_file  # noqa: E402
from pydantic import ValidationError  # noqa: E402
from werkzeug.exceptions import HTTPException  # noqa: E402

from services.gemini_service import (  # noqa: E402
    GeminiServiceError,
    GenerateRequest,
    StreamRolesRequest,
    generate_roadmap,
    generate_stream_roles,
)
from services.pdf_service import (  # noqa: E402
    PdfGenerationError,
    PdfRequest,
    generate_roadmap_pdf,
    make_filename,
)

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger("btech-career-guide")

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 1 * 1024 * 1024  # 1 MB request cap
app.json.sort_keys = False


def error_response(message: str, status: int):
    return jsonify({"error": message}), status


def validation_message(exc: ValidationError) -> str:
    """Build a short, safe message from the first Pydantic error."""
    errors = exc.errors()
    if not errors:
        return "Invalid request."
    first = errors[0]
    location = ".".join(str(part) for part in first.get("loc", ()))
    detail = first.get("msg", "Invalid value.")
    return f"Invalid request: {location} - {detail}" if location else f"Invalid request: {detail}"


def read_json_body():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return None
    return payload


@app.get("/")
def index():
    return render_template("index.html")


@app.post("/api/stream-roles")
def api_stream_roles():
    payload = read_json_body()
    if payload is None:
        return error_response("Request body must be a valid JSON object.", 400)

    try:
        data = StreamRolesRequest.model_validate(payload)
    except ValidationError as exc:
        return error_response(validation_message(exc), 400)

    try:
        roles_data = generate_stream_roles(data.stream)
    except GeminiServiceError as exc:
        return error_response(exc.message, exc.status_code)
    except Exception as exc:  # noqa: BLE001
        logger.error("Unexpected error while generating stream roles (%s)", type(exc).__name__)
        return error_response("Something went wrong while fetching job roles for this stream.", 500)

    return jsonify(roles_data.model_dump()), 200


@app.post("/api/generate-skills")
def api_generate_skills():
    payload = read_json_body()
    if payload is None:
        return error_response("Request body must be a valid JSON object.", 400)

    try:
        data = GenerateRequest.model_validate(payload)
    except ValidationError as exc:
        return error_response(validation_message(exc), 400)

    try:
        roadmap = generate_roadmap(data.category, data.title)
    except GeminiServiceError as exc:
        return error_response(exc.message, exc.status_code)
    except Exception as exc:  # noqa: BLE001
        logger.error("Unexpected error while generating skills (%s)", type(exc).__name__)
        return error_response("Something went wrong while generating the roadmap.", 500)

    return jsonify(roadmap.model_dump()), 200


@app.post("/api/download-pdf")
def api_download_pdf():
    payload = read_json_body()
    if payload is None:
        return error_response("Request body must be a valid JSON object.", 400)

    try:
        data = PdfRequest.model_validate(payload)
    except ValidationError as exc:
        return error_response(validation_message(exc), 400)

    try:
        pdf_bytes = generate_roadmap_pdf(data)
    except PdfGenerationError as exc:
        return error_response(str(exc), 500)
    except Exception as exc:  # noqa: BLE001
        logger.error("Unexpected error while building PDF (%s)", type(exc).__name__)
        return error_response("Something went wrong while creating the PDF.", 500)

    response = send_file(
        BytesIO(pdf_bytes),
        mimetype="application/pdf",
        as_attachment=True,
        download_name=make_filename(data.title),
    )
    response.headers["Cache-Control"] = "no-store"
    return response


@app.errorhandler(Exception)
def handle_exception(exc):
    is_api = request.path.startswith("/api/")
    if isinstance(exc, HTTPException):
        if not is_api:
            return exc
        messages = {
            404: "That endpoint does not exist.",
            405: "That method is not allowed for this endpoint.",
            413: "The request is too large.",
        }
        status = exc.code or 500
        return error_response(messages.get(status, "The request could not be processed."), status)

    logger.error("Unhandled error (%s)", type(exc).__name__)
    if is_api:
        return error_response("An unexpected server error occurred.", 500)
    return "An unexpected server error occurred.", 500


if __name__ == "__main__":
    port = int(os.getenv("PORT", "5000"))
    app.run(host="127.0.0.1", port=port, debug=False)