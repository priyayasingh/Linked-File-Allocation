"""Flask API bridge for the C linked-allocation engine."""

from __future__ import annotations

import json
import os
import subprocess
import threading
from pathlib import Path

from flask import Flask, jsonify, request, send_from_directory


BASE_DIR = Path(__file__).resolve().parent.parent
BACKEND_DIR = BASE_DIR / "backend"
FRONTEND_DIR = BASE_DIR / "frontend"
STATE_FILE = BACKEND_DIR / "data" / "disk_state.bin"
ENGINE_FILE = BACKEND_DIR / "allocation_engine"
STATE_FILE.parent.mkdir(parents=True, exist_ok=True)

app = Flask(__name__, static_folder=str(FRONTEND_DIR), static_url_path="")
state_lock = threading.Lock()


def run_engine(*arguments: str) -> dict:
    """Invoke the C program and decode its structured JSON response."""
    if not ENGINE_FILE.exists():
        raise RuntimeError(
            "C engine is missing. Compile it with ./run.sh --build before starting."
        )

    try:
        completed = subprocess.run(
            [str(ENGINE_FILE), str(STATE_FILE), *arguments],
            capture_output=True,
            text=True,
            check=False,
            timeout=10,
        )
    except subprocess.TimeoutExpired as exc:
        raise RuntimeError("C engine timed out.") from exc

    try:
        payload = json.loads(completed.stdout)
    except json.JSONDecodeError as exc:
        raise RuntimeError("C engine returned invalid JSON.") from exc

    if completed.returncode not in (0, 1):
        message = payload.get("message", "C engine failed.")
        raise RuntimeError(message)
    return payload


def error_response(message: str, status_code: int):
    return jsonify({"success": False, "message": message}), status_code


def validate_filename(value) -> tuple[str | None, str | None]:
    if not isinstance(value, str):
        return None, "Filename must be a string."

    filename = value.strip()
    if not filename:
        return None, "Filename cannot be empty."
    if len(filename) > 63:
        return None, "Filename must be 63 characters or fewer."
    if any(ord(character) < 32 for character in filename):
        return None, "Filename cannot contain control characters."
    return filename, None


@app.get("/")
def index():
    return send_from_directory(FRONTEND_DIR, "index.html")


@app.get("/api/disk")
def api_disk():
    try:
        with state_lock:
            payload = run_engine("get")
        return jsonify(payload)
    except RuntimeError as exc:
        return error_response(str(exc), 500)


@app.get("/api/files")
def api_files():
    try:
        with state_lock:
            payload = run_engine("get")
        return jsonify(
            {
                "success": True,
                "files": payload["files"],
                "totalFiles": payload["totalFiles"],
            }
        )
    except RuntimeError as exc:
        return error_response(str(exc), 500)


@app.post("/api/create")
def api_create():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return error_response("Request body must be a JSON object.", 400)

    filename, filename_error = validate_filename(body.get("filename"))
    if filename_error:
        return error_response(filename_error, 400)

    block_count = body.get("blocks")
    if isinstance(block_count, bool) or not isinstance(block_count, int):
        return error_response("Blocks must be an integer.", 400)
    if block_count < 1 or block_count > 40:
        return error_response("Blocks must be between 1 and 40.", 400)

    try:
        with state_lock:
            payload = run_engine("create", filename, str(block_count))
        status = 200 if payload["success"] else 409
        return jsonify(payload), status
    except RuntimeError as exc:
        return error_response(str(exc), 500)


@app.post("/api/delete")
def api_delete():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return error_response("Request body must be a JSON object.", 400)

    filename, filename_error = validate_filename(body.get("filename"))
    if filename_error:
        return error_response(filename_error, 400)

    try:
        with state_lock:
            payload = run_engine("delete", filename)
        status = 200 if payload["success"] else 404
        return jsonify(payload), status
    except RuntimeError as exc:
        return error_response(str(exc), 500)


@app.post("/api/reset")
def api_reset():
    try:
        with state_lock:
            payload = run_engine("reset")
        return jsonify(payload)
    except RuntimeError as exc:
        return error_response(str(exc), 500)


if __name__ == "__main__":
    app.run(
        host="0.0.0.0",
        port=int(os.environ.get("PORT", "5000")),
        debug=False,
    )
