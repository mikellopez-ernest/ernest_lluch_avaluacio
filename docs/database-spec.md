# Shared Spreadsheet Database Specification

This project uses Google Drive spreadsheets as a shared database layer for Google Apps Script projects.

Each logical table is represented by a Google Spreadsheet. A central registry spreadsheet maps logical table names to spreadsheet IDs.

## Database Registry

Apps Script projects that use the shared database must define a script property named `db`.

The `db` property value is the spreadsheet ID of the database registry spreadsheet.

### Registry Schema

Sheet name: `tables`

| Column | Value | Meaning |
| --- | --- | --- |
| A | logical table name | Human-readable logical table name. |
| B | spreadsheet ID | Google Spreadsheet ID for that logical table. |

The registry stores spreadsheet IDs, not sheet IDs. The application decides which sheet inside the logical table spreadsheet it needs.

### Connection Flow

1. Read script property `db`.
2. Open the registry spreadsheet by ID.
3. Open sheet `tables`.
4. Read all rows.
5. Find the row where column A matches the requested logical table name.
6. Use column B as the spreadsheet ID for that logical table.
7. Open the logical table spreadsheet by ID.
8. Open the required sheet inside that spreadsheet.

```js
const dbId = PropertiesService.getScriptProperties().getProperty('db');
const registrySpreadsheet = SpreadsheetApp.openById(dbId);
const tablesSheet = registrySpreadsheet.getSheetByName('tables');
```

### Logical Tables

| Logical table | Sheets used |
| --- | --- |
| `Dades de professors` | `Llista`, `leave_absence` |
| `Càrrega lectiva` | `assignatures`, `carrecs` |
| `Horaris` | `GPU001` |
| `Dinantia` | `dinantia_2_dades_alumnes`, `teachers_2_dinantia`, `contacts_cache` |
| `Grades` | `subjects_cache`, `pendents_config`, `pendents_students_cache`, `pendents_import_aliases`, `avaluacions`, generated evaluation/config/tutoria/tutorial-group sheets, and global `av_session` batch/audit sheets |

The old `Grades` -> `subjects` table is obsolete and must not be used for the new configuration workflow.

## Table: Dades De Professors

Logical table name in registry: `Dades de professors`

This logical table contains teacher metadata and leave/substitution data.

### Sheet: Llista

`Llista` contains teacher metadata.

Row 1 contains headers. Data starts in row 2.

| Column | Header | Meaning |
| --- | --- | --- |
| A | `ESP` | Legacy/original teacher code. It is not used by the current endpoint substitution join. |
| B | `DEPT.` | Department code. |
| C | `NOM` | First name. |
| D | `COGNOM1` | First surname. |
| E | `COGNOM2` | Second surname. |
| F | `REDUIT` / `REDUÏT` | Short teacher code used by timetable and substitution logic. |
| G | `SITUACIO` | Employment/status description. Do not infer substitute status from this field. |
| H | `JORNADA` | Workload or schedule fraction. |
| I | `DNI` | ID document value. |
| J | `TELF` | Phone number. |
| K | `XTEC` | XTEC email. |
| L | `CORREU` | Email field. Fallback source for `subjects_cache.teacher_email`. |
| varies | `CORREU INSTIT` | Main institutional email field. Preferred source for `subjects_cache.teacher_email`. |
| M | `NOUS` | New teacher boolean flag. |
| N | `ACTIU` | Active teacher boolean flag. |
| O | `BAIXA?` | Leave-of-absence boolean flag. |
| P | `SUBST?` | Substitute boolean flag. This is the only source of substitute status. |

### Teacher Rules

`REDUIT` / `REDUÏT` is the short teacher code used by normal application, timetable, and substitution operations.

`ESP` is retained as teacher metadata. Current endpoint substitution resolution
does not join leave rows through this field.

Teacher full names are built from:

```text
NOM + " " + COGNOM1 + " " + COGNOM2
```

Blank name parts must be omitted.

Teacher sorting should normally use:

1. `COGNOM1`
2. `COGNOM2`
3. `NOM`

Boolean readers must treat both real boolean `true` and string `"TRUE"` as true.

Boolean writers must write real booleans, not strings.

### Active Teacher Rule

A teacher is active when:

```text
ACTIU = TRUE
```

### Substitute Teacher Rule

A teacher is an eligible substitute when:

```text
ACTIU = TRUE
AND
SUBST? = TRUE
```

Do not infer substitute status from `SITUACIO`. `SUBST?` is the only source of substitute status.

### Sheet: leave_absence

`leave_absence` tracks original teachers who are, or have been, covered by substitutes.

Row 1 contains headers. Data starts in row 2.

| Column | Header | Meaning |
| --- | --- | --- |
| A | `row_id` | Original row number in `Llista`. |
| B | `teacher_code` | Main/original teacher `REDUIT` / `REDUÏT` from `Llista` column F. |
| C | `substitute_code` | Substitute teacher `REDUIT` / `REDUÏT` from `Llista` column F. |
| D | `start_date` | Leave start date. |
| E | `end_date` | Leave end date. Blank means the leave is still active. |
| F | `comments` | Free comments. |

### Leave/Substitute Rules

Both `leave_absence.teacher_code` and `leave_absence.substitute_code` use
`Llista.REDUIT` / `Llista.REDUÏT`. The first identifies the main teacher and the
second identifies the acting substitute. Do not join either field to `ESP`.

A leave is active when the relevant date is between the start and end dates, inclusive:

```text
start_date <= relevant_date <= end_date
```

If `end_date` is blank, treat the leave as still active.

For schedule and timetable applications, the relevant date is usually today in timezone `Europe/Madrid`.

When an endpoint starts from a logged-in teacher whose `SUBST?` value is true:

1. Match the acting teacher's `Llista.REDUIT` / `Llista.REDUÏT` to
   `leave_absence.substitute_code`.
2. Keep only a leave active today in `Europe/Madrid`.
3. Read `leave_absence.teacher_code` and match it back to the main teacher's
   `Llista.REDUIT` / `Llista.REDUÏT`.
