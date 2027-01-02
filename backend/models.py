from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Index, Integer, String
from database import Base


class User(Base):
    __tablename__ = "UserInfo"
    email = Column(String(100), primary_key=True, nullable=False)
    github_pat = Column(String(255), nullable=True)
    password = Column(String(100), nullable=False)
    experience_lvl = Column(String(20), nullable=False)


class FirebaseIdentity(Base):
    __tablename__ = "FirebaseIdentity"
    uid = Column(String(128), primary_key=True)
    user_email = Column(String(100), ForeignKey("UserInfo.email"), unique=True, nullable=False)


class Contributions(Base):
    __tablename__ = "Contributions"
    id = Column(Integer, primary_key=True, index=True)
    repo_name = Column(String, nullable=False)
    issue_title = Column(String, nullable=False)
    language = Column(String)
    issue_number = Column(Integer, nullable=False)
    user_email = Column(String, ForeignKey("UserInfo.email"))
    status = Column(String)
    pr_sent = Column(Boolean, default=False)


class RepoAnalysis(Base):
    __tablename__ = "RepoAnalysis"
    id = Column(Integer, primary_key=True, index=True)
    repo_name = Column(String, unique=True, nullable=False)
    system_prompt_context = Column(String, nullable=False)


class ContributionProgress(Base):
    __tablename__ = "ContributionProgress"
    id = Column(Integer, primary_key=True, index=True)
    user_email = Column(String, ForeignKey("UserInfo.email"))
    repo_name = Column(String, nullable=False)
    issue_number = Column(Integer, nullable=False)
    issue_summary = Column(String)
    final_approach = Column(String)
    git_commands = Column(String)
    test_results = Column(String)
    chat_history = Column(String)
    fork_status = Column(String, default="pending")  # pending | available
    fork_vscode_url = Column(String, nullable=True)
    pr_title = Column(String, nullable=True)
    pr_body = Column(String, nullable=True)


class BillingSubscription(Base):
    __tablename__ = "BillingSubscription"
    id = Column(Integer, primary_key=True, index=True)
    user_email = Column(String(100), ForeignKey("UserInfo.email"), unique=True, nullable=False, index=True)
    provider_customer_id = Column(String(128), nullable=True, index=True)
    provider_ref_id = Column(String(128), unique=True, nullable=True, index=True)
    plan_key = Column(String(64), nullable=False, default="free")
    status = Column(String(32), nullable=False, default="free")  # free | active | canceled
    cancel_at_period_end = Column(Boolean, nullable=False, default=False)
    current_period_end = Column(DateTime, nullable=True)
    last_event_created = Column(Integer, nullable=False, default=0)


class PaymentEvent(Base):
    __tablename__ = "PaymentEvent"
    event_id = Column(String(128), primary_key=True)
    event_type = Column(String(100), nullable=False)
    outcome = Column(String(32), nullable=False)  # applied | ignored | refunded | manual_review
    created_at = Column(DateTime, nullable=False)


class UsageQuota(Base):
    __tablename__ = "UsageQuota"
    user_email = Column(String(100), ForeignKey("UserInfo.email"), primary_key=True)
    period_ym = Column(String(7), primary_key=True)  # YYYY-MM
    used = Column(Integer, nullable=False, default=0)


class SponsoredRepoSlot(Base):
    __tablename__ = "SponsoredRepoSlot"
    __table_args__ = (Index("ix_sponsored_active_exp", "status", "expires_at"),)
    id = Column(Integer, primary_key=True, index=True)
    repo_name = Column(String(150), nullable=False, index=True)
    owner_email = Column(String(100), ForeignKey("UserInfo.email"), nullable=False)
    tagline = Column(String(160), nullable=False, default="")
    provider_ref_id = Column(String(128), unique=True, nullable=True)
    status = Column(String(32), nullable=False, default="active")  # active | canceled
    expires_at = Column(DateTime, nullable=False)
    is_hidden = Column(Boolean, nullable=False, default=False)
    last_event_created = Column(Integer, nullable=False, default=0)
