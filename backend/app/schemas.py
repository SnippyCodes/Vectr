from typing import Annotated, List, Literal, Optional
from pydantic import BaseModel, Field


# Tier 1 - Authentication & User Settings
class SignupRequest(BaseModel):
    email: str
    password: str = Field(min_length=6, max_length=128)
    level: str = "Intermediate"
    pat: str = ""


class LoginRequest(BaseModel):
    email: str
    password: str


class AuthTokenResponse(BaseModel):
    message: str
    email: str
    has_pat: bool = False
    experience_level: str = "Intermediate"
    access_token: str
    is_founder: bool = False


class ExperienceUpdate(BaseModel):
    experience_lvl: str


class PATUpdate(BaseModel):
    pat: str
    email: Optional[str] = None


# Tier 2 - Main Dashboard Schemas
class ContributionItem(BaseModel):
    """Used for 'My Contributions' section"""
    repo_name: str
    issue_number: Optional[int] = None
    issue_title: str
    status: str


class WorkingIssueItem(BaseModel):
    """Used for 'Working Issues' section"""
    repo_name: str
    issue_number: Optional[int] = None
    issue_title: str
    language: str


class PullRequestItem(BaseModel):
    """Used for 'Pull Requests' section"""
    repo_name: str
    issue_title: str
    date_of_submission: str
    status: str
    html_url: Optional[str] = None


class CommitMapData(BaseModel):
    """Used for generating the contribution graph"""
    date: str
    count: int


class DashboardStats(BaseModel):
    total_contributions: int = 0
    streak_days: int = 0
    active_issues_count: int = 0


class MainDashboardResponse(BaseModel):
    """The complete payload for Main_Dashboard_screen"""
    user_name: str
    experience_level: str
    has_pat: bool = True
    pat_invalid: Optional[bool] = False
    pat_error: Optional[str] = None
    my_contributions: List[ContributionItem] = []
    working_issues: List[WorkingIssueItem] = []
    commit_map: List[CommitMapData] = []
    pull_requests: List[PullRequestItem] = []
    stats: DashboardStats = Field(default_factory=DashboardStats)


# Tier 3 - Start Contributing Flow
class OrganizationItem(BaseModel):
    name: str
    description: Optional[str]
    avatar_url: Optional[str]
    url: str
    language: Optional[str]


class StartContributionResponse(BaseModel):
    next_step: str  # "SELECT_LANGUAGE" or "SELECT_ORG"
    languages: Optional[List[str]] = None
    organizations: Optional[List[OrganizationItem]] = None


# Tier 4 - Issue Selection Flow
class RepoItem(BaseModel):
    name: str
    full_name: str
    description: Optional[str] = None
    language: Optional[str] = None
    open_issues_count: int = 0
    stars: int = 0
    opportunity_score: Optional[int] = 0
    congestion_level: Optional[str] = None


class IssueItem(BaseModel):
    number: int
    title: str
    state: str
    html_url: str
    body: Optional[str] = None
    labels: List[str] = []
    difficulty: Optional[str] = None
    is_unclaimed: Optional[bool] = True


class IssueMatch(IssueItem):
    repo_name: str
    stars: int = 0
    comments: int = 0


class IssueMatchResponse(BaseModel):
    issues: List[IssueMatch]


class RepoGuidelines(BaseModel):
    contributing_url: Optional[str] = None
    code_of_conduct_url: Optional[str] = None
    pr_template_url: Optional[str] = None
    pr_template: Optional[str] = None


class RepoListResponse(BaseModel):
    org_name: str
    repos: List[RepoItem]


class IssueListResponse(BaseModel):
    repo_name: str
    issues: List[IssueItem]


# Tier 5 - AI Integration
class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=16000)


class CondensedIssue(BaseModel):
    number: int = Field(gt=0)
    title: str = Field(max_length=1024)
    state: str = Field(max_length=32)
    labels: List[str] = Field(max_length=100)
    issue_body: Optional[str] = Field(default=None, max_length=65536)


class PRContext(BaseModel):
    pr_title: str = Field(default="", max_length=1024)
    pr_body: str = Field(default="", max_length=65536)
    code_diff: str = Field(default="", max_length=120000)
    commits: str = Field(default="", max_length=32000)


class AskNovaRequest(BaseModel):
    repo_name: str = Field(max_length=150)
    active_issue_number: Optional[int] = Field(default=None, gt=0)
    issues_context: List[CondensedIssue] = Field(max_length=50)
    messages: List[ChatMessage] = Field(min_length=1, max_length=16)
    pr_context: Optional[PRContext] = None


class UpdatedPR(BaseModel):
    pr_title: Optional[str] = None
    pr_body: Optional[str] = None


class AskNovaResponse(BaseModel):
    run_id: str
    sources: List[str]
    reply: str
    updated_approach: Optional[str] = None
    updated_pr: Optional[UpdatedPR] = None


class SummarizeIssueRequest(BaseModel):
    repo_name: str = Field(max_length=150)
    issue_number: int = Field(gt=0)
    issue_title: str = Field(max_length=1024)
    issue_body: str = Field(max_length=65536)
    comments: List[Annotated[str, Field(max_length=65536)]] = Field(max_length=50)
    user_email: Optional[str] = None


class SummarizeIssueResponse(BaseModel):
    summary: str
    approach: str
    testing_steps: str
    commands: str


class FetchTestingStepsRequest(BaseModel):
    repo_name: str = Field(max_length=150)
    issue_number: int = Field(gt=0)
    issue_title: str = Field(max_length=1024)
    issue_body: str = Field(max_length=65536)
    comments: List[Annotated[str, Field(max_length=65536)]] = Field(max_length=50)
    user_email: Optional[str] = None