4. Use the main teacher's full name for responsibility lookup while retaining
   the logged-in substitute as the acting user.
5. Fail clearly if no active leave or main teacher can be resolved; do not guess
   which responsibilities the substitute represents.

When resolving the effective teacher for a timetable row:

1. Read the scheduled teacher code from `Horaris` -> `GPU001` column C.
2. Match it to `Llista.REDUIT` / `Llista.REDUÏT`.
3. Search active rows in `leave_absence`.
4. Match `leave_absence.teacher_code` against that teacher's `REDUIT` /
   `REDUÏT`.
5. If an active leave exists, read `leave_absence.substitute_code`.
6. Match the substitute code to `Llista.REDUIT` / `Llista.REDUÏT`.
7. Use the substitute as the effective teacher.
8. If no active leave exists, keep the original scheduled teacher.
9. If substitute data is invalid or missing, keep the original scheduled teacher and do not break the application.

## Table: Càrrega Lectiva

Logical table name in registry: `Càrrega lectiva`

This logical table contains the subject catalog.

### Sheet: assignatures

`assignatures` translates short subject codes into full subject names.

Row 1 contains headers. Data starts in row 2.

| Column | Header | Meaning |
| --- | --- | --- |
| A | `short_name` | Short subject code. This matches timetable subject codes. |
| B | `ETAPA` | Educational stage. |
| C | `full_name` | Full subject name for display. |
| D | `untis_name` | Subject name/code as used by Untis. |
| E | `true_subject` | Canonical or normalized subject value. |

### Subject Rules

To display a subject:

1. Read the source subject code.
2. Match it against `assignatures.short_name`.
3. If a match exists and `assignatures.full_name` is not blank, use `assignatures.full_name`.
4. If no match exists, or `full_name` is blank, fall back to the raw subject code.

Use `short_name` or the raw subject code as the stable internal value.

Use `full_name` as the user-facing display value.

### Sheet: carrecs

`carrecs` maps teacher responsibilities to assigned teachers.

Row 1 contains headers. Data starts in row 2.

Required headers:

| Header | Meaning |
| --- | --- |
| `carrec` | Responsibility name/code. |
| `asignado?` / `assignat?` / `asignado` | Full teacher name assigned to the responsibility. |

Teacher responsibility lookup:

1. Build the teacher full name from `Dades de professors` -> `Llista`.
2. Normalize accents and case.
3. Match it against `asignado?`, `assignat?`, or `asignado`.
4. Collect each matching `carrec`.

These responsibilities are used by web apps to resolve Dinantia group
visibility through `Dinantia` -> `teachers_2_dinantia`.

## Table: Horaris

Logical table name in registry: `Horaris`

This logical table contains the high school timetable.

### Sheet: GPU001

`GPU001` stores the schedule session by session.

This sheet has no headers.

| Column | Field | Meaning |
| --- | --- | --- |
| A | `id` | Autonumeric row identifier. |
| B | `class_code` | Class/group code. |
| C | `teacher_code` | Teacher code. Matches `Dades de professors` -> `Llista.REDUIT` / `Llista.REDUÏT`. |
| D | `subject_code` | Subject code. Matches `Càrrega lectiva` -> `assignatures.short_name`. |
| E | `classroom_name` | Classroom name. |
| F | `weekday` | Day of the week, from `1` Monday to `5` Friday. |
| G | `schedule_hour` | Schedule hour, from `1` to `12`. |

### GPU001 Rules

Because `GPU001` has no headers, implementations must read this sheet by fixed column position.

Teacher resolution:

```text
Horaris.GPU001 column C = Dades de professors.Llista.REDUIT / REDUÏT
```

Subject resolution:

```text
Horaris.GPU001 column D = Càrrega lectiva.assignatures.short_name
```

Group resolution:

```text
Horaris.GPU001 column B = Dinantia.dinantia_2_dades_alumnes.untis_group_name
```

## Table: Dinantia

Logical table name in registry: `Dinantia`

This logical table maps group names/codes between Dinantia, student-data sheets, incidences, and Untis/timetable data.

### Sheet: dinantia_2_dades_alumnes

Row 1 contains headers. Data starts in row 2.

| Column | Header | Meaning |
| --- | --- | --- |
| A | `id` | Autonumeric row identifier. |
| B | `dinantia_group_name` | Group name in the Dinantia app. |
| C | `dades_alumnes_sheet` | Student-data sheet name. Not used by the current configuration workflow. |
| D | `dinantia_group_name_incidencies` | Dinantia incidences group name. Not used by the current configuration workflow. |
| E | `untis_group_name` | Comma-separated group code aliases used in `Horaris` -> `GPU001` column B. |

### Dinantia Group Rules

To resolve a timetable group code into a Dinantia group name:

1. Read `Horaris` -> `GPU001` column B.
2. Split `Dinantia` -> `dinantia_2_dades_alumnes.untis_group_name` by comma.
3. Match the timetable group code against any split alias.
4. Use `dinantia_2_dades_alumnes.dinantia_group_name` as the resolved group name.

Example:

```text
untis_group_name = PER1A,PER1B
```

Both `PER1A` and `PER1B` from `GPU001` resolve to the same `dinantia_group_name`.

Relationship:

```text
Horaris.GPU001.class_code = any comma-separated alias in Dinantia.dinantia_2_dades_alumnes.untis_group_name
```

Mapping integrity is important. Each normalized `untis_group_name` alias should
belong to only one `dinantia_group_name`. If the same alias appears in more than
one row, the current implementation keeps the first mapping it reads and ignores
later duplicates. If a cache row resolves to an unexpected group name, first
check this mapping table for wrong aliases, duplicate aliases, or aliases stored
under the wrong Dinantia group.

### Sheet: teachers_2_dinantia

`teachers_2_dinantia` maps responsibilities to visible Dinantia groups and
admin privileges.

Row 1 contains headers. Data starts in row 2.

Required headers:

