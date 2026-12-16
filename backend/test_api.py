"""Integration checks for the Flask API and C allocation engine."""

from pathlib import Path
import sys

BACKEND_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(BACKEND_DIR))

from server import app


def request_json(client, method, url, data=None):
    response = client.open(url, method=method, json=data)
    return response.status_code, response.get_json()


def main():
    app.config["TESTING"] = True
    client = app.test_client()

    status, payload = request_json(client, "POST", "/api/reset")
    assert status == 200 and payload["allocatedBlocks"] == 0

    status, payload = request_json(
        client, "POST", "/api/create", {"filename": "A", "blocks": 1}
    )
    assert status == 200 and payload["files"][0]["blocks"] == [0]

    status, payload = request_json(
        client, "POST", "/api/create", {"filename": "B", "blocks": 1}
    )
    assert status == 200 and payload["files"][1]["blocks"] == [1]

    status, payload = request_json(
        client, "POST", "/api/create", {"filename": "C", "blocks": 1}
    )
    assert status == 200 and payload["files"][2]["blocks"] == [2]

    status, _ = request_json(
        client, "POST", "/api/delete", {"filename": "A"}
    )
    assert status == 200
    status, _ = request_json(
        client, "POST", "/api/delete", {"filename": "C"}
    )
    assert status == 200

    status, payload = request_json(
        client, "POST", "/api/create", {"filename": "D", "blocks": 2}
    )
    assert status == 200
    assert payload["files"][1]["blocks"] == [0, 2]

    status, payload = request_json(
        client, "POST", "/api/create", {"filename": "Huge", "blocks": 40}
    )
    assert status == 409 and payload["success"] is False

    status, payload = request_json(
        client, "POST", "/api/create", {"filename": "Bad", "blocks": 0}
    )
    assert status == 400 and payload["success"] is False

    status, payload = request_json(
        client, "POST", "/api/delete", {"filename": "D"}
    )
    assert status == 200
    status, payload = request_json(
        client, "POST", "/api/create", {"filename": "E", "blocks": 2}
    )
    assert status == 200 and payload["files"][1]["blocks"] == [0, 2]

    status, payload = request_json(client, "GET", "/api/files")
    assert status == 200 and payload["totalFiles"] == 2

    status, payload = request_json(client, "POST", "/api/reset")
    assert status == 200
    assert payload["allocatedBlocks"] == 0 and payload["totalFiles"] == 0
    print("API integration scenarios passed.")


if __name__ == "__main__":
    main()
