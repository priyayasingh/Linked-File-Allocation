"""Integration checks for the Flask API and C allocation engine."""

from pathlib import Path
import sys

BACKEND_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(BACKEND_DIR))

from server import app


def request_json(client, method, url, data=None):
    response = client.open(url, method=method, json=data)
    return response.status_code, response.get_json()


def request_data(client, method, url):
    response = client.open(url, method=method)
    return response.status_code, response.data


def assert_scattered(blocks):
    assert len(blocks) > 1
    assert len(set(blocks)) == len(blocks)
    assert all(abs(left - right) > 1 for left, right in zip(blocks, blocks[1:]))


def main():
    app.config["TESTING"] = True
    client = app.test_client()

    status, payload = request_json(client, "POST", "/api/reset")
    assert status == 200 and payload["allocatedBlocks"] == 0

    status, payload = request_json(
        client, "POST", "/api/create", {"filename": "A", "blocks": 4}
    )
    assert status == 200
    file_a = payload["files"][0]
    assert file_a["startBlock"] == 0
    assert file_a["blocks"] == [0, 7, 14, 21]
    assert_scattered(file_a["blocks"])
    assert payload["disk"][0]["next"] == 7
    assert payload["disk"][7]["next"] == 14
    assert payload["disk"][14]["next"] == 21
    assert payload["disk"][21]["next"] == -1
    assert file_a["links"] == [
        {"from": 0, "to": 7},
        {"from": 7, "to": 14},
        {"from": 14, "to": 21},
    ]
    assert file_a["lastBlock"] == 21

    status, payload = request_json(
        client, "POST", "/api/create", {"filename": "B", "blocks": 4}
    )
    assert status == 200
    file_b = payload["files"][1]
    assert file_b["blocks"] == [1, 8, 15, 22]
    assert_scattered(file_b["blocks"])
    assert set(file_a["blocks"]).isdisjoint(file_b["blocks"])
    assert file_b["links"] == [
        {"from": 1, "to": 8},
        {"from": 8, "to": 15},
        {"from": 15, "to": 22},
    ]

    status, payload = request_json(
        client, "POST", "/api/delete", {"filename": "A"}
    )
    assert status == 200
    assert payload["allocatedBlocks"] == 4
    assert payload["totalFiles"] == 1
    remaining_b = payload["files"][0]
    assert remaining_b["name"] == "B"
    assert remaining_b["blocks"] == file_b["blocks"]
    for block in file_a["blocks"]:
        assert payload["disk"][block]["allocated"] is False
        assert payload["disk"][block]["next"] == -1
    for block in file_b["blocks"]:
        assert payload["disk"][block]["allocated"] is True

    status, payload = request_json(
        client, "POST", "/api/create", {"filename": "Huge", "blocks": 40}
    )
    assert status == 409 and payload["success"] is False
    assert payload["allocatedBlocks"] == 4
    assert payload["totalFiles"] == 1
    assert payload["files"] == [remaining_b]
    assert payload["disk"][file_b["blocks"][0]]["allocated"] is True
    assert payload["disk"][file_b["blocks"][-1]]["next"] == -1

    status, payload = request_json(
        client, "POST", "/api/create", {"filename": "Bad", "blocks": 0}
    )
    assert status == 400 and payload["success"] is False

    status, payload = request_json(client, "GET", "/api/files")
    assert status == 200 and payload["totalFiles"] == 1

    status, payload = request_data(client, "GET", "/")
    assert status == 200
    assert b"Linked File Allocation" in payload

    status, payload = request_data(client, "GET", "/script.js")
    assert status == 200
    assert b"file.blocks.map" in payload
    assert b"<em>NULL</em>" in payload
    assert b"file.links" in payload
    assert b"buildChain(file)" in payload
    assert b"renderLinkingPaths(files)" in payload
    assert b"state.visibleLinks" in payload
    assert b"drawLinks()" in payload

    status, payload = request_json(client, "POST", "/api/reset")
    assert status == 200
    assert payload["allocatedBlocks"] == 0
    assert payload["freeBlocks"] == 40
    assert payload["totalFiles"] == 0
    assert all(
        block["allocated"] is False and block["next"] == -1
        for block in payload["disk"]
    )
    print("API integration scenarios passed.")


if __name__ == "__main__":
    main()