| Header | Meaning |
| --- | --- |
| `carrec` | Responsibility name/code. Matches `Càrrega lectiva` -> `carrecs.carrec`. |
| `dinantia_group_names` | Comma-separated Dinantia group names/IDs or `ADMIN_PRIVILEGES`. |

Visibility rules:

1. Resolve the current teacher's responsibilities from `Càrrega lectiva` -> `carrecs`.
2. Match each responsibility to `teachers_2_dinantia.carrec`.
3. Split `dinantia_group_names` by comma.
4. Treat `ADMIN_PRIVILEGES` as an admin marker, not as a group.
5. Treat every other split value as a visible Dinantia group for that teacher.

The configuration endpoint maps these visible Dinantia group values to local
`subjects_cache.group` codes through the aligned `subjects_cache.group_name`
values.

### Sheet: students_cache

Located in the logical `Dinantia` spreadsheet. This is the canonical student
identity source for pending-subject imports. Row 1 starts with these fields:

| Column | Header | Meaning |
| --- | --- | --- |
| A | `student_id` | Stable Dinantia student identifier, treated as a string. |
| B | `student_name` | Full canonical student name. |
| C | `student_email` | Student email; may be blank. |
| D | `group_name` | Current canonical class group. |

The remaining source headers are `student_data_sheet`, `parent_ids`, `birthdate`,
`birthdate_sort_key`, `age`, `document`, `study_type`, `is_adult`, `is_14_plus`,
and `photo_url`. The `pendents_config` app reads only A:D. It does not modify
this source or expose the remaining personal-data fields. Repeated student IDs
may represent different group entries. The importer consolidates equivalent
entries, preserves distinct groups, and exposes conflicting names/emails in the
review popup. Selection keys distinguish source entries; destination student IDs
always retain the canonical `student_id`.

### Sheet: contacts_cache

`contacts_cache` stores local contact snapshots used by closed-evaluation
bulletin delivery. `av_session` reads this sheet and does not call the Dinantia
API while sending.

Required headers:

| Header | Meaning |
| --- | --- |
| `student_id` | Dinantia student account ID; joins to `{sheet_name}_tutoria.student_account_id`. |
| `student_name` | Student display name. |
| `group_name` | Contact cache group value. Informational for bulletin sending. |
| `contact_id` | Dinantia contact identifier. |
| `contact_position` | Contact order. Lower numeric positions are selected first. |
| `contact_name` | Contact display name. |
| `contact_email` | Delivery address. Blank addresses are ignored. |
| `contact_phone` | Contact telephone. Not used for bulletin email. |

For bulletin delivery, rows are matched by exact trimmed `student_id`, sorted
by numeric `contact_position`, and limited to the first two contact rows. A
blank `contact_email` in either selected row is ignored; it does not cause a
later contact to replace that position. The stable relation is the account ID;
student names must not be used as the primary join.

### subjects_cache Post-Processing Rules

After all substitutions are resolved:

1. Delete any cache row without a value in column C, `group_name`.
2. Sort the entire cache table by column C, `group_name`.

## Table: Grades

Logical table name in registry: `Grades`

The old `Grades` -> `subjects` source table is deleted/obsolete.

The current configuration workflow uses the derived `subjects_cache` sheet. The `Grades` spreadsheet also contains `avaluacions`, which registers evaluation-period grade sheets.

### Sheet: avaluacions

`avaluacions` registers evaluation periods and points to the sheet where each period's grade data is stored.

The referenced grade-data sheets are always inside the same `Grades` spreadsheet.

Row 1 contains headers. Data starts in row 2.

| Column | Header | Meaning |
| --- | --- | --- |
| A | `id` | Autonumeric value that identifies each register. |
| B | `nom_av` | Name of the evaluation period, for example `1a avaluació`. |
| C | `sheet_name` | Name of the sheet, inside the `Grades` spreadsheet, where that evaluation period's data is stored. |
| D | `Estat` | Evaluation workflow status. |

#### avaluacions Rules

`id` is the stable row/register identifier.

`nom_av` is the human-readable evaluation period name shown to users.

`sheet_name` stores a sheet name, not a spreadsheet ID. The target sheet must exist inside the `Grades` spreadsheet.

`Estat` must use a validation list with these allowed values:

```text
Creada
Avaluació professors
Mode junta
Tancada
```

When a new evaluation is created, `Estat` must be set to `Creada`.

`sheet_name` is the canonical header. Existing readers may accept legacy
`sheet_id` as a fallback. The configuration writer repairs column C to
`sheet_name` when it registers a new evaluation; consumers must not create new
`sheet_id` headers.

#### Evaluation State Contract

No endpoint automatically advances `Estat`; changing state is an explicit
administrative workflow outside the three endpoint UIs. The applications
consume the state as follows:

| `Estat` | `configuration` | `teacher_pannel` | `av_session` |
| --- | --- | --- | --- |
| `Creada` | Initial value written at creation. | Not selectable. | Not selectable; if every registered evaluation is `Creada`, show the not-started error. |
| `Avaluació professors` | Registry only. | Grades are editable for owned rows; property admins may edit all rows. | Student/subject views are available, grade controls are disabled, and `Comentari_tutor` is editable. |
| `Mode junta` | Registry only. | Not selectable. | Grades, `Comentari_tutor`, and `Comentari_grup` are editable. |
| `Tancada` | Registry only. | Not selectable. | Grading UI is replaced by bulletin status, document generation, exports, and email delivery. |

State spelling is exact. The canonical closed value is `Tancada`, never
`Tancat`.

### Sheet: pendents_config

Owned by the `pendents_config` web app. Row 1 contains the exact headers below;
data starts in row 2. This sheet is separate from any `pendents` sheet.

| Column | Header | Meaning |
| --- | --- | --- |
| A | `id` | Stable numeric record ID, allocated when saving a new row. |
| B | `nivell` | `1r ESO`, `2n ESO`, `3r ESO`, `4t ESO`, `1r BAT`, or `2n BAT`. |
| C | `assignatura` | Required subject display name. Unique within the level (case-insensitive, Unicode NFC). |
| D | `departament` | Optional default department from the list below, or a nonblank department already saved in this column. |
| E | `criteris_recuperacio` | Optional plain recovery-criteria string. Preserves whitespace and newlines; maximum 50,000 characters. |
| F | `updated_by` | Normalized active-user email recorded by the server on the last actual row change. |
| G | `updated_at` | Server timestamp of the last actual row change, stored as a Sheets datetime. |

