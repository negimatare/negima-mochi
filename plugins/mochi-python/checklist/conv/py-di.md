# Dependency injection, settings and the clock

**Check:** No client, engine or session is built at import or in a lazily built `global`; each is built once in the app's lifespan by `bootstrap.py`. `create_app()` does no I/O. Only the settings class reads `os.environ`. Code that needs the time takes an injected clock instead of calling `datetime.now()`. The rules are in `${CLAUDE_PLUGIN_ROOT}/skills/service-layer/SKILL.md`, section "Dependency injection".

**Evidence:** The module-level instance, the `global`, the I/O in `create_app()`, the `os.environ` read or the `datetime.now()` call, at its path and line.

**Important when:** Tests or the OpenAPI export can no longer build the app, or a test cannot replace the dependency or fix the time; otherwise a nit.

**Why:** Dependencies injected from one composition root are what lets a test swap each one.
