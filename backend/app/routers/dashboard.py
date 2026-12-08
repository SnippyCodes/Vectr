from datetime import datetime, timedelta
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import func
from sqlalchemy.orm import Session
import httpx

import app.schemas as schemas
import models
from app.limiter import limiter
from app.utils.encryption import decrypt_pat
from app.utils.security import get_current_user
from database import get_db

routes = APIRouter(prefix="/user", tags=["Dashboard"])


def _compute_streak_days(commit_map: list) -> int:
    streak = 0
    for day in reversed(commit_map):
        if day.count > 0:
            streak += 1
        elif streak > 0:
            break
    return streak


@routes.get("/dashboard", response_model=schemas.MainDashboardResponse)
@limiter.limit("10/minute")
async def user_dashboard(
    request: Request,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    clean_email = current_user.email.strip().lower()
    exp_level = (current_user.experience_lvl or "Intermediate").capitalize()

    if not current_user.github_pat:
        return schemas.MainDashboardResponse(
            user_name=clean_email.split("@")[0],
            experience_level=exp_level,
            has_pat=False,
        )

    try:
        pat = decrypt_pat(current_user.github_pat)
    except ValueError:
        return schemas.MainDashboardResponse(
            user_name=clean_email.split("@")[0],
            experience_level=exp_level,
            has_pat=False,
            pat_invalid=True,
            pat_error="Your stored GitHub token could not be decrypted. Please re-enter your GitHub Personal Access Token.",
        )

    headers = {
        "Authorization": f"Bearer {pat}",
        "Accept": "application/vnd.github.v3+json",
    }

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            profile_res = await client.get("https://api.github.com/user", headers=headers)
            profile_res.raise_for_status()
            github_username = profile_res.json().get("login", "Unknown")

            graphql_query = """
            query($login: String!) {
              user(login: $login) {
                contributionsCollection {
                  contributionCalendar {
                    weeks {
                      contributionDays {
                        contributionCount
                        date
                      }
                    }
                  }
                }
              }
            }
            """
            graphql_res = await client.post(
                "https://api.github.com/graphql",
                json={"query": graphql_query, "variables": {"login": github_username}},
                headers=headers,
            )

            commit_map = []
            if graphql_res.status_code == 200:
                try:
                    weeks = graphql_res.json()["data"]["user"]["contributionsCollection"]["contributionCalendar"]["weeks"]
                    for week in weeks:
                        for day in week["contributionDays"]:
                            commit_map.append(schemas.CommitMapData(date=day["date"], count=day["contributionCount"]))
                except (KeyError, TypeError):
                    pass

            if not commit_map:
                today = datetime.now()
                for i in range(364):
                    day = today - timedelta(days=363 - i)
                    commit_map.append(schemas.CommitMapData(date=day.strftime("%Y-%m-%d"), count=0))

            db_contributions = (
                db.query(models.Contributions)
                .filter(func.lower(models.Contributions.user_email) == clean_email)
                .all()
            )

            my_contributions = []
            working_issues = []
            pull_requests = []

            for contrib in db_contributions:
                my_contributions.append(
                    schemas.ContributionItem(
                        repo_name=contrib.repo_name,
                        issue_number=contrib.issue_number,
                        issue_title=f"Issue #{contrib.issue_number}: {contrib.issue_title}",
                        status=contrib.status or "Unknown",
                    )
                )

                if contrib.status and contrib.status.lower() in ["working", "currently working", "in progress"]:
                    working_issues.append(
                        schemas.WorkingIssueItem(
                            repo_name=contrib.repo_name,
                            issue_number=contrib.issue_number,
                            issue_title=f"Issue #{contrib.issue_number}: {contrib.issue_title}",
                            language=contrib.language or "Unknown",
                        )
                    )

                if contrib.pr_sent and contrib.status and contrib.status.lower() in ["waiting", "submitted", "in review", "done"]:
                    try:
                        pr_head = f"{github_username}:fix/issue-{contrib.issue_number}"
                        pr_res = await client.get(
                            f"https://api.github.com/repos/{contrib.repo_name}/pulls",
                            params={"head": pr_head, "state": "all"},
                            headers=headers,
                        )
                        if pr_res.status_code == 200:
                            prs = pr_res.json()
                            if prs:
                                pr_data = prs[0]
                                if pr_data.get("merged_at"):
                                    contrib.status = "Accepted"
                                    db.commit()
                                elif pr_data.get("state") == "closed":
                                    contrib.status = "Rejected"
                                    db.commit()
                                else:
                                    contrib.status = "Waiting"
                                    db.commit()
                            elif contrib.status.lower() == "done":
                                contrib.status = "Submitted"
                                db.commit()
                    except Exception as e:
                        print(f"Error checking PR status for {contrib.repo_name} #{contrib.issue_number}: {e}")

                if contrib.pr_sent or (
                    contrib.status and contrib.status.lower() in ["waiting", "submitted", "in review", "accepted", "rejected", "done"]
                ):
                    display_status = contrib.status or "Unknown"
                    pull_requests.append(
                        schemas.PullRequestItem(
                            repo_name=contrib.repo_name,
                            issue_title=f"#{contrib.issue_number}: {contrib.issue_title}",
                            date_of_submission="Recent",
                            status=display_status.capitalize()
                            if display_status.lower() not in ["in progress", "in review", "currently working"]
                            else display_status.title(),
                        )
                    )

        total_commits = sum(d.count for d in commit_map)
        stats = schemas.DashboardStats(
            pr_readiness_avg=92 if pull_requests else (78 if working_issues else 0),
            total_contributions=total_commits + len(pull_requests),
            streak_days=_compute_streak_days(commit_map),
            active_issues_count=len(working_issues),
        )

        return schemas.MainDashboardResponse(
            user_name=github_username,
            experience_level=exp_level,
            my_contributions=my_contributions,
            working_issues=working_issues,
            commit_map=commit_map,
            pull_requests=pull_requests,
            stats=stats,
        )

    except httpx.HTTPStatusError as e:
        if e.response.status_code == 401:
            return schemas.MainDashboardResponse(
                user_name=clean_email.split("@")[0],
                experience_level=exp_level,
                has_pat=False,
                pat_invalid=True,
                pat_error="GitHub rejected your Personal Access Token (401 Bad Credentials). The token may have expired or been revoked. Please generate a new token on GitHub and update it.",
            )
        raise HTTPException(status_code=e.response.status_code, detail="Failed to fetch data from GitHub.")
    except Exception:
        raise HTTPException(status_code=500, detail="Failed to load dashboard data.")