The app automatically appends F/G when it opens an existing five-column sheet.
Blank audit fields are initialized only by `Desar criteris` on a saved row, even
when the criteria text is unchanged. Table saves and new/imported rows leave them
blank. Once initialized, actual edits update both fields; unchanged rows retain
their metadata. Browser-supplied audit values are ignored. API timestamps are ISO
strings; sheet cells use `dd/MM/yyyy HH:mm:ss`. Teacher display names are resolved
from `Dades de professors` -> `Llista.CORREU INSTIT` and name columns C/D/E, with
email as fallback. Names are response-only and do not change row identity.

Departments: `Català`, `Castellà`, `Llengües extrangeres`, `Matemàtiques`,
`Biologia / FiQ`, `Tecnologia`, `Socials`, `ViP / Música`, `Educació Fisica`,
`Orientació`, `Informàtica`. The row dropdown and save validation also accept
nonblank department values already saved in column D. Values are trimmed and
normalized to Unicode NFC. Saving all rows must not reject a legitimate existing
department merely because it differs from the original defaults.

Subject import reads `subjects_cache` and deduplicates by ESO or BAT level and subject;
it never rebuilds or changes the cache. New/imported records start with blank criteria; existing criteria survive imports
and other edits. The destination is created on first save if missing. Existing headers must match exactly before writing. Endpoint access,
merge, validation, and concurrent-edit behavior belong to
`pendents-config-spec.md`.

### Sheet: pendents_students_cache

Located in `Grades` and owned by `pendents_config`. Created with the exact
headers below when the Alumnes tab first loads, if absent. An incompatible
existing sheet is rejected without overwriting it.

| Column | Header | Meaning |
| --- | --- | --- |
| A | `id` | Stable numeric record ID, allocated to new student/subject pairs. |
| B | `student_id` | Canonical `Dinantia.students_cache.student_id` as a string. |
| C | `student_name` | Canonical student full name. |
| D | `student_email` | Canonical student email, possibly blank. |
| E | `student_group` | Canonical `students_cache.group_name`, not the raw XLSX class label. |
| F | `subject_id` | Stable `pendents_config.id` as a string; distinguishes the same subject at different levels. |
| G | `subject_name` | `pendents_config.assignatura` display name. |

One row exists per exact `student_id + subject_id` pair. Import replaces the
canonical values of existing pairs while preserving their IDs; missing pairs
are appended and unrelated pairs are retained. Duplicate import pairs are
consolidated. Subject IDs still referenced here are reserved against reuse when
new configuration subjects are saved. The student source, subject configuration, and source XLSX remain
unchanged. Matching, correction, authorization, and concurrency are specified in
`pendents-config-spec.md`.

### Sheet: subjects_cache

`subjects_cache` is a derived cache built from timetable sessions in `Horaris` -> `GPU001`, enriched with group, teacher, and subject display data.

The sheet must be rewritten entirely every time the cache-building function is called.

The cache-building function must be public so it can be run directly.

| Column | Header | Meaning |
| --- | --- | --- |
| A | `id` | Autonumeric value for each cache row. |
| B | `group` | One or more values from `Horaris` -> `GPU001` column B. Multi-group events are comma-joined. |
| C | `group_name` | One or more resolved Dinantia group names. Multi-group events are comma-joined. |
| D | `prof_reduit` | Value from `Horaris` -> `GPU001` column C. |
| E | `teacher_full_name` | Resolved teacher full name from `Llista`: `NOM COGNOM1 COGNOM2`. |
| F | `teacher_email` | Resolved teacher email from `Llista.CORREU INSTIT`. |
| G | `mat_reduit` | Value from `Horaris` -> `GPU001` column D. |
| H | `subject_full_name` | Resolved subject display name from `assignatures.full_name`. |
| I | `subject_dinantia_group_av` | Dinantia group ID selected for assessment. Defaults to `group_name` when rebuilt from `GPU001`. |
| J | `materia_clau` | Boolean checkbox. Marks the cache row used to derive `grup_tutoria` for each student. |
| K | `order` | Optional numeric display order. Lower numbers appear first. Empty values sort last. |

Important: Dinantia group IDs are strings and can look like human-readable group names, for example `1r ESO A`. Do not assume numeric IDs.

Important: `subjects_cache.group` is a comma-separated array when a single
timetable event affects multiple groups. Consumers must split by comma and match
exact normalized group codes, not use substring matching.

### subjects_cache Build Flow

1. Read all rows from `Horaris` -> `GPU001` into an in-memory array.
2. First pass: group rows by `group + subject`, using `GPU001` column B and column D.
3. Inside each `group + subject`, count how many scheduled rows/hours each teacher has.
4. Keep only the teacher or teachers with the highest row count for that `group + subject`.
5. If multiple teachers are tied for the highest row count, keep all tied teachers.
6. Delete rows for teachers with fewer rows in that `group + subject`.
7. Still in the first pass, collapse repeated rows where `group + teacher + subject` all match, leaving one row per combination.
8. Second pass: group the cleaned rows by `GPU001` column A, the event code.
9. Inside each event-code group, if the same teacher and subject appear in multiple groups, collect those distinct group codes.
10. Write one cache source row per kept `event code + teacher + subject`.
11. In that source row, join collected group codes with commas in `subjects_cache.group`.
12. Resolve each joined group code independently into a Dinantia group name.
13. Join resolved Dinantia group names with comma-space in `subjects_cache.group_name`.
14. Resolve teacher, teacher email, and subject display values.
15. Set `materia_clau = TRUE` for rows whose resolved subject is `TUTORIA`; set all other rows to `FALSE`.
16. Keep only one `materia_clau = TRUE` row per individual local group code.
17. Set `order = 0` for default `TUTORIA` / `materia_clau` rows; leave other rows blank unless manually edited later.
18. Delete rows without a resolved `group_name`.
19. Sort rows by `group_name`, then `order`, then subject and teacher.
20. Clear/rewrite `Grades` -> `subjects_cache` entirely.
21. Write headers, all derived rows, and a checkbox validation rule on column J.

