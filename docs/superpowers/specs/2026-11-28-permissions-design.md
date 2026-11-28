# Permissions — design

Replaces the single group (learner / author / admin) with permissions that combine.

## Permissions
| Permission | Scope | Gives |
|---|---|---|
| Learner | platform | sees and takes all public courses |
| Team Learner | the user's team | sees and takes that team's courses |
| Team Author | the user's team | creates courses for that team; sees and manages only their own |
| Team Admin | the user's team | manages the team (members, invite code, team permissions, assigned courses), sees every member's progress on My Team |
| Admin | platform | everything; stands alone (not combined) |

The first four combine freely. A user is in at most one team (unchanged), so team permissions always mean that team.

## Courses
- Every course has an owner (course-owners.json, unchanged) and a team: none = public, else the team id. Store the team in a
  new `data/course-teams.json` `{courseId: teamId}`; a course missing there is public.
- Public courses are created by platform Admins. A Team Author's new course (builder or upload) belongs to their team.
- Visible / startable for a user = (public if Learner) ∪ (their team's courses if Team Learner) ∪ (their own courses if Team
  Author) — Admin sees all. This applies to All courses, the course page, enroll, progress upload, latest-courses on the
  main page (public only) and team assignment (a Team Admin assigns only their team's courses).
- Runs a user already started stay theirs (My courses, continue, restart) even if the course is no longer visible.
- Manage (edit, archive, delete, insights, download, fill-steps, revise): own courses for a Team Author; all for Admin.
- A team is deleted → its courses become public (keep them, owner unchanged).

## Users
- `User.perms: { learner?: true; teamLearner?: true; teamAuthor?: true; teamAdmin?: true }`, `User.admin?: true`.
  Team permissions are ignored while the user has no team; leaving a team clears them.
- New sign-in: learner. Joining a team by invite code: + teamLearner. Creating a team (menu or Admin → Teams → New team):
  the creator / chosen main user gets teamAdmin + teamLearner + teamAuthor.
- Who grants: platform Admin — anything to anyone (Admin → Users). Team Admin — teamLearner / teamAuthor / teamAdmin to
  members of their own team (My Team member rows). A team keeps at least one Team Admin; the platform keeps at least one
  Admin.
- Migration on read from the current `role` / `admin` data and businesses.json `admins`: admin stays admin; everyone gets
  learner; a team member gets teamLearner; a business admin gets teamAdmin; a course owner in a team gets teamAuthor (a
  course owner with no team keeps their courses public and gets nothing extra). Business `admins` becomes derived from
  teamAdmin (keep the field in sync or replace its reads — builder's call, one source of truth).

## Limits
- "Courses a learner can take" counts every non-own course started (public or team). "Courses an author can create" counts
  a Team Author's own courses + unpublished new builds. Drop "Other courses an author can take". Per-user overrides stay.

## UI
- Sidebar: Course builder for Team Authors and Admins; My Team for Team Admins; Teams + Admin for Admins.
- Admin → Users: a "Permissions" column with chips (Learner, Team learner, Team author, Team admin, Admin) and a
  "Permissions…" modal with checkboxes (team ones disabled with a hint when the user has no team).
- My Team member rows: the same team checkboxes for Team Admins.
- All courses: a small "Team" chip on team courses.
