# Resource paths, versions and schema shape

**Check:** Paths are plural kebab-case nouns, never verbs or camelCase, and every route sits under the version prefix. A domain action is a `POST` to a sub-path, not a field update, and a field update is not modelled as an action. A route returns a response schema, never an ORM row, a domain object or a `dict`; a request schema sets `extra="forbid"`; the API uses one field casing; schema names read well in clients (no `Page_X_`, `Body_x`, or two schemas with one name). The rules are in `${CLAUDE_PLUGIN_ROOT}/skills/api-design/SKILL.md`, sections "Resources and versions" and "Schemas, not the database", and `${CLAUDE_PLUGIN_ROOT}/skills/openapi/SKILL.md`, section "Schemas".

**Evidence:** The path, the route outside the prefix, the returned object, the request schema without `extra="forbid"`, the mixed casing, or the schema name as clients will see it.

**Important when:** Fixing it later would be a migration for clients, such as an ORM row or domain object exposed in the contract; polish that clients cannot see is a nit.

**Why:** Paths and schema names become client code, so they are cheap to fix only before clients depend on them.