The first pass uses row counts as the number of scheduled hours for each
teacher inside a `group + subject` combination. A teacher with fewer rows/hours
is discarded for that combination; tied teachers are retained.

Example:

```text
471  2A  LOPINF  DIG  2E  2  6
471  2B  LOPINF  DIG  2E  2  6
471  2C  LOPINF  DIG  2E  2  6
471  2D  LOPINF  DIG  2E  2  6
471  2E  LOPINF  DIG  2E  2  6
```

These rows share the same event code, teacher, and subject, and differ only by group. They produce one cache row:

```text
group = 2A,2B,2C,2D,2E
prof_reduit = LOPINF
mat_reduit = DIG
```

### subjects_cache Field Resolution

`group`:

```text
subjects_cache.group = Horaris.GPU001 column B
```

For multi-group event rows:

```text
subjects_cache.group = comma-joined Horaris.GPU001 column B values for the event
```

`group_name`:

```text
subjects_cache.group_name = Dinantia.dinantia_2_dades_alumnes.dinantia_group_name
where Horaris.GPU001 column B = Dinantia.dinantia_2_dades_alumnes.untis_group_name
```

For multi-group event rows, resolve each comma-separated `subjects_cache.group` code separately and join the resolved names with comma-space.

`subjects_cache.group` must be treated as a comma-separated array of group codes by consumers. For example, if `subjects_cache.group = 1F,2F`, the same cache row belongs to both `1F` and `2F`.

`prof_reduit`:

```text
subjects_cache.prof_reduit = Horaris.GPU001 column C
```

`teacher_full_name`:

```text
subjects_cache.teacher_full_name = Dades de professors.Llista NOM + COGNOM1 + COGNOM2
where Horaris.GPU001 column C = Dades de professors.Llista.REDUIT / REDUÏT
```

`teacher_email`:

```text
subjects_cache.teacher_email = Dades de professors.Llista.CORREU INSTIT
where Horaris.GPU001 column C = Dades de professors.Llista.REDUIT / REDUÏT
```

If `CORREU INSTIT` is blank or unavailable, the implementation may fall back to other email-like teacher fields, including `CORREU` and `XTEC`, and finally the first value in the teacher row that looks like an email address.

`mat_reduit`:

```text
subjects_cache.mat_reduit = Horaris.GPU001 column D
```

`subject_full_name`:

```text
subjects_cache.subject_full_name = Càrrega lectiva.assignatures.full_name
where Horaris.GPU001 column D = Càrrega lectiva.assignatures.short_name
```

The configuration endpoint can also save manual free-text subject names. In
that case `subject_full_name` stores the typed name and `mat_reduit` may remain
blank unless the typed value matches an existing subject catalog row.

`subject_dinantia_group_av`:

```text
subjects_cache.subject_dinantia_group_av = Dinantia group id selected in the endpoint
```

When `subjects_cache` is rebuilt from `GPU001`, this field may initially be filled with `group_name` as a fallback. Manual endpoint edits should replace it with a Dinantia group ID.

For compatibility, any process that consumes `subject_dinantia_group_av` must resolve each comma-separated value against Dinantia group `id`, `name`, and `tag`. The resolved group IDs are the values used to match students.

When a cache row contains multiple local groups, `group_name` and the fallback
`subject_dinantia_group_av` may contain multiple comma-separated display names.
Before creating evaluations, the configuration UI may be used to choose a
specific Dinantia group ID to assess whenever the fallback is ambiguous. If the
fallback remains a comma-separated group list, evaluation generation must expand
students from every resolved group in that list.

`materia_clau`:

```text
subjects_cache.materia_clau = TRUE when the row is the tutorial/key subject for its local group
```

When rebuilt from `GPU001`, rows whose resolved `subject_full_name` or raw
`mat_reduit` normalizes to `TUTORIA` are checked by default. All other rows are
unchecked by default. The configuration endpoint may change this manually, but
only one row may be checked for each individual value in `subjects_cache.group`.
For multi-group rows, one checked row may be the key row for every group code
contained in that comma-separated `group` array.

`order`:

```text
subjects_cache.order = optional numeric subject order
```

Lower values appear first in every consumer that displays subjects or generated
evaluation rows. `order = 0` is reserved for the default tutorial/key subject so
it appears first in the configuration page. Empty or non-numeric values are
treated as blank and sorted after numbered rows. If two rows have the same
order, sort by `subject_full_name`, then `teacher_full_name`.

If group, teacher, or subject references cannot be resolved, the cache builder should preserve the source code and leave the unresolved display value blank or fall back to the source code when a user-facing value is required.

## Generated Evaluation Sheets

Generated evaluation sheets are created by the configuration endpoint and later
edited by the teacher panel. Their layout is part of the database contract
because multiple scripts depend on it.

Each newly created evaluation produces four sheets in the logical `Grades`
spreadsheet: `{sheet_name}`, `{sheet_name}_config`,
`{sheet_name}_tutoria`, and `{sheet_name}_tutoria_grups`. Before creating any
of them, the configuration endpoint must verify that none of the four names
already exists. Existing evaluations are not migrated automatically.

### Group Identity Across Applications

The project has three related group fields that are not interchangeable:

| Field | Meaning | Primary consumer |
| --- | --- | --- |
| `subjects_cache.group` / generated `group` | Local timetable/configuration group code or comma-separated code array, for example `4A,4B`. | `configuration` |
| `subjects_cache.group_name` / generated `group_name` | Aligned Dinantia display membership copied from cache; may also be comma-separated. | `teacher_pannel` |
| generated `grup_tutoria` | Final tutorial-group identity assigned per student from the key/tutoria row. | `av_session` |

