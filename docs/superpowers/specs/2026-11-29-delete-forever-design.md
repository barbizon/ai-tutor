# Delete a course forever — design

## Why
Archived courses pile up. The owner wants to remove one completely, with a frightening confirmation so it never happens
by accident. Learners who took it keep their history, marked "Course was removed".

## Who and where
- Only for an archived course, by whoever can manage it (its owner, or a platform admin).
- A "Delete forever" button (danger style) on each card of the Archived page, and in the Course tools bar of an archived
  course. The existing "Delete course" (soft, restorable) stays as it is for non-archived courses.

## The popup
- Red, impossible to miss: a red border and header, the `challenging` Aura (large), a short shake when it opens
  (respect `prefers-reduced-motion`), title "Delete <course title> forever?".
- Facts from the server (`GET /api/courses/:id/delete-check`):
  - "N people have not finished it" (runs of this course not at `completed`, any user, binned runs included) — in bold red
    when N > 0; "Everyone who started it has finished" when 0.
  - "Last opened: <date> (<n> days ago)" — the latest `lastActivityAt` of any run of the course; "Never started" if none.
  - "M people took it in total" and, when present, "K translations stay" (other courses linked by translatedFrom).
- Text: "This cannot be undone. The course, its lessons, builds, ratings and approvals are erased. People who took it
  keep their history, marked Course was removed."
- The "Delete forever" button is disabled with a countdown ("Delete forever (10)") and becomes clickable after 10
  seconds. "Keep the course" closes the popup. Closing and reopening restarts the countdown.

## What is erased (`DELETE /api/courses/:id/forever`, 409 unless archived)
- The course folder, and any soft-deleted copies of it in data/deleted-courses.
- Its entries in course-owners, course-teams, course-approvals, course-estimates, archived-courses, ratings and comments,
  and team assignments (businesses `assigned`).
- Builds whose courseId is this course (build folders, drafts included).
- Kept: usage.jsonl and wallet history (money records), other courses' `translatedFrom` (a missing source is ignored).

## Learners' runs
- Before erasing, each run of the course gets `courseRemoved: { title, icon, color, at }` in its progress.json.
- My courses shows such a run as a muted card: icon, title, "Course was removed on <date>", its last grades if any, and only
  "Download my progress" and "Move to Recycle bin". No Continue.
- Opening a removed run (old link) shows "This course was removed" with a link to My courses, never an error.
- Lists that assume the course exists (My Team course lines, insights, review count, certificate, study time per course)
  show the stored title or skip the run, never crash.

## Out of scope
Undo. Deleting courses that are not archived (archive first).