class FetchTestingStepsResponse(BaseModel):
    testing_steps: str


class FetchCommitsRequest(BaseModel):
    repo_name: str
    active_issue_number: int
    user_email: Optional[str] = None


class FetchCommitsResponse(BaseModel):
    commits: List[str]
    fork_detected: bool = False
    fork_vscode_url: Optional[str] = None


# Tier 6 - Contribution Progress Save State
class SaveProgressRequest(BaseModel):
    user_email: Optional[str] = None
    repo_name: str
    issue_number: int
    issue_title: Optional[str] = None
    language: Optional[str] = None
    issue_summary: Optional[str] = None
    final_approach: Optional[str] = None
    git_commands: Optional[str] = None
    test_results: Optional[str] = None
    chat_history: Optional[str] = None
    fork_status: Optional[str] = None
    fork_vscode_url: Optional[str] = None
    pr_title: Optional[str] = None
    pr_body: Optional[str] = None


class ProgressResponse(BaseModel):
    user_email: str
    repo_name: str
    issue_number: int
    issue_summary: Optional[str] = None
    final_approach: Optional[str] = None
    git_commands: Optional[str] = None
    test_results: Optional[str] = None
    chat_history: Optional[str] = None
    fork_status: Optional[str] = None
    fork_vscode_url: Optional[str] = None
    pr_title: Optional[str] = None
    pr_body: Optional[str] = None


class SubmitPRRequest(BaseModel):
    user_email: Optional[str] = None
    repo_name: str
    issue_number: int
    title: str = Field(min_length=1, max_length=256)
    body: str = Field(max_length=65536)


class PublicIssueItem(BaseModel):
    number: int
    title: str
    labels: List[str] = []
    difficulty: str
    comments: int = 0
    html_url: str


class PublicRepoPreviewResponse(BaseModel):
    full_name: str
    description: str
    language: str
    stars: int
    open_issues_count: int
    opportunity_score: int
    congestion: str
    cached: bool = False
    issues: List[PublicIssueItem] = []


class TopRepoStat(BaseModel):
    repo_name: str
    contributions: int


class FounderGrowthMetricsResponse(BaseModel):
    total_users: int
    pat_connected_users: int
    pat_conversion_pct: float
    active_issue_users: int
    total_contributions: int
    prs_submitted: int
    pr_conversion_pct: float
    unique_repos_targeted: int
    top_repos: List[TopRepoStat] = []
    experience_breakdown: dict = {}
    active_pro_users: int = 0
    active_sponsored_slots: int = 0
    estimated_mrr_usd: float = 0.0
    managed_runs_this_month: int = 0


# Tier 7 - Billing & Sponsored Repos (Razorpay)
class BillingPlanItem(BaseModel):
    plan_key: str
    label: str
    currency: str
    amount_minor: int
    display_price: str
    interval: str
    quota_runs: int = 0


class BillingPlansResponse(BaseModel):
    billing_enabled: bool
    provider: str = "razorpay"
    key_id: Optional[str] = None
    pro_monthly_quota: int
    detected_country: Optional[str] = None
    default_currency: Optional[str] = None
    plans: List[BillingPlanItem]


class BillingOrderRequest(BaseModel):
    plan_key: str = Field(min_length=1, max_length=64)


class SponsoredOrderRequest(BaseModel):
    repo_name: str = Field(min_length=3, max_length=150)
    tagline: str = Field(default="", max_length=160)


class RazorpayOrderResponse(BaseModel):
    key_id: str
    order_id: str
    amount: int
    currency: str
    plan_key: str
    label: str
    prefill_email: str


class RazorpayVerifyRequest(BaseModel):
    razorpay_order_id: str = Field(min_length=5, max_length=128)
    razorpay_payment_id: str = Field(min_length=5, max_length=128)
    razorpay_signature: str = Field(min_length=16, max_length=256)


class RazorpayVerifyResponse(BaseModel):
    verified: bool
    tier: str
    plan_key: str
    current_period_end: Optional[str] = None


class SponsoredRepoItem(BaseModel):
    id: int
    repo_name: str
    tagline: str
    expires_at: str
    is_hidden: bool = False


class BillingMeResponse(BaseModel):
    billing_enabled: bool
    provider: str = "razorpay"
    tier: str
    plan_key: str
    status: str
    cancel_at_period_end: bool = False
    current_period_end: Optional[str] = None
    quota_used: int = 0
    quota_limit: int = 0
    sponsored_slots: List[SponsoredRepoItem] = []


class SponsoredVisibilityRequest(BaseModel):
    is_hidden: bool


# Tier 8 - Open source programs
class ProgramMilestone(BaseModel):
    label: str
    date: str


class Program(BaseModel):
    slug: str
    name: str
    edition: Optional[str] = None
    summary: str
    url: str
    source_url: str
    checked: Optional[str] = None
    milestones: List[ProgramMilestone] = []
    note: str = ""
    projects_label: Optional[str] = None
    projects: List[str] = []


class GsocOrg(BaseModel):
    name: str
    tagline: str = ""
    tech_tags: List[str] = []
    topic_tags: List[str] = []
    url: str
    ideas_url: Optional[str] = None
    guidance_url: Optional[str] = None
    ai_policy_url: Optional[str] = None
    source_url: Optional[str] = None
    github_owner: Optional[str] = None
    github_repo: Optional[str] = None


class GsocOrgsResponse(BaseModel):
    year: int
    source_url: str
    orgs: List[GsocOrg]