The configuration app maps responsibility-visible Dinantia values back to local
`group` codes. The teacher panel builds its group selector from `group_name`.
The evaluation-session app filters students, subjects, comments, exports, and
closed bulletins by `grup_tutoria`. A consumer must split comma-separated
members and compare complete normalized members; substring matching is invalid.

### Evaluation Registry Row

Append one row to `Grades` -> `avaluacions`:

| Column | Value |
| --- | --- |
| `id` | Next autonumeric value. |
| `nom_av` | Original evaluation name entered by the user. |
| `sheet_name` | Normalized main evaluation sheet name. |
| `Estat` | `Creada`, with validation applied to the cell. |

### Config Sheet Layout

Config sheet name:

```text
{evaluation_sheet_name}_config
```

| Column | Header | Values |
| --- | --- | --- |
| A | `data de creació` | Row 2 contains creation datetime formatted as `yyyymmdd:HHmm`. |
| B | `Avaluació de les matèries` | Row 2 onward contains the subject-evaluation values. |
| C | `avaluacio_reduit` | Row 2 onward contains the reduced label for the subject-evaluation value in column B. |
| D | `Color` | Row 2 onward contains the hex color for the subject-evaluation value in column B. |
| E through the penultimate column | Concept name | Row 2 onward contains allowed option values. Blank/no values means open text. |
| Final column | `need_confirmation` | Row 2 contains a Boolean. Remaining rows are blank. |

`avaluacio_reduit` is a short label for the subject-evaluation value. If the
user leaves it blank, write a blank value and let consumers fall back to column
B when a reduced label is needed.

`Color` values must be six-digit hex colors, such as `#FFFFFF` or `#2F80ED`.
If no color is selected for a subject-evaluation value, write `#FFFFFF`.

Old config sheets may not have `avaluacio_reduit` or may have `Color` in column
C. Consumers must inspect config headers:

- If column C is `avaluacio_reduit` and column D is `Color`, reduced labels are
  read from C, colors from D, and concept columns start at E.
- If column C is `Color`, treat it as the previous color-only layout: colors
  are read from C and concept columns start at D.
- If column C is neither `avaluacio_reduit` nor `Color`, treat it as the oldest
  layout: there are no reduced labels or colors, and concept columns start at C.

The `avaluacio_reduit` and `Color` columns are metadata for `Avaluació de la
matèria`; they are not custom concepts.

`need_confirmation` is reserved evaluation metadata and must always be the
final config column. `TRUE` means families must confirm receipt; `FALSE` means
confirmation is not required. Config sheets without this column are legacy
compatible and must be interpreted as `FALSE`. Consumers must exclude this
column when discovering custom evaluation concepts.

### Main Evaluation Sheet Layout

The main evaluation sheet is generated from `Grades` -> `subjects_cache`.
Rows where `subjects_cache.materia_clau = TRUE` are not written to the main
sheet. Those rows are written to the generated tutoria sheet instead.

For each `subjects_cache` row:

1. Skip the row if `subjects_cache.group` does not contain one of the selected group codes.
2. Read `subject_dinantia_group_av`.
3. Split it by comma.
4. Resolve each value against Dinantia groups by `id`, `name`, or `tag`.
5. Prefer storing and using resolved Dinantia group IDs.
6. Use an in-memory student index built from Dinantia accounts.
7. Match the resolved Dinantia group IDs against each student account's `groups.member` values.
8. Dedupe students per cache row by Dinantia account ID.
9. If `subjects_cache.materia_clau = TRUE`, create tutoria-sheet rows.
10. Otherwise, create one main-sheet row per matched student.
11. Copy `subjects_cache.order` into the generated hidden `subject_order`
    metadata column so the order is fixed for this evaluation.

Main sheet columns:

| Column | Header | Source / Behavior |
| --- | --- | --- |
| A | `group` | Exact `subjects_cache.group` value. This may be a comma-separated array such as `1F,2F`. |
| B | `group_name` | `subjects_cache.group_name`. |
| C | `teacher_full_name` | `subjects_cache.teacher_full_name`. |
| D | `teacher_email` | `subjects_cache.teacher_email`. |
| E | `subject_full_name` | `subjects_cache.subject_full_name`. |
| F | `student_full_name` | Full student name from Dinantia. |
| G | `grup_tutoria` | Tutorial group display value for the student. Derived after row generation. |
| H | `PI` | Boolean checkbox column. Always created. Default value `false`. |
| I | `Avaluació de la matèria` | User-editable dropdown using config column B values. Reduced labels are stored in config column C and colors in config column D. |
| J onward | Extra concept name | One column per extra concept from the config sheet. Dropdown validation when the concept has options; open text when it has none. |
| Hidden metadata column | `student_account_id` | Dinantia student account ID. Hidden from normal users and reserved for sync workflows. |
| Hidden metadata column | `subject_order` | Numeric order copied from `subjects_cache.order`. Used by teacher panels, session pages, PDF bulletins, and XLSX/CSV acta exports. |

Teacher-facing UIs may use config column D colors to color the generated sheet
row according to the selected `Avaluació de la matèria` value. They may use
config column C reduced labels where a compact display is needed. Missing or
invalid colors fall back to `#FFFFFF`.

`grup_tutoria` is filled after tutoria rows exist. For each student, generation
uses the row in `{sheet_name}_tutoria`, reads that row's `group_name` value from
column B, and writes that value to `grup_tutoria` on every generated row for the
same `student_account_id` in both generated sheets. If no tutoria row exists for
the student, `grup_tutoria` remains blank.

`group` is the canonical local group-code membership for the generated
evaluation row. When a source cache row belongs to multiple local groups, write
the full comma-separated array to the evaluation sheet. Consumers that need
local group codes must split this column by comma.

`group_name` is the corresponding display membership. When `group` contains
multiple local group codes, `group_name` should contain the matching display
group names joined with comma-space. Teacher-facing readers use `group_name`,
not `group`, to build visible group selectors; they split `group_name` by comma
so one generated grade can be reached from any included display group.

The main sheet must be written in bulk, not row by row.

