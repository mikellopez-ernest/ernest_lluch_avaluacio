# pendents_config

Google Apps Script web app with Assignatures and Alumnes tabs for configuring
pending subjects and matching student assignments.

Canonical behavior: [`docs/pendents-config-spec.md`](../../docs/pendents-config-spec.md).
Shared schema: [`docs/database-spec.md`](../../docs/database-spec.md).

## Data and behavior

- Reads and saves `Grades` -> `pendents_config` with exact headers
  `id`, `nivell`, `assignatura`, `departament`, `criteris_recuperacio`, `updated_by`, `updated_at`.
- Imports unique level/subject pairs from `Grades` -> `subjects_cache` without
  rebuilding it. Import merges in the browser; press `Desar` to persist.
- Supports manual row creation and an X deletion button on row hover/focus.
  Additions and deletions persist only when saved.
- Supports four ESO levels and two BAT levels, editable department selections, and
  combined level/department filters. Row editors and server validation share the
  default departments plus saved column D values. Department filter choices come from distinct
  nonblank column D values. Saves retain rows hidden by either filter.
- The leftmost notebook button opens the multiline criteria editor. Existing-row
  popup saves update criteria and audit columns E:G; new-row criteria are applied locally until
  the main `Desar`. Cancel discards popup edits.
- The rightmost check shows the last editor and datetime. The app appends audit
  headers to old five-column sheets on opening. Blank audit fields are filled only
  by `Desar criteris` on a saved row, including unchanged criteria text. After that,
  actual edits update them.
  Editor names resolve from `Dades de professors` -> `Llista`; unmatched accounts
  display their email.
- Protects concurrent saves with a lock and revision check.

## Student XLSX import

The Alumnes tab reads `Grades` -> `pendents_students_cache`, creating it with the
seven documented headers if absent. The table hides the cache row ID and subject ID and shows
`Curs` immediately after `Assignatura`, using the subject’s configured level.
Name, group, and subject filters combine.
The `Actualitzar` and `Importar XLSX` buttons are hidden unless the signed-in
school account appears in the comma-separated `admin_privileges` Script Property.
Email matching ignores case and surrounding whitespace. An empty or missing
property grants no administrator access. Manual refresh and import endpoints
enforce the same permission; initial table viewing and filters remain available
to school accounts. `Importar XLSX` opens
the computer’s file selector. Users can select an Esfer@ XLSX with student name, class group,
and pending-subject columns. The app reads only the four identity columns of
`Dinantia` -> `students_cache` and joins subjects by `pendents_config.id`.

Rows missing any of the three required XLSX values are ignored and counted.
The review dialog first groups unknown/ambiguous subjects by pending level,
then groups unknown/ambiguous students by name and class. Choose one searchable
canonical option per group to resolve all its affected rows, or omit the group.
Confirmed manual choices are saved in `Grades` -> `pendents_import_aliases`
and reused on future imports. The app creates this sheet when Alumnes loads.
Relations retain source level/class context, canonical target identity, author,
and datetime. Cancelled or omitted rows are not remembered; invalidated targets
return to review. Delete a relation’s sheet row to forget it.
Matched records are never listed, and resolved groups disappear. Steps without
issues are skipped. If all complete rows match, import proceeds without a dialog. Repeated IDs
across groups are supported; conflicting source names/emails go to review with
distinct selectable entries. Confirming
updates existing student/subject pairs, adds new pairs, and retains unrelated
records. Duplicate pairs are consolidated. Save Assignatures drafts before
importing; new subject names must already exist there.

The XLSX reader is vendored in `src/XlsxLibrary.html`; licensing and integrity
information are in `THIRD_PARTY_NOTICES.md`. No remote script or Drive upload is
used. Local `.xlsx` workbooks are ignored by Git and excluded by clasp.

## Setup and deployment

The local ignored `.clasp.json` connects the project with source root `src`.
The existing `.claspignore` uploads only source and the manifest. Keep all real
project, deployment, and spreadsheet identifiers out of Git.

1. Configure the project-local `db` Script Property with the registry ID.
2. Ensure the owner has read access to the registry, `Grades` -> `subjects_cache`,
   plus write access to `Grades`, read access to `Dades de professors` -> `Llista`,
   and read access to `Dinantia` -> `students_cache`.
3. Push source and run `grantPermissionsManually` as the deployment owner.
4. Deploy with owner execution and domain-restricted access. All users in
   `iernestlluch.cat` can read and edit this configuration. List administrators’
   emails in the project-local `admin_privileges` Script Property to allow student
   refresh and XLSX import. Schedule-subject import in
   Assignatures remains restricted to `admindomini`, checked on the server.

The manifest uses V8, Europe/Madrid, spreadsheet read/write, user email, Drive,
and external requests for temporary-spreadsheet XLSX conversion. Before deploying
this export update, run `authorizePendentsXlsxExportServices` once as the owner
and approve the added Google permissions; the function verifies create/export/Trash.
`admin_privileges` controls the Alumnes refresh and XLSX import actions.
No Dinantia API credentials are needed.

From this folder:

```sh
clasp status
clasp push
clasp deployments
clasp deploy --deploymentId <existing-deployment-id> --description "pendents_config update"
```

The initial deployment already exists; update it to preserve its URL.
`clasp pull` replaces local source, so preserve local changes before pulling.

## Local verification

```sh
node --test scripts/pendents_config/tests/*.test.cjs
```

Run that command from the repository root. Tests cover import grouping, payload validation, access control, conflict rejection, and batch saves.


## Filtered XLSX downloads

The floating document button at the bottom right downloads the active tab’s
filtered rows, including those below the scroll area. All school-domain viewers
can export. Subjects include applied recovery criteria and displayed audit data;
students include their six visible fields and the configured subject level.
Draft subject edits are included. Hidden row/subject IDs are omitted. Each file
uses a fixed schema and includes blank columns. The server creates and formats a
temporary private spreadsheet, exports a real XLSX, and moves the temporary file
to Trash. The browser downloads the returned bytes without a public Drive link.

## Pending-subject notification emails

The Alumnes envelope button is restricted to `admin_privileges` users. It prepares
one email per student containing every pending subject, its level, and the saved
recovery criteria, using the approved post-holiday introduction and current
teacher contact wording. It includes the student and all valid contact addresses
from `Dinantia` -> `contacts_cache`, deduplicated per student. Table filters do
not limit this campaign. Phone-only emergency contacts do not generate missing
email warnings; genuine missing addresses identify the contact. The popup previews recipients, omissions, quota and a
sample message; nothing is sent before explicit confirmation.

Confirmed sends use a private Drive snapshot and `Grades` ->
`pendents_email_deliveries` for a persistent audit. The browser processes bounded
chunks while open. Reopen the envelope to confirm resumption after interruption
or quota exhaustion. Accepted messages are skipped; uncertain results are marked
for review and never automatically retried. No background trigger is installed.

Before deploying this update, run `authorizePendentsEmailServices` as
`admindomini@iernestlluch.cat` and approve the added `script.send_mail` permission.
The authorization probe checks quota and sends no email. Do not run real send
endpoints for deployment verification. Unit/UI tests mock all mail submissions.
