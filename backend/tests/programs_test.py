import asyncio

import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.routers import programs

client = TestClient(app)


@pytest.fixture(autouse=True)
def empty_cache():
    programs._cache.update(expires=0.0, year=None, orgs=[])
    yield
    programs._cache.update(expires=0.0, year=None, orgs=[])


def _feed(monkeypatch, responses):
    calls = []

    async def fake_get(self, url, **kwargs):
        calls.append(url)
        return responses[url.split("/program/")[1].split("/")[0]]

    monkeypatch.setattr(programs.httpx.AsyncClient, "get", fake_get)
    return calls


def test_programs_are_public_and_dates_are_ordered():
    body = client.get("/programs").json()
    assert {"gsoc", "esoc"} <= {p["slug"] for p in body}
    for program in body:
        dates = [m["date"] for m in program["milestones"]]
        assert dates == sorted(dates)
        assert not dates or program["checked"]


def test_orgs_are_parsed_sanitized_and_cached(monkeypatch):
    rows = [
        {"name": "Zed", "slug": "zed", "source_code": "https://github.com/zed-org/zed.git", "tech_tags": ["rust"], "ideas_link": "javascript:alert(1)"},
        {"name": "Acme", "slug": "acme", "source_code": "https://github.com/acme/"},
        {"name": "Lab", "slug": "lab", "source_code": "https://gitlab.com/lab/x"},
    ]
    monkeypatch.setattr(programs, "_candidate_years", lambda: [2027, 2026])
    calls = _feed(monkeypatch, {"2027": httpx.Response(404), "2026": httpx.Response(200, json=rows)})
    body = client.get("/programs/gsoc/orgs").json()
    assert body["year"] == 2026 and [o["name"] for o in body["orgs"]] == ["Acme", "Lab", "Zed"]
    acme, lab, zed = body["orgs"]
    assert acme["github_owner"] == "acme" and acme["github_repo"] is None
    assert lab["github_owner"] is None
    assert zed["github_repo"] == "zed-org/zed" and zed["ideas_url"] is None
    client.get("/programs/gsoc/orgs")
    assert len(calls) == 2


@pytest.mark.parametrize("response", [httpx.Response(500), httpx.Response(200, text="<html>"), httpx.Response(200, json=[{"bad": 1}])])
def test_orgs_fall_back_to_a_link(monkeypatch, response):
    monkeypatch.setattr(programs, "_candidate_years", lambda: [2026])
    _feed(monkeypatch, {"2026": response})
    body = client.get("/programs/gsoc/orgs").json()
    assert body["orgs"] == [] and body["source_url"].endswith("/2026/organizations")


def test_concurrent_visitors_share_one_refresh(monkeypatch):
    monkeypatch.setattr(programs, "_candidate_years", lambda: [2026])
    calls = []

    async def slow_get(self, url, **kwargs):
        calls.append(url)
        await asyncio.sleep(0.05)
        return httpx.Response(200, json=[{"name": "Acme", "slug": "acme"}])

    async def visit():
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as visitor:
            return await asyncio.gather(*(visitor.request("GET", "/programs/gsoc/orgs") for _ in range(3)))

    monkeypatch.setattr(programs.httpx.AsyncClient, "get", slow_get)
    assert [len(res.json()["orgs"]) for res in asyncio.run(visit())] == [1, 1, 1]
    assert len(calls) == 1