The main evaluation sheet must be formatted after writing:

1. Freeze the header row.
2. Bold the header row.
3. Apply a light header background.
4. Wrap cell text.
5. Auto-resize columns.
6. Apply checkbox validation to `PI`.
7. Hide `student_account_id` and `subject_order`.

Teacher-facing UIs should render `PI` as a fixed narrow checkbox column rather
than an adaptive text column.

The config sheet must also freeze and format its header row.

### Tutoria Evaluation Sheet Layout

For every evaluation sheet `{sheet_name}`, the configuration endpoint also
creates `{sheet_name}_tutoria`.

This sheet contains generated rows from `subjects_cache` where
`materia_clau = TRUE`. These rows are excluded from the main evaluation sheet.

Tutoria sheet columns:

| Column | Header | Source / Behavior |
| --- | --- | --- |
| A | `group` | Exact `subjects_cache.group` value. This may be a comma-separated array such as `1F,2F`. |
| B | `group_name` | `subjects_cache.group_name`. |
| C | `teacher_full_name` | `subjects_cache.teacher_full_name`. |
| D | `teacher_email` | `subjects_cache.teacher_email`. |
| E | `subject_full_name` | `subjects_cache.subject_full_name`. |
| F | `student_full_name` | Full student name from Dinantia. |
| G | `grup_tutoria` | Tutorial group display value for the student, derived from this sheet's `group_name`. |
| H | `student_account_id` | Dinantia student account ID. |
| I | `subject_order` | Numeric order copied from `subjects_cache.order`. Hidden metadata. |
| J | `Comentari_tutor` | Blank at creation time. Reserved for tutor comments. |
| K | `Butlletí_url` | Blank at creation time. Reserved for bulletin/report URL. |

If `{sheet_name}_config.need_confirmation` is `TRUE`, the generated tutoria
sheet appends four optional receipt-confirmation fields:

| Column | Header | Values at creation |
| --- | --- | --- |
| L | `read1_email` | Blank. Reserved for the first confirming user's email. |
| M | `read1_datetime` | Blank. Reserved for the first confirmation datetime. |
| N | `read2_email` | Blank. Reserved for the second confirming user's email. |
| O | `read2_datetime` | Blank. Reserved for the second confirmation datetime. |

These columns are absent when `need_confirmation` is `FALSE` or missing. This
schema defines storage only; the confirmation workflow is implemented by a
separate application.

Columns A-K are the base schema created by `configuration`. The evaluation
session may append these operational email columns on first write when they are
missing:

| Appended header | Meaning |
| --- | --- |
| `email_1` | First intended contact email. |
| `enviat_email_1` | Timestamp/address marker for the first successful production delivery. |
| `email_2` | Second intended contact email. |
| `enviat_email_2` | Timestamp/address marker for the second successful production delivery. |

Readers must resolve these fields by header, not fixed letters. Test deliveries
must not populate the production email or send-marker columns.

The tutoria sheet must be written in bulk and formatted after writing:

1. Freeze the header row.
2. Bold the header row.
3. Apply a light header background.
4. Wrap cell text.
5. Auto-resize columns.
6. Hide `subject_order`.

Dinantia students must be indexed by group ID in memory while creating the sheet so the same group is not fetched repeatedly.

Student index flow:

1. Read all Dinantia accounts from `GET /v1/accounts/index` using pagination.
2. Keep only accounts whose `roles` contain `Student`.
3. For each student, recurse through `account.groups`.
4. Collect string values, especially values in `account.groups.member`.
5. Add the student to every collected group ID.
6. Sort students alphabetically by full name inside each group.

### Tutorial-Group Comment Sheet Layout

For every newly created evaluation, the configuration endpoint also creates:

```text
{sheet_name}_tutoria_grups
```

This sheet stores one shared comment per tutorial group. It is separate from
the per-student `{sheet_name}_tutoria.Comentari_tutor` field. Group comments
must not be copied into every student row.

Exact columns:

| Column | Header | Source / Behavior |
| --- | --- | --- |
| A | `grup_tutoria` | Final tutorial group identifier/display value used by the generated evaluation sheets. |
| B | `Comentari_grup` | One shared comment for the whole tutorial group. Blank at creation time. |
| C | `updated_at` | Last modification datetime. Blank at creation time. |
| D | `updated_by` | Email of the user who last modified the group comment. Blank at creation time. |

Generation rules:

1. Finish generating `{sheet_name}_tutoria` rows.
2. Run the existing `grup_tutoria` assignment for those rows.
3. Find `grup_tutoria` by header name; do not assume a fixed column position.
4. Read the final in-memory `grup_tutoria` values from the generated tutoria rows.
5. Trim whitespace and ignore blank values.
6. Remove duplicates while preserving first-seen order.
7. Write exactly one row per remaining tutorial group.
8. Initialize `Comentari_grup`, `updated_at`, and `updated_by` as blank strings.

`selectedGroups` is not a valid source for this sheet. It contains local
configuration group codes, while `grup_tutoria` contains the final value used
by downstream evaluation pages and selectors.

The sheet must be written in bulk and formatted after writing:

1. Freeze row 1.
2. Bold the header and use the same header colors as the other generated sheets.
3. Vertically align cells to the middle and wrap text.
4. Give `Comentari_grup` a wide column suitable for long text.
5. Use sensible widths for `grup_tutoria`, `updated_at`, and `updated_by`.
6. Do not add formulas or student-level duplicate rows.

Do not call Dinantia once per `subjects_cache` row. Do not depend on `groups/view/:id` containing member lists.

### Global Evaluation-Session Job Sheets

The evaluation-session batch worker owns three global sheets in `Grades`. They
are not tied to one `{sheet_name}` and are not created by evaluation creation.
`av_session` creates or repairs them when batch infrastructure is initialized;
repair appends missing headers without deleting existing data.

`av_session_jobs` headers:

