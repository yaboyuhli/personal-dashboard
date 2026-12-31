# How changes are made

1. **Issue:** describe one small piece of work and how to tell it is done.
2. **Branch:** start from `main`, for example `feature/tasks-list` or `fix/startup-crash`.
3. **Pull request:** fill in the template and link the issue. Keep it to one purpose.
4. **Checks:** the automatic checks must pass.
5. **Review:** a reviewer who did not write the change checks it. Real problems are fixed in the same pull request.
6. **Merge:** the maintainer squash-merges, so `main` gets one commit per change.

Nobody pushes directly to `main`.

## Tests
Prefer one test that follows a real user journey through several parts over many small ones. Add small direct tests only where a miss would be serious, such as permission rules.

Questions about a change belong in its pull request.
