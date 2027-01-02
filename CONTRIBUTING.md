# Contributing to Vectr

1. Pick an open issue, or open one before starting a large change.
2. Fork the repository and create a branch such as `fix/issue-12`.
3. Set up the project using [Local Development](Readme.md#local-development).
4. Make one focused change and add a test for behavior you change.
5. Run the checks in [Verification](Readme.md#verification) and open a pull request.

## Adding an open source program

Programs live in [`backend/app/data/programs.py`](backend/app/data/programs.py).
Append an entry and use only dates published by the organizer. Set `checked` to
the day you verified them. No frontend change is needed.

## AI-assisted changes

AI help is welcome. You are responsible for the result: understand the change,
run the checks yourself, and say in the pull request what you verified.

Report security problems through [SECURITY.md](SECURITY.md), not a public issue.
