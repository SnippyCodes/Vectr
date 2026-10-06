#PYDANTIC SCHEMAS IN THE FOLLOWING ORDER(HOMEPAGE,DASHBOARD,My Contributions)
from pydantic import BaseModel, computed_field
from typing import List,Optional 


# Tier 1 - User Settings 
class UserResponse(BaseModel):
    email: str
    raw_pat: str = "" 
    experience_lvl: str
    
    @computed_field
    def three_chara(self) -> str:
         if self.raw_pat:
            return f"{self.raw_pat[:3]}"
         else:
            return "Not set"

    class Config:
        from_attributes = True

class ExperienceUpdate(BaseModel):
    experience_lvl: str

class PATUpdate(BaseModel):
    email: str
    pat: str
    
class GoogleAtuhentication(BaseModel):
    email: str
    name: Optional[str] = None


# Tier 2 - Main Dashboard Schemas (Matched to UI)

class ContributionItem(BaseModel):
    """Used for 'My Contributions' section"""
    repo_name: str # e.g. "Org_name/Repo_name"
    issue_title: str # e.g. "Issue #167: Issue title"
    status: str # e.g. "Accepted", "Waiting", "Rejected", "Currently Working"

class WorkingIssueItem(BaseModel):
    """Used for 'Working Issues' section"""
    repo_name: str 
    issue_title: str
    language: str # e.g. "C", "Java"

class PullRequestItem(BaseModel):
    """Used for 'Pull Requests' section"""
    repo_name: str
    issue_title: str
    date_of_submission: str # e.g. "12/03/2026"
    status: str # e.g. "Waiting"

class CommitMapData(BaseModel):
     """Used for generating the contribution graph"""
     date: str
     count: int

class MainDashboardResponse(BaseModel):
    """The complete payload for Main_Dashboard_screen"""
    user_name: str # e.g. "Yog-1to1-code", gotten from Github
    experience_level: str # e.g. "Beginner"
    has_pat: bool = True
    pat_invalid: Optional[bool] = False
    pat_error: Optional[str] = None
    my_contributions: List[ContributionItem] = []
    working_issues: List[WorkingIssueItem] = []
    commit_map: List[CommitMapData] = []
    pull_requests: List[PullRequestItem] = []


# Tier 3 - Start Contributing Flow

class OrganizationItem(BaseModel):
    name: str # e.g. "facebook"
    description: Optional[str]
    avatar_url: Optional[str]
    url: str # github html url
    language: Optional[str]

class StartContributionResponse(BaseModel):
    """
    If next_step is 'SELECT_LANGUAGE', languages will be populated.
    If next_step is 'SELECT_ORG', organizations will be populated.
    """
    next_step: str # "SELECT_LANGUAGE" or "SELECT_ORG"
    languages: Optional[List[str]] = None
    organizations: Optional[List[OrganizationItem]] = None


# Tier 4 - Issue Selection Flow

class RepoItem(BaseModel):
    name: str # e.g. "react"
    full_name: str # e.g. "facebook/react"
    description: Optional[str] = None
    language: Optional[str] = None
    open_issues_count: int = 0
    stars: int = 0
    opportunity_score: Optional[int] = 0
    congestion_level: Optional[str] = None
    estimated_review_time: Optional[str] = None

class IssueItem(BaseModel):
    number: int
    title: str
    state: str
    html_url: str
    body: Optional[str] = None # Might be needed for Nova
    labels: List[str] = []
    difficulty: Optional[str] = None
    merge_probability: Optional[str] = None
    is_unclaimed: Optional[bool] = True

class RepoListResponse(BaseModel):
    org_name: str
    repos: List[RepoItem]

class IssueListResponse(BaseModel):
    repo_name: str
    issues: List[IssueItem]
# Tier 5 - AWS Bedrock Nova Integration

# Tier 5 - AWS Bedrock Nova Integration

class ChatMessage(BaseModel):
    role: str # "user" or "assistant"
    content: str
    
class CondensedIssue(BaseModel):
    number: int
    title: str
    state: str
    labels: List[str]
    issue_body: Optional[str] = None

class PRContext(BaseModel):
    pr_title: str = ""
    pr_body: str = ""
    code_diff: str = ""
    commits: str = ""

class AskNovaRequest(BaseModel):
    repo_name: str
    active_issue_number: Optional[int] = None
    user_email: Optional[str] = None
    issues_context: List[CondensedIssue] # Provide the list of currently open issues here
    messages: List[ChatMessage] # Conversation history
    pr_context: Optional[PRContext] = None  # Current PR title/body for Draft PR page

class UpdatedPR(BaseModel):
    pr_title: Optional[str] = None
    pr_body: Optional[str] = None

class AskNovaResponse(BaseModel):
    reply: str
    updated_approach: Optional[str] = None
    updated_pr: Optional[UpdatedPR] = None

class SummarizeIssueRequest(BaseModel):
    repo_name: str
    issue_number: int
    issue_title: str
    issue_body: str
    comments: List[str]
    user_email: str

class SummarizeIssueResponse(BaseModel):
    summary: str
    approach: str
    testing_steps: str
    commands: str

class FetchTestingStepsRequest(BaseModel):
    repo_name: str
    issue_number: int
    issue_title: str
    issue_body: str
    comments: List[str]
    user_email: str

class FetchTestingStepsResponse(BaseModel):
    testing_steps: str

class FetchCommitsRequest(BaseModel):
    repo_name: str
    active_issue_number: int
    user_email: str

class FetchCommitsResponse(BaseModel):
    commits: List[str]
    fork_detected: bool = False
    fork_vscode_url: Optional[str] = None

# Tier 6 - Contribution Progress Save State

class SaveProgressRequest(BaseModel):
    user_email: str
    repo_name: str
    issue_number: int
    issue_title: Optional[str] = None
    language: Optional[str] = None
    issue_summary: Optional[str] = None
    final_approach: Optional[str] = None
    git_commands: Optional[str] = None
    test_results: Optional[str] = None
    chat_history: Optional[str] = None # Stringified JSON array
    fork_status: Optional[str] = None  # pending | available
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
    chat_history: Optional[str] = None # Stringified JSON array
    fork_status: Optional[str] = None
    fork_vscode_url: Optional[str] = None
    pr_title: Optional[str] = None
    pr_body: Optional[str] = None

class SubmitPRRequest(BaseModel):
    user_email: str
    repo_name: str
    issue_number: int
    title: str
    body: str
# Tier 6 - In-Browser Code Studio Schemas
class FileTreeItem(BaseModel):
    path: str
    type: str # 'blob' or 'tree'
    size: Optional[int] = None

class FileTreeResponse(BaseModel):
    repo_name: str
    files: List[FileTreeItem]

class FileContentResponse(BaseModel):
    path: str
    content: str
    sha: str
    size: int

class CommitFileRequest(BaseModel):
    user_email: str
    file_path: str
    content: str
    commit_message: str
    branch_name: str

class CommitFileResponse(BaseModel):
    success: bool
    commit_url: Optional[str] = None
    branch: str
    file_path: str
    message: str