# Platform admin — short design (approved 2026-11-27)

**Why:** the app owner needs one place to manage everyone: other admins, companies, users. Users stay as simple as today (name + email cookie, no passwords).

**Approach:** an `admin` flag on the user record plus an Admin panel. Rejected: a separate admin login (users must stay simple); an env-var admin list (can't be changed from the app).

## Decisions
- `User.admin?: true` in data/users.json. On server start, if no user is admin, the earliest user becomes admin. The first user of a fresh install becomes admin on sign-in.
- Admins make/remove other admins; the last admin cannot be removed (or deleted).
- Sidebar item **Admin** (admins only) → `#/admin`, tabs **Users** and **Companies**.
- Users table: name, email, company, courses created, runs, last active. ⋯: Make admin / Remove admin, Rename, Delete user.
  - Delete user: their runs are removed, the courses they own pass to the acting admin, they leave their company (a company left empty is deleted; if they were its only admin, the earliest remaining member becomes admin). An admin cannot delete themselves.
- Companies table: name, members, admins, invite code, created. Row → that company's Team page (`#/team/c/<businessId>`) with the full admin view. ⋯: Rename, Delete company (people stay as users).
- Admins can edit and delete any course (every owner-only check passes for admins).

## Non-goals
Passwords, real login, audit log, user-facing signup changes.
