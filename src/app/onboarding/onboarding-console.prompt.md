1.) "use client" component `OnboardingConsole` with two tabs, "Create / update" and "Find". All backend calls use `fetch("/api/proxy/<path>")` (pp-sketch, JSON). Tailwind, zinc/emerald palette matching dashboard/page.tsx and editable-name.tsx.
2.) Exports: `DEFAULT_ROLE_TITLE = { school: "Teacher", block: "BEO", district: "BSA", state: "DGSE", country: "Minister" }`, `normalisePhone(raw)` (strip non-digits; if exactly 10 digits prefix "91"; display-only — the server validates), types `GeoSelection` and `StaffUser`.
3.) Server errors: parse Nest's `{ statusCode, message, error }`; `message` may be a string or string[] — join arrays with "; "; fall back to `HTTP <status>` when the body isn't JSON.
4.) Shared `StaffForm` (used by Create and Edit):
  a.) Full name (required in create mode), WhatsApp number (always required; after the first blur show "Will be saved as <normalised>" under the input, updating live, or "WhatsApp number required" in red when it normalises to empty). Optional `phoneNote` prop renders under the number.
  b.) Geo entity picker: `<select>` of type school|block|district|state|country (default school, no cluster) + search input; debounced 300 ms; once the trimmed query has >= 2 chars call GET geo-entities/search?q=&type=. Rows render `name · type · code · parent_name` (parent_name null → "—") and are clickable. A selection replaces the picker with an emerald chip `name · type · code[ · parent_name]` and a "Clear" button. Results are keyed by `type:query` so stale/other-type results never show; "No matches" only after a fetch for the current key returned empty.
  b2.) Hint text under the "Geo entity" label: an example school in Lucknow, Uttar Pradesh with its nested codes (school 09270904601 · block 092712 · district 0927 · state 09). Hint under "Role": lists DEFAULT_ROLE_TITLE per type and says the title can be overtyped.
  c.) Role input: when a geo entity is selected and the operator has not typed a role by hand (`roleTouched` false), prefill from DEFAULT_ROLE_TITLE[geo.type]. Typing sets roleTouched = true. Edit mode starts with roleTouched = true when the record already has a role_title.
  d.) Notes textarea.
  e.) Submit button disabled until normalised phone is present plus whatever `required: { name, geo }` demands (default both — name trimmed, geo selected); also while busy; Edit additionally disables it when nothing changed.
5.) Create / update tab. Mode is derived from the WhatsApp number: once the normalised number has >= 10 digits, debounced 300 ms, GET users/lookup?q=<number>&any_role=1 and take the row whose external_id equals the number exactly (any role). The lookup is keyed by number so a stale response never applies. Lookup failure renders "Could not check for an existing user — {message}" under the number. Modes: no row → create; role education_official/staff → update; role student (or null — pre-default learner) → promote; role dev/admin or deleted_at non-null → blocked. Submit always re-runs the exact lookup first and decides from that result (the debounced one only drives the UI), so a number typed before hydration or pasted-and-submitted still takes the right branch.
  a.) Update: notice "Existing user: {name} · {role_title} · {geo_entity_name}. Submitting updates this user; blank fields keep their current values." (no prefill), button "Update user", only the phone is required. PATCH users/:id with only the non-blank fields (`name`, `new_geo_entity_id`, `new_role_title`, `new_staff_notes`); all blank → "Not updated — fill in at least one field to change" without a request. Success: reset the form and render "Updated. Send this link to {name}:" (name = submitted name, else stored name, else number) with the lookup row's `link` and Copy button. Failure: "Not updated — {server message}".
  b.) Promote: notice "Existing learner: {name} (student). Submitting promotes this account to staff; pick a geo entity[ and enter a name]. Blank fields keep their current values.", button "Promote to staff". Required: phone + geo entity, plus name when the learner has none. PATCH users/:id with `role: "education_official"` plus the same non-blank fields as update (role_title arrives prefilled from the geo type). Success text "Promoted. Send this link to {name}:"; failure "Not promoted — …".
  c.) Blocked: red notice — dev/admin: "This number belongs to a {role} account ({name}) and cannot be managed here."; deactivated (any role): "This number belongs to a deactivated account ({name}) and cannot be updated here. Please contact the next level up the LIFTeracy hierarchy about reactivating it." Submit disabled; if the submit-time re-check lands here anyway, render the same text as "Not updated — …".
  d.) Create: POST users/staff-create with `{ name, external_id: normalisePhone(phone), geo_entity_id, role_title?, staff_notes? }` (optional keys only when non-empty after trim). On res.ok read `{ user, link }`, reset the form to empty, and render exactly "Created. Send this link to {name}:" (name = submitted trimmed name) followed by a readonly input holding the link plus a "Copy" button (navigator.clipboard.writeText; label flips to "Copied" for 1.5 s). On failure render exactly "Not created — {server message}". The success panel stays visible after the reset until the next submit.
