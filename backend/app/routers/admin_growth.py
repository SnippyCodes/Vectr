from fastapi import APIRouter, Depends
from sqlalchemy import distinct, func
from sqlalchemy.orm import Session

import app.schemas as schemas
import models
from app.utils.security import require_founder
from database import get_db

routes = APIRouter(prefix="/admin", tags=["Founder Growth"])


@routes.get("/growth-metrics", response_model=schemas.FounderGrowthMetricsResponse)
def get_founder_growth_metrics(
    _founder: models.User = Depends(require_founder),
    db: Session = Depends(get_db),
):
    """Return aggregate database growth funnel metrics for allowlisted founders."""
    total_users = db.query(func.count(models.User.email)).scalar() or 0
    pat_connected_users = (
        db.query(func.count(models.User.email))
        .filter(models.User.github_pat.isnot(None), models.User.github_pat != "")
        .scalar()
        or 0
    )
    active_issue_users = db.query(func.count(distinct(models.ContributionProgress.user_email))).scalar() or 0
    total_contributions = db.query(func.count(models.Contributions.id)).scalar() or 0
    prs_submitted = (
        db.query(func.count(models.Contributions.id))
        .filter(models.Contributions.pr_sent.is_(True))
        .scalar()
        or 0
    )
    unique_repos_targeted = db.query(func.count(distinct(models.Contributions.repo_name))).scalar() or 0

    top_repo_rows = (
        db.query(models.Contributions.repo_name, func.count(models.Contributions.id).label("cnt"))
        .group_by(models.Contributions.repo_name)
        .order_by(func.count(models.Contributions.id).desc())
        .limit(5)
        .all()
    )
    exp_rows = (
        db.query(models.User.experience_lvl, func.count(models.User.email))
        .group_by(models.User.experience_lvl)
        .all()
    )

    pat_conversion_pct = round((pat_connected_users / total_users) * 100, 1) if total_users else 0.0
    pr_conversion_pct = round((prs_submitted / total_users) * 100, 1) if total_users else 0.0

    return schemas.FounderGrowthMetricsResponse(
        total_users=total_users,
        pat_connected_users=pat_connected_users,
        pat_conversion_pct=pat_conversion_pct,
        active_issue_users=active_issue_users,
        total_contributions=total_contributions,
        prs_submitted=prs_submitted,
        pr_conversion_pct=pr_conversion_pct,
        unique_repos_targeted=unique_repos_targeted,
        top_repos=[schemas.TopRepoStat(repo_name=row[0], contributions=row[1]) for row in top_repo_rows],
        experience_breakdown={(row[0] or "Unknown"): row[1] for row in exp_rows},
    )