```text
job_id, job_type, status, evaluation_sheet, evaluation_name, scope,
requested_group, requested_by, created_at, started_at, finished_at,
heartbeat_at, total_items, pending_items, processed_items, success_items,
skipped_items, failed_items, needs_review_items, current_group,
current_student, remaining_quota, test_email, last_error, updated_at
```

`av_session_job_items` headers:

```text
item_id, job_id, sequence, status, evaluation_sheet, evaluation_name,
group_name, tutoria_row, student_account_id, student_full_name,
contact_position, contact_id, contact_name, intended_email, delivery_email,
bulletin_url, draft_id, message_id, dispatch_token, attempt_count, last_error,
next_attempt_at, created_at, started_at, finished_at, updated_at
```

`av_session_job_events` headers:

```text
timestamp, job_id, item_id, event_type, status, actor, message, details_json
```

These sheets contain operational and personal delivery data. Access to the
`Grades` spreadsheet and exported audits must remain restricted to authorized
staff.

## Implementation Requirements

Detailed configuration endpoint behavior is specified in
[Configuration Endpoint Specification](configuration-endpoint-spec.md).

### Header Handling

Read sheets by header names when possible.

The exception is `Horaris` -> `GPU001`, which has no headers and must be read by fixed column position.

Header matching should be robust to surrounding spaces and accents when needed.

### Code Normalization

Teacher-code and group-code joins must normalize codes before comparison:

```js
function normalizeCode(value) {
  return String(value || '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
}
```

Use `normalizeCode` for joins involving:

| Field |
| --- |
| `Llista.REDUIT` / `Llista.REDUÏT` |
| `leave_absence.teacher_code` |
| `leave_absence.substitute_code` |
| `GPU001.class_code` |
| `GPU001.teacher_code` |
| `GPU001.subject_code` |
| `dinantia_2_dades_alumnes.untis_group_name` |
| `assignatures.short_name` |

### Boolean Parsing

Boolean readers must accept both real booleans and string `"TRUE"`:

```js
function parseBoolean(value) {
  return value === true || String(value).trim().toUpperCase() === 'TRUE';
}
```

### Date Handling

For leave calculations:

1. Compare dates by calendar day.
2. Use timezone `Europe/Madrid`.
3. Treat blank `end_date` as an open-ended active leave.

## Practical Defaults

| Use case | Field |
| --- | --- |
| Normal teacher operations | `Llista.REDUIT` / `Llista.REDUÏT` |
| Matching main teachers in leave records | `leave_absence.teacher_code` as `REDUIT` / `REDUÏT` |
| Matching substitute teachers in leave records | `leave_absence.substitute_code` as `REDUIT` / `REDUÏT` |
| Stable subject code | `assignatures.short_name` |
| Display subject name | `assignatures.full_name` |
| Timetable source group | `GPU001` column B |
| Timetable source teacher | `GPU001` column C |
| Timetable source subject | `GPU001` column D |
| Dinantia display group | `dinantia_2_dades_alumnes.dinantia_group_name` |
| Endpoint/cache group-subject-teacher source | `Grades` -> `subjects_cache` |


### Sheet: pendents_import_aliases

Located in `Grades`. Created automatically when Alumnes loads, when an import is
previewed, or by `grantPermissionsManually`. This stores confirmed manual XLSX
import choices shared by school-domain administrators listed in this app’s
`admin_privileges` Script Property.

| Column | Header | Meaning |
| --- | --- | --- |
| A | `kind` | `subject` or `student`. |
| B | `source_key` | Server-generated normalized grouping key. Unique together with `kind`. |
| C | `source_name` | Original XLSX student name for a student mapping; otherwise blank. |
| D | `source_group` | Original student class label, or subject level/cohort context. |
| E | `source_subject` | Original XLSX subject label for a subject mapping; otherwise blank. |
| F | `target_id` | Canonical student ID or `pendents_config.id`. |
| G | `target_key` | Student choice key, or subject identity fingerprint including ID, name and level. |
| H | `updated_by` | Authenticated account that confirmed the correction. |
| I | `updated_at` | Last confirmation datetime, stored as a Date. |

Subject keys preserve the pending level; missing-level keys preserve the source
cohort. Student keys preserve normalized full name and class group. Only manual
choices belonging to non-omitted imported rows are saved, once per group.
Canonical matches take precedence. Missing/changed targets or duplicate mapping
rows return to review. A fresh correction replaces the prior mapping for that
source key. To forget a mapping, delete its row in this sheet; do not edit the
opaque key fields. Mapping changes during review reject the stale import.

### Sheet: pendents_email_deliveries

Owned by `pendents_config`, located in `Grades`, and created under the script
lock on the first administrator email preview. One row represents one student
within one explicitly confirmed email campaign.

| Header | Meaning |
| --- | --- |
| `batch_id` | Server-generated UUID of the confirmed campaign. |
| `student_id` | Stable canonical student account ID. Unique within a campaign. |
| `student_name` | Student display name at confirmation. |
| `status` | `PENDING`, `SENDING`, `SENT`, or `UNCERTAIN`. |
| `recipients_count` | Number of distinct recipient addresses for this student. |
| `plan_file_id` | Private Drive JSON file holding the frozen message/recipient snapshot. |
| `created_by` | Authenticated administrator who confirmed the campaign. |
| `created_at` | Server campaign creation datetime. |
| `sent_at` | Server datetime when MailApp accepted the message; otherwise blank. |
| `last_error` | Failure/uncertainty details for administrator review. |

Identity fields are written as plain text. Legacy safe-integer student IDs read
from Sheets are converted to strings before comparison with the frozen plan;
unsafe numeric values are rejected rather than guessed. Counts remain numeric
and datetimes retain date values.

`SENDING` is persisted before mail submission. Interrupted or failed submissions
are treated as `UNCERTAIN` and never retried automatically. Do not edit delivery
statuses or plan files to force retries. An active campaign is resumed from its
frozen plan after a new UI confirmation. Plans and delivery rows are retained as
an audit trail. The application installs no background send trigger.

For this app, `Dinantia.contacts_cache` contributes ALL valid contact email rows
for each exact `student_id`, rather than the bulletin-specific first-two rule.
