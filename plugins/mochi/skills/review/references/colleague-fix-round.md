# The fix round on a colleague's pull request

Step 7 of the review skill, with three differences:

- **This branch only.** Skip item 3 of step 7. Name a finding whose bug is in
  the part below, and leave it open: a restack would force-push the
  colleague's branches.
- **No push without a yes.** Never give the commit request "; push", also when
  the arguments say `push`. When the fixes are committed, and the last round
  has run, read
  `gh pr view <n> --json isCrossRepository,maintainerCanModify,headRefName,headRepository,headRepositoryOwner`.
  A fork (`isCrossRepository`) with `maintainerCanModify: false`, or with no
  `headRepository`, cannot take the commits: push nothing, and say why. Else
  ask one time whether to push them, with their number, the branch and the
  author. On a yes, run the project's "Before a push to an open PR" list, then
  `git push <remote> HEAD:<headRefName>`. `<remote>` is the remote whose URL is
  the head repository's, else that URL. Never push with the branch's own push
  settings: for such a fork they can name the base repository, where the push
  makes a stray branch.
- **With no push** (a no, a refusal or a fork that cannot take it), say that
  the commits are only local, and offer the comments of step 8, with `--ids`,
  for every finding that a fix round of this review fixed and that is not
  pushed, from all its rounds: the colleague's branch still has them.