6.) Find tab (2026-10): a full-width TABLE of every staff account from GET users/staff?q=&offset=&limit=100 (pp-sketch; an empty search lists everyone; the search, debounced 300 ms, covers name, phone digits, role title, school / block / district name and UDISE code prefix and resets to the first page). Columns include Type (the geo entity type: school / block / district / state / country, `staff-type`). Rows (`staff-row`, dev/admin dropped defensively, deactivated greyed with a badge): Name (button → EditPanel; role title · geo name under it), Students (a teacher's referred students; an official's area's students at the last nightly run), Mobile, UDISE code, Dashboard link (Open + Copy), Teacher share link (teachers only, else "—"), Notes (a textarea saved on blur when changed: PATCH users/:id { new_staff_notes }, "Saving…" / "Saved" / "Not saved — …"). Footer: "{from}–{to} of {total}" (`staff-range`) with ← Previous / Next → (100 a page).
7.) EditPanel: GET users/:id → `StaffUser & { geo_entity, ancestors }`; prefill the form (geo selection from geo_entity; parent_name = `ancestors[ancestors.length - 1]?.name ?? null` since ancestors are root-first). Roles dev/admin render "Not a staff user." Save PATCHes users/:id with only changed fields: name → `name`, phone → `phone` (normalised), geo → `new_geo_entity_id`, role → `new_role_title`, notes → `new_staff_notes`. Below the form: the link with Copy, then a "Deactivate" button (PATCH { deactivate: true }) when deleted_at is null, else "Reactivate" (PATCH { reactivate: true }). After any successful PATCH show "Saved", refetch the record and bump the Find list so its badge refreshes. Failures render "Not saved — {server message}". "← Back to results" returns to the list.
8.) Lint constraint: never call setState synchronously inside a useEffect body (react-hooks/set-state-in-effect); all state updates happen in timers, promise callbacks or event handlers.

## 2026-10: Find tab — "WhatsApp message" column

Per row, `MessageCell`: Generate → `GET geo-entities/:unit/share-message`
(pp-sketch share-message.service.ts; the staff session reaches it as
STAFF, so any unit is allowed) where `shareMessageUnit(row)` = the
teacher's user id (their class → a message for the parents) or the
official's `geo_entity_id` (their teachers); null (deactivated, no geo
entity) → "—". The answer shows as a one-line preview (full text in the
hover title) with Copy (whole text to the clipboard) and Again — one row
high in every state. Rows are independent: click as many Generates as you
like; a stale answer never overwrites a newer request (`requestSeq`).
"Generate WhatsApp messages for everyone on this page" runs every eligible
row, `GENERATE_ALL_CONCURRENCY` (3) at a time. Nothing is saved.

## 2026-12: field devices

A field device is a shared phone a field worker rotates among children
(pp-sketch role `field_device`, pp-sketch `src/docs/field-devices.md`).

- Create tab: an "Account type" selector, Staff (default) | Field device.
  Field device hides Full name, Geo entity and Role; only the WhatsApp number
  is required, Notes optional. Submit POSTs `users/staff-create` with
  `{ role: "field_device", external_id, staff_notes? }` (pp-sketch names it
  "Field device <last 4 digits>"). Success shows no link.
- Existing number, Field device type: a field device → update (notes only);
  any other non-dev/admin account → "Convert to field device", PATCH
  `{ role: "field_device" }`, with a warning that the first `levelN` text
  deletes everything that number has sent the bot. Fields hidden by the type
  are never sent.
- Existing field device, Staff type: "Promote to staff" (PATCH
  `role: "education_official"`, geo entity required).
- Find tab: field devices are in the `users/staff` list; type column "field
  device", no dashboard / share link / WhatsApp message. The edit panel shows
  number and notes only, no link.

## Children on this phone (2026-12)

The edit panel of an active field device or teacher account shows `DeviceChildren` (device-children.tsx): the children behind the WhatsApp `Swap` command, their home numbers, and an Excel upload (`children-sheet.ts` finds the columns; pp-sketch judges the rows). Joining a school record to a home account cannot be undone, so it takes a second click naming both. Template: `public/children-on-phone-template.xlsx`. Backend rules: pp-sketch `src/docs/field-devices.md`.
