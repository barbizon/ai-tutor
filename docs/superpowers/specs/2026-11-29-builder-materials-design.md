# Course builder: the owner's materials — design

## Why
Owners often already have material (a syllabus, notes, a handbook) and want the course built from it rather than
designed from scratch.

## Decisions (owner asked for the most usable choices)
- Up to 5 files per new-course build, each up to 10 MB. Types: PDF, Word (.docx), Markdown (.md), plain text (.txt).
- Default: the files are strong guidance. A checkbox "Follow my files exactly" makes the outline mirror their structure.
- With at least one file, the description becomes optional (title, category and language stay required).
- The files are private: kept under data/builds/<id>/materials/, which is git-ignored even though the rest of data/ is
  shipped. Deleting the build deletes them.
- Only for new-course builds (not fill-steps, revise or translate).

## New-course form
- Below the description: "Your materials (optional)" — a file picker and drop zone, "Up to 5 files: PDF, Word, Markdown
  or text, 10 MB each". Each chosen file shows as a row (name, size, remove ✕). A wrong type, too big a file or a sixth
  file shows a short inline message and is not added.
- With files chosen, a checkbox appears: "Follow my files exactly (same modules, lessons and order)" — unchecked by
  default, with a one-line hint: "Unchecked: the AI uses them as the main source but may merge, split or add lessons, and
  says why."
- Create uploads the files with the build. The build page lists the materials (name, size) and the mode.

## Storage and reading
- PDF, .md and .txt are stored as uploaded. A .docx is converted to Markdown-ish plain text at upload (paragraphs,
  headings, list items; no images), stored as `<name>.docx.md` next to the original; the original is kept for the record.
- The builder AI reads them: text files through its existing read tool (extended to the materials folder, read-only),
  PDFs through the CLI's own Read tool allowed only for that folder.
- A file that cannot be read (corrupt .docx, encrypted PDF) is reported on the build page; the build continues with the
  others.

## Builder behaviour
- The build's materials list (file names, mode) is in the interview and every unit prompt.
- Builder rules, a "Owner's materials" section:
  - Read every material before asking anything; never ask what they already answer; the interview may be one short
    confirmation.
  - They are the primary source for scope, order, terms and facts. Keep their terminology. Do not contradict them; if
    something in them looks wrong or outdated, keep it and say so in the outline summary.
  - Mode "exact": modules and lessons mirror the materials' structure and order (one lesson per syllabus unit unless a
    unit is clearly too big — then say so); the AI writes the content, steps and assessments.
  - Mode "guide": the materials set scope and order, the AI may merge, split or add lessons and lists each change with a
    one-line reason in the outline summary.
  - Content not in the materials (examples, exercises, explanations) is allowed and expected; facts beyond them follow the
    existing research rules.

## Out of scope
Images inside files, more than 5 files, attaching files to other build kinds, editing materials after the build starts.
