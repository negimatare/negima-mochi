# ORM models, sessions and migrations

**Check:** The domain never imports an ORM model. A repository never commits and never lists rows for a screen; that is a query slice. A relationship declares `lazy="raise"` instead of loading implicitly. A session is never shared across requests or awaited from two coroutines at once. A migration imports no app code, an applied migration is never edited, and a rename is expand then contract, not one step. Query cost is not part of this check. The rules are in `${CLAUDE_PLUGIN_ROOT}/skills/persistence/SKILL.md`, sections "ORM models stay in adapters", "Repository and unit of work", "Loading" and "Migrations".

**Evidence:** The ORM import, the repository's commit or screen list, the relationship, the shared or concurrently awaited session, or the migration line, at its path and line.

**Important when:** A session is shared across requests, or the break can corrupt or lose data, fail under async, or break a deploy or an old migration; otherwise a nit.

**Why:** Keeping the ORM behind the repository and each migration self-contained stops a schema change from reaching the rules or the deploy.
