import { useEffect, useState } from 'react';
import { repoAPI } from '../services/api';

/** Use the issue passed by the previous page, or load it when the page was opened by link. */
export function useIssue(passedIssue, org, repo, issueNumber) {
    const hasIssue = Boolean(passedIssue?.body !== undefined && passedIssue?.title);
    const key = `${org}/${repo}#${issueNumber}`;
    const [loaded, setLoaded] = useState({ key: null, issue: null });

    useEffect(() => {
        if (hasIssue) return undefined;
        let active = true;
        repoAPI.getIssue(org, repo, issueNumber)
            .then((issue) => { if (active) setLoaded({ key, issue }); })
            .catch(() => { if (active) setLoaded({ key, issue: null }); });
        return () => { active = false; };
    }, [hasIssue, key, org, repo, issueNumber]);

    if (hasIssue) return { issue: passedIssue, ready: true };
    const ready = loaded.key === key;
    return { issue: (ready && loaded.issue) || passedIssue || {}, ready };
}
