import asyncio
import json
from types import SimpleNamespace
from unittest.mock import patch

import pytest

from app.schemas import AskNovaRequest
from app.services.ai_service import AIError
from app.services.nova_agent import run_agent


def ask(*answers, pr=False):
    request = AskNovaRequest(
        repo_name="example/project", active_issue_number=3,
        issues_context=[dict(number=3, title="Broken submodule", state="open", labels=[],
                             issue_body="src is invalid. gsk_fixture_hidden")],
        messages=[dict(role="user", content="Propose a fix")],
        pr_context={"code_diff": "private draft diff"} if pr else None,
    )
    progress = SimpleNamespace(issue_summary="", final_approach="Original", test_results="Local notes")
    with patch("app.services.nova_agent.call_ai_engine", side_effect=answers) as engine:
        response = asyncio.run(run_agent(request, request.repo_name, progress, "Repo index", {}))
    assert progress.final_approach == "Original"
    return response, [call.kwargs["messages"][-1]["content"] for call in engine.call_args_list]


def test_read_and_propose_without_writing():
    response, calls = ask('{"read":["repository","progress"]}',
                          '{"reply":"Check configuration.","approach":"Check .gitmodules, then run tests."}')
    assert response.sources == ["issue", "repository", "progress"]
    assert response.updated_approach.startswith("Check .gitmodules")
    assert len(calls) == 2
    assert "src is invalid" in calls[0] and "gsk_fixture" not in str(calls)
    assert "Original" not in calls[0] and "Original" in calls[1]
    assert "Repo index" not in calls[0] and "Repo index" in calls[1]


def test_pr_read_is_opt_in():
    response, calls = ask('{"read":["changes"]}', json.dumps({
        "reply": "Review this draft", "pr_title": "Fix src", "pr_body": "Check the path."
    }), pr=True)
    assert response.updated_pr.pr_title == "Fix src"
    assert "private draft diff" not in calls[0] and "private draft diff" in calls[1]


@pytest.mark.parametrize("answer", [
    '{"read":["shell"]}', '{"read":["changes"]}', '{"read":["repository"],"reply":"also edit"}',
    '{"reply":"change","pr_title":"wrong context","pr_body":"body"}',
    '{"reply":"ok","approach":false}', '{"read":', "To enable full live AI responses",
])
def test_reject_invalid_actions(answer):
    with pytest.raises(AIError, match="bad_response"):
        ask(answer)


def test_repeated_read_is_stopped():
    with pytest.raises(AIError, match="bad_response"):
        ask('{"read":["repository"]}', '{"read":["progress"]}')


def test_timeout_is_safe():
    with pytest.raises(AIError, match="timeout"):
        ask(asyncio.TimeoutError())
