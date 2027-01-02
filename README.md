# Neighborhood Golf Carts — Shop Board

Shop floor / job board for **Neighborhood Golf Carts** in Covington, LA. Track carts as they move through the shop.

This is **not CartScope**. CartScope (`cart-scope.vercel.app`) is diagnostics. This app is a separate shop board on **https://ngc-shop-board.vercel.app**.

Merging to `main` updates that live URL. Do not attach this repo to the CartScope Vercel project.

## What it does

This is a **shop-floor spreadsheet**, not a kanban and not CartScope.

One dense table on one page. Rows are jobs. Columns are these fields, in this order. The sheet is sorted by how long the shop has had the cart, longest first (the **Days** column). An equal day count breaks by job number, lowest first.

1. **#** (sequential board row 1–n in that order)
2. **Days** (whole days since the Housecall Pro clock-in, `work_timestamps.started_at`. If that clock-in is missing, whole days since `schedule.scheduled_start`. Dash when neither is usable. This number is the sort key. The board’s `createdAt` is not used.)
3. **Customer name**
4. **Job number**
5. **Primary tech**
6. **Current Status** (Housecall Pro Jobs pipeline dropdown)
7. **Next step** (free text — the existing local `nextAction` field; empty is allowed)
8. **Timeframe** (calendar date picker — a real `YYYY-MM-DD` date, empty/clearable)

Every floor field edits **inline**. There is no fat top chrome (no Add cart button, toolbar, stats cards, search, or chip filters), no cart / bay / notes / phone columns, and no details drawer. The thin top bar has **Timeframe** (board-level date filter) and **Sync**. New carts normally arrive from Housecall Pro morning sync. Press `N` to add one locally — it asks for customer + job # first; the row appears on the sheet only after both are valid.

- **Parts board** at `/parts` — incoming parts and where they are going (separate shared store from jobs)
- **NGC Inventory** at `/stock` — the parts and shop supplies app
- **Tech app** at `/tech` — private phone app for techs. Phases 1 through 3. See `TECH_APP.md`.
- **Service manager** at `/manager` — mobile threads for the service manager to discuss open jobs and estimates with Front Desk. Office staff use `/office`. See below.
- **Wall display** at `/wall` for the shop TV (read-only grouping by stage — not an editing board)
- **Keyboard:** `N` add cart locally, `Esc` abandon a blank add
- **Timeframe filter** (calendar date picker in the thin top bar) shows only jobs whose **Date started** is that America/Chicago day. Jobs without a start date (`—`, Unscheduled, or missing `schedule.scheduled_start`) are hidden while the filter is on. Clear the date to see the full board again. The per-row **Timeframe** column is still a local promised date and does not filter the list.
- **Sync** (compact control at the top of the spreadsheet) pulls open Housecall Pro jobs now — same `/api/jobs/hcp` merge as morning sync, forced even after the 7am run. Status shows Syncing…, then job count / last sync time, or the API error. Phones can still pull down to sync.
- **Remove** a row with the trash control on the customer cell (confirm first). Board-only — the Housecall Pro job is not deleted.

Tablet and phone keep the same table (horizontal scroll if needed) so rows stay readable. Only the sequential row # column stays sticky on the left.

Customer name and job number are required. Empty or whitespace-only values show an inline error and are not saved. Job numbers must be digits or `17312-1` — not `000` or leading zeros. Duplicates are blocked. `N` opens a compact identity composer — not a board row. The cart only appears on the spreadsheet after both fields are valid. Tap away, Escape, or reload while it is still blank and it disappears. It is not stored. Status Other… cannot be an exact Housecall Pro pipeline name — pick that stage from the list.

Primary tech and Current Status are native `<select>` controls (OS picker on iOS/Android — they do not open the soft keyboard). Each list still ends with **Other…**, which is the only path that shows a text field. Status options are the full Housecall Pro pipeline; Primary tech is Field Techs + Unassigned.

Rows are **sorted by days the shop has had the cart**, longest first. That is the same whole-day count as the **Days** column: Housecall Pro clock-in (`work_timestamps.started_at` / `hcpWorkStartedAt`), or `schedule.scheduled_start` when the clock-in is missing. Carts with no usable date sort last. Equal counts break by job number, lowest first (numeric-aware: 1842 before 18510). There is no sort-by-customer / tech / status. The wall display uses the same order inside each stage.

## Customer names from Housecall Pro

`customerNameFromHcp` prefers `first_name` + `last_name` when either is present. It never uses the shop name **Neighborhood Golf Carts** (or close variants) as `customerName` — those values fall through to other person / display / company fields. Company is only used when there is no person name. It never invents a name.

Residential customers often have the shop filled as company, which previously made every row show **Neighborhood Golf Carts**. Morning sync overwrites the board customer name by job number when HCP sends a real name, and clears a leftover shop name even if HCP sends an empty one.

## Job numbers

The board job # is Housecall Pro’s **`invoice_number`** — the number HCP shows on the job/invoice in the shop. The public Jobs API has no separate customer-visible job number. `job_number` is only a fallback if a payload includes it. We do not use the HCP UUID `id`.

Live NGC invoices are currently **6-digit** (for example `173128`). The 4-digit examples on the local seed board (`1839`, `1842`) are demo data, not a different HCP field.

## Date started

**Date started** is Housecall Pro’s job **`schedule.scheduled_start`** (ISO 8601 date-time on the Jobs API). That is the appointment/schedule start on the official Job object — not `created_at`. Sync maps that field through `/api/jobs/hcp` and stores it as `hcpScheduledStartAt`. The board shows it as a shop-floor **date only** in **America/Chicago** (for example `Mar 18, 2026`).

If a job has no schedule start (or `schedule.scheduled_start` missing), the cell is **—**. **Unscheduled** (and HCP `needs scheduling`) always displays **—**, even if a leftover `scheduled_start` is still on the job. Sync time, board `createdAt`, HCP `created_at`, `updated_at`, and `work_timestamps.started_at` are never used as a stand-in. A later sync that **omits** the `schedule` object keeps a date that was already stored **only when the job is not Unscheduled**. Sync **clears** the stored start when the board pipeline or HCP work status is Unscheduled, or when `schedule` is present with an empty `scheduled_start`.

Live `GET /jobs?page=&page_size=` includes `schedule` on each Job — no `expand` is required. After the `hcpCreatedAt` → `hcpScheduledStartAt` rename, a hard refresh that does not Sync still has today’s `lastHcpSyncAt` and null starts. The next load one-shot re-pulls when any Housecall Pro **Scheduled** or **In Progress** row is missing a stored start (same one-shot pattern as leftover shop-as-customer names). **Sync** / pull-to-refresh rewrites Date started from `schedule.scheduled_start`, and clears it when the board or HCP says Unscheduled.

**Expected dash (local seeds, not HCP):** Mike Landry / `1842` / In Progress and The Landing HOA / `1839` are `seed-1842` / `seed-1839` in `lib/jobs.ts`. They are first-load demo rows (`hcpScheduledStartAt: null`). Live open HCP jobs do not include `1842` or `1839` (current NGC invoices are 6-digit, plus older real jobs like `645`). Sync keeps those local-only seeds and does **not** invent a Date started from `created_at`. `—` on those rows is correct.

## Main board list

The shop board at `/` shows only open jobs whose Housecall Pro clock-in, `work_timestamps.started_at`, is more than 7 days ago. Sync stores that instant as `hcpWorkStartedAt` and leaves it null when the field is missing. Schedule start, `created_at`, and the board’s `createdAt` are not used for this filter, so a job with no clock-in is hidden. Visible rows are ordered by that same clock-in (longest first), not by job number. `/parts`, `/wall`, and the board APIs still return the full list. The wall still shows every open stage, with the longest-held cart first inside each stage.

## Primary tech

Dropdown of NGC **Field Tech** names from live Housecall Pro (Settings → Team & Permissions). Office Staff and other roles are not included.

- Marlon Gray
- Hayden Silva

Unassigned is allowed.

**Ryan Gorgoglione** and **Thomas Wilson** are no longer choices. A job that already has `primaryTech` "Ryan Gorgoglione" or "Thomas Wilson" — from the shared board or from a Housecall Pro sync that still assigns that name — keeps that name on the row until someone reassigns it. Loading the board does not drop or error on that name. The primary-tech control shows the stored name on that row and does not offer it for other rows.

## Statuses (Housecall Pro jobs pipeline)

Status is a dropdown of the live NGC Housecall Pro **Jobs** pipeline stages (Pipeline → Jobs), left to right. Labels are exact — no invented names, no hidden/off stages.

1. New Job
2. Customer drop off
3. Pictures Needed
4. Deposit Needed
5. RYAN
6. Need to Order Materials
7. Waiting on Materials
8. Unscheduled
9. Scheduled
10. Return Call Needed
11. In Progress
12. Awaiting Queue
13. Shop Queue
14. JESSE- estimate ready to call
15. Awaiting Estimate
16. Awaiting Approval
17. Awaiting Deposit
18. Awaiting QC
19. Completed
20. Awaiting Payment
21. Awaiting Return Delivery
22. Customer pick up
23. Need to Invoice
24. Invoice Sent
25. On Hold
26. Invoice Paid

v2 used to store the working copy only in the browser (`localStorage` key `ngc-shop-board-v6`). The board now loads a **shared Vercel Blob store** first, then merges Housecall Pro on top. `localStorage` is a per-device cache so the sheet still paints if the network is slow. First load on a brand-new browser still seeds example carts so the board is not empty. Existing v5 boards migrate automatically. One shared shop link — no login.

## Housecall Pro morning sync (7:00 AM America/Chicago)

Vercel Cron hits `/api/cron/sync-jobs` at **12:00 UTC and 13:00 UTC**. The handler only runs the Housecall Pro pull when the clock is **7:00 AM in America/Chicago**, so daylight saving does not drift the shop’s 7am refresh.

Each shop tablet/TV then merges that job list into the **shared** board:

- On load, the client GETs `/api/board` (the shared store) and applies that snapshot. Morning HCP sync and **Sync** / pull-to-refresh then fetch `/api/jobs/hcp` and **merge by job number** on top of it.
- After 7:00 AM Chicago, the first time the board or `/wall` is open (or left open overnight), it fetches `/api/jobs/hcp` and **merges by job number**.
- Housecall Pro updates **job list, customer name, phone**, **Date started** from `schedule.scheduled_start` when the payload includes it, and **pipeline status when the API gives an exact Jobs pipeline name**. Missing schedule start is stored as empty (shown as —) and is never invented from `created_at` or sync time. Unscheduled / needs scheduling always stores and shows **—**, even if leftover `scheduled_start` is still present. **Next step and Timeframe are local/board-only** — HCP does not send or overwrite them.
- Existing wrong customer names (including “Neighborhood Golf Carts” on residential jobs) are overwritten when HCP sends a person name. Empty HCP names are not invented. A leftover shop-as-customer name is cleared instead of kept.
- If the board still has any customer name that is `Neighborhood Golf Carts` or a close variant (the old shop-as-company bug), **or** any Housecall Pro **Scheduled** / **In Progress** row with no stored Date started, the next load fetches `/api/jobs/hcp` and re-applies even when `lastHcpSyncAt` is already today. That one merge overwrites those localStorage rows. After it runs, leftover real company names or truly unscheduled rows do not refetch every minute.
- Jobs that came from Housecall Pro (or still show the shop as the customer) and are **not** in the open HCP pull drop off the board — finished / canceled / paid-complete work leaves with the sync. Next step and Timeframe are kept only on jobs that remain open. Local-only `N` adds that were never synced from HCP stay.
- **Sync** (or pull-to-refresh) on the spreadsheet forces the same `/api/jobs/hcp` merge even if the board already synced after 7:00 AM today. Morning sync still runs on its own schedule.

## Removing a job from the board

There is no Housecall Pro write from this app (the API key is treated as read-only). Delete is **board-only**:

1. Tap the trash icon on the customer cell (44px target). Confirm **Remove**.
2. The row leaves the shared store (and this device’s `localStorage` cache). Undo is offered on the toast.
3. That job number is remembered as dismissed on the shared store, so the next morning sync or pull-to-refresh will not put it back on any device.
4. Press `N` and add the same job # locally if you need the row again (that clears the dismissal).

Use this for stale seed rows, leftover local adds, and jobs that are done in HCP but still sitting on the tablet.

## Shared store (phone + computer)

The shop board is one shared sheet. Housecall Pro stays the source of truth for the job list, customer name, phone, pipeline status, Date started, and primary tech on new HCP rows. Board-only fields (next step, per-row Timeframe, notes, flags, remove-from-board / dismissed job numbers, and the remembered Timeframe filter) live in a single private Vercel Blob JSON file (`ngc-shop-board.json`) behind `GET`/`PUT /api/board`.

Load order:

1. Paint the per-device `localStorage` cache (`ngc-shop-board-v6`) so the sheet is not blank.
2. GET `/api/board`. If the store has a snapshot, replace jobs / prefs / dismissed with that copy. This device’s `lastHcpSyncAt` stays local so morning HCP sync still runs on each tablet.
3. If the store is empty and this browser already had a v6/v5 board, upload that snapshot **once** (`migrate: true`). The server ignores a second migrate so two devices cannot wipe each other. Do not open a brand-new browser first after deploy if a phone/computer already has the real board — the first existing device should load once to seed the store.
4. Morning HCP sync, **Sync**, and pull-to-refresh then merge `/api/jobs/hcp` on top. HCP does not overwrite next step / Timeframe / notes. Sync also re-GETs `/api/board` first so the other device’s board-only edits show up without a full reload.

Edits debounce ~350ms into `PUT /api/board` (last write wins). `localStorage` remains a cache, not the only persistence path.

### How to test

1. Add a Blob store (below) and deploy, or run `npm run dev` (uses `.data/ngc-shop-board.json` on this machine).
2. Open the board in browser profile A. Edit a **Next step**, a per-row **Timeframe**, or Remove a row.
3. Open the same URL in browser profile B (or another device). Refresh, or tap **Sync**.
4. Profile B should show the same board-only edit. Housecall Pro jobs/status/schedule still update from Sync as before.

The top of each sheet switches **Aging** (`/`) and **Parts** (`/parts`), and links to **NGC Inventory** (`/stock`). `/` is still the aging-carts spreadsheet.

## Parts board (`/parts`)

A shop-floor sheet for **incoming parts** — not mixed into the job columns. Ryan and Jesse open `/parts` on any phone or computer and see the same list: destination (Inventory, Customer, or Other), job # when known, part, vendor, status, carrier/tracking, expected date, and a short note.

Parts live in a **separate** shared Blob file (`ngc-parts-board.json`). Editing a part cannot change a job card. `localStorage` is not the source of truth for parts.

Statuses: **Requested**, **Pulled from stock - deduct**, **Ordered**, **Shipped**, **Out for delivery**, **Delivered**, **Received**, **Checked in**, **Problem**. Filter by status and search by destination or job #. Tracking numbers link to USPS, UPS, or FedEx when a number is present. **Delivered** means a carrier or vendor confirmed the package arrived. **Received** means someone at the shop confirmed the part is in hand. Automations may set Delivered; people set Received. Marking a line **Checked in** does not delete it — the Parts process removes that id on its next regular update.

**Destination** replaces the old Customer column. `destinationType` is `Inventory`, `Customer`, or `Other`. Customer and Other require `destinationName`. Inventory requires that name to be empty. A line still stores legacy `customerName` so an older Parts process keeps working. When a saved line has no destination fields, load maps `customerName`: exact `Inventory` becomes Inventory; `Shop cart` and `Shop display` become Other plus that name; a value starting with `TBD` becomes Other plus the original text; `Kane & Inventory` becomes Other plus the original text (one line — it is not split); anything else becomes Customer plus the name. POST and PUT still accept `customerName` alone and use that same map. An explicit `destinationType` is validated and is not rewritten from `customerName`.

The board starts empty (no invented customers or tracking numbers). Press `N` or **Add** to put a line on the shared sheet. The Parts process can also upsert by a stable `id`:

```bash
curl -X POST https://ngc-shop-board.vercel.app/api/parts \
  -H "Authorization: Bearer $PARTS_WRITE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "id": "po-1001-line-1",
    "customerName": "SAMPLE Customer",
    "jobNumber": "SAMPLE",
    "partDescription": "Example 48V charger — not a real order",
    "vendor": "Example Vendor",
    "status": "Shipped",
    "carrier": "UPS",
    "trackingNumber": "",
    "expectedDate": "2026-10-10",
    "note": "Fake sample row"
  }'
```

Expected dates are stored as `YYYY-MM-DD` and shown as that America/Chicago calendar day, including the year. The Parts process may also send `M/D/YYYY` or an ISO timestamp; those are normalized on write and on load. Shop-floor date edits save the day picked and can be cleared back to blank. Lines that are Delivered, Received, or Checked in are not marked overdue.

`GET /api/parts` is open, same as `GET /api/board`. An open `/parts` page refreshes and **only reads** — it does not write unless someone on the floor actually edits a line. `POST /api/parts` and `PATCH /api/parts` are token-gated (`PARTS_WRITE_TOKEN`). Re-POST or PATCH the same `id` to update that line (omitted fields stay). Shop-floor staff mark a line **Checked in** after it is received; the row stays on the shared sheet. The Parts process later takes it off the board with `DELETE /api/parts` (same key, that `id` — JSON body or `?id=`). An unauthenticated POST, PATCH, or DELETE is rejected. Set the token on the existing **ngc-shop-board** Vercel project (Production + Preview) — do not commit it.

### What a parts writer must send

Existing Parts bot and other NGC bots keep working with the current key. Send **one** of:

- `Authorization: Bearer $PARTS_WRITE_TOKEN` (current documented path)
- `Authorization: Token $PARTS_WRITE_TOKEN`
- `X-Parts-Write-Token: $PARTS_WRITE_TOKEN`
- `X-Api-Key: $PARTS_WRITE_TOKEN`

Plus `Content-Type: application/json` and a JSON body with a stable `id`.

Optional conflict check: `If-Match: <revision>` or the legacy `If-Match: <updatedAt>`. Omit `If-Match` and the write still succeeds, same as today. A stale `If-Match` returns **409** with the current `revision` and `updatedAt` and does not write. `GET /api/parts` returns both fields.

Tech-app stock pulls land as status **Pulled from stock - deduct**. Tech-app order asks land as status **Requested**. Neither status is a vendor order by itself. See `TECH_APP.md` for the Parts bot watch fields.

Shop-floor `PUT /api/parts` stays open, like the job board, so Ryan and Jesse can edit in a browser. The bot token is not put on the page (that would also unlock POST/PATCH/DELETE). A save **merges by line**: a tablet that loaded an older list cannot wipe a row the Parts bot (or another browser) added after that page loaded. The parts page now sends `If-Match` with the last `updatedAt` it loaded.

```bash
curl -X DELETE https://ngc-shop-board.vercel.app/api/parts \
  -H "Authorization: Bearer $PARTS_WRITE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"id":"po-1001-line-1"}'
```

Local `next dev` uses `.data/ngc-parts-board.json` (gitignored), next to the job-board file. Each save first copies the previous document to `.data/ngc-parts-board.prior.json` (Blob path `ngc-parts-board.prior.json`).

The document is version 2: `parts` plus `inventory`. A v1 file with only `parts` still loads. A parts PUT that omits `inventory` does not clear stock. Unknown keys on the document and on each line are kept.

### Inventory records (`/api/inventory`)

The old `/inventory` page is retired and redirects to `/stock`. The records and `/api/inventory` below are unchanged.

On-hand stock is an `inventory` array in the **same** `ngc-parts-board.json` file, so a destination change and its stock link are one write. `GET /api/inventory` is open. Shop-floor edits use `PUT /api/inventory` (open, same updatedAt merge as parts; send `If-Match` with the document `updatedAt` for a 409 when that revision is stale). `POST` and `DELETE /api/inventory` use `Authorization: Bearer $PARTS_WRITE_TOKEN`. DELETE sets `deletedAt`; it does not drop the row.

On any parts write, each line with `destinationType` Inventory that is not soft-deleted gets one inventory row keyed by `sourcePartLineId`. A new row copies the part description, vendor, and note (or the description when the note is empty), and leaves qty at 0 and part number, min qty, min order qty, and unit value blank. Later parts writes refresh the name, supplier, and description only. Qty, mins, unit value, and part number stay as inventory left them. Changing the line off Inventory, removing it, or soft-deleting it soft-deletes that link. One line maps to one item — mixed orders are not split here.

Do not seed inventory from this app. Adding the live Inventory lines is a data step after deploy.

### NGC Inventory (`/stock`)

Phone and computer parts list for the shop. This is separate from `/api/inventory` and `GET /api/parts`. It lives at `/stock` and uses the same invite login as `/tech`.

- Sign in at `/tech/login?next=/stock`. Local `next dev` can use the roster buttons.
- Links to it sit in the shop board navigation, on `/parts` (**Open NGC Inventory**), and on the `/tech` home.
- **Add to Home Screen** installs it as "NGC Inventory" with the NGC logo (`public/ngc-inventory.webmanifest`, icons in `public/brand/inventory-icon-*.png`). On iPhone the installed app keeps its own sign-in. Sessions last 7 days, so inside the installed app the sign-in screen takes a pasted invite link.
- Home has Scan, Receive, Use, Monthly count, and Low stock. Low stock lists parts first, then shop supplies.
- Parts and shop supplies are separate lists. Anyone signed in can receive, use, count, and scan.
- Costs show for admin, office, and service manager. Techs do not see costs.
- Monthly count walks shelf by shelf, hides the expected number by default, and writes a dated snapshot. The summary shows inventory value for parts, shop supplies, and their total. The app does not write to QuickBooks.
- Every item gets a permanent NGC number when it is created or imported: `NGC-P-00001` for parts and `NGC-S-00001` for shop supplies. The counters live in the catalog document, so the compare-and-set write keeps them unique. Numbers are never changed or reused.
- An item can carry any number of vendor part numbers. Anyone signed in can add, edit, or remove them, and each change is logged in history. Search and scan match the NGC number and every vendor number. Import reads the Part Number column as a vendor number and can match on an optional NGC Number column.
- Adding an item by hand takes an optional starting count, saved as its own history entry, and an optional reorder point.
- Each vendor line has its own on-hand quantity, and the item's on-hand is their total. Items with no vendor number get one "No vendor listed" line. Receive, Use, Count, and the monthly count work per line. Low stock compares the total with the reorder point.
- Receive and Count offer "+ New vendor" at the end of the vendor list. Done adds the line and records the quantity in one write (`newVendor: { vendor, partNumber, note }` on the receive and count routes). The same vendor and part number selects the existing line. The new line starts empty, so stock already on "No vendor listed" stays there.
- Parts and shop supplies each have their own category list, managed at `/stock/categories` and stored in the catalog document. Categories already on items are always included. An empty parts list starts with ten suggestions. Renaming or removing a category updates every item in it, and each change is logged in history.
- Suggested orders come from use over the last 90 days (`lib/stock/ordering.ts`). The target is the item's Order up to, or else the larger of Reorder at and daily use × (lead time + days of cover). Lead time (7) and cover (14) defaults are at `/stock/settings`. Items with under 30 days of history or no use fall back to ordering back up to Reorder at. The suggested reorder point is use during the lead time plus half again, and applies only when someone taps Apply.
- During a monthly count, Change on the confirmation line reopens the entry just saved, and the Counted list below reopens any earlier one. Each change is logged in history.
- **Switching back to one combined count:** an admin unticks "Count each vendor separately everywhere" on the Monthly count screen, or sends `PATCH /api/stock/settings` with `{"perVendorCounts": false}`. Screens then show and change one total per item. Line quantities stay in the data: additions go to the first line and removals come off the lines in order. Ticking it again brings the lines back. A monthly count keeps the mode it started in.
- Admin import is preview, edit, then import. Every preview row can be edited, skipped, or removed. `lib/stock/import-draft.ts` holds the checks that the browser and `POST /api/stock/import/commit` (`{ confirm: true, rows }`) share. Blank cells on a matched item keep what is on file, and the server refuses the import if a matched item changed after the preview. Unfinished edits stay in the browser's local storage. Tab-separated text copied from a spreadsheet works too. The older `{ csv, kind, confirm: true }` body still works. Use SAMPLE CSV on preview. Do not import the live year-end sheet until Ryan says to.

Storage is a **separate** Blob object from the parts board:

- Production: `ngc-stock-catalog.json`
- Preview: `ngc-stock-catalog.preview.json` in the separate preview store, or read-only sample data
- Local / tests: `.data/` or `STOCK_DATA_DIR`

Never write stock test data to `ngc-parts-board.json`. Schema changes use forward and rollback migrations in `lib/stock/migrations.ts`. Costs are stored as integer cents and always shown in dollars. `lib/copy-plain.test.ts` keeps developer wording out of the screens. Times display in America/Chicago.

Local run: `npm install`, `npm run dev`, open [http://localhost:3000/stock](http://localhost:3000/stock). Tests: `npm test`.

House style tokens live in `styles/ngc-theme.css` and the fonts in `styles/ngc-fonts.ts`. `/stock`, `/tech/login`, and `/tech/invite` use them so far. Another tool adopts them by adding the `ngc-theme` class and `ngcFontVariables` to its root element. `lib/stock/screens.test.ts` compares rendered markup with `lib/stock/snapshots/`. After an intended change, run `UPDATE_SNAPSHOTS=1 npm test`.

### Polling and storage limits

Every repeating check in the browser goes through `lib/poller.ts`. It never runs faster than every 30 seconds, stops while the tab is hidden or offline, and doubles the wait after each error up to 15 minutes.

| Check | Interval |
| --- | --- |
| Stock screens (one shared request per tab, `/api/stock?poll=1`) | 60 seconds |
| Stock waiting-save retries | 30 seconds, and once on reconnect |
| No signal page (`/ping.txt`, a static file) | 30 seconds, and once on reconnect |
| Manager and office thread view | 30 seconds |
| Parts board | 90 seconds |
| Housecall Pro morning sync check | 60 seconds |

Stock reads reuse a per-instance copy for 60 seconds, and chat polls for 30 seconds. After that the copy is refreshed through the Blob CDN cache, so a change from another device can take a couple of minutes to appear. Writes always read the latest copy, and the browser that saved sees its own change right away. The old `/api/stock?revisionOnly=1` poll is answered without touching storage.

### Preview storage

`lib/storage-mode.ts` lets only `VERCEL_ENV=production` use the live Blob store. Any other Vercel environment uses a separate store named by `PREVIEW_BLOB_READ_WRITE_TOKEN` (or `PREVIEW_BLOB_STORE_ID`). A setting that points at the live store is refused. Without a separate store, previews are read-only: stock and threads show sample data, the boards keep their local copy, and saves return 403.

### Required Vercel environment variables

Set these on the **ngc-shop-board** project (Production). See `.env.example`.

| Variable | Required | Purpose |
| --- | --- | --- |
| `HOUSECALL_PRO_API_KEY` | Yes, for live sync | Housecall Pro API key (Admin → My Apps → API Key Management). Prefer **read-only**. `HCP_API_KEY` is accepted as an alias. |
| `BLOB_READ_WRITE_TOKEN` | Yes, for shared storage on Blob. See [Supabase storage](#supabase-storage) for the alternative | Injected when you create a **Vercel Blob** store and connect it to this project. Without it, Production cannot persist board-only fields across devices (`localStorage` still works per browser). |
| `PREVIEW_BLOB_READ_WRITE_TOKEN` | No | Token for a separate Blob store used by previews. Connect that store to Preview only with the prefix `PREVIEW_BLOB`. Without it, previews are read-only. |
| `CRON_SECRET` | Recommended | Vercel sends `Authorization: Bearer $CRON_SECRET` to the cron route. Without it, only Vercel’s cron user-agent (or local `next dev`) can call the stub. |
| `PARTS_WRITE_TOKEN` | Yes, for the Parts process write API | Long random secret. `POST` and `PATCH /api/parts` upsert one part line by a stable `id`. `DELETE /api/parts` removes one line by that same `id`. The same token gates `POST` and `DELETE /api/inventory`. Callers send `Authorization: Bearer $PARTS_WRITE_TOKEN` (also accepted: `Token`, `X-Parts-Write-Token`, `X-Api-Key`). Optional `If-Match` is the document `revision` or legacy `updatedAt`. Never commit this value. `GET /api/parts` and `GET /api/inventory` stay open like the job board. Shop-floor edits use `PUT /api/parts` and `PUT /api/inventory` (open, same as jobs — not this token) and write one Blob file (`ngc-parts-board.json`). A stale PUT merges by line instead of replacing the whole list. |

Create the Blob store: Vercel project **ngc-shop-board** → Storage → Create Database → Blob → connect to this project (Production only). Redeploy after the token appears.

Optional: `HOUSECALL_PRO_AUTH_SCHEME=bearer` if the key is a Bearer token instead of `Token <key>`; `HOUSECALL_PRO_COMPANY_ID` for multi-location; `HOUSECALL_PRO_API_URL` (defaults to `https://api.housecallpro.com`).

Without `HOUSECALL_PRO_API_KEY`, job-number sort still ships, and the 7am cron/route still runs as a stub that reports the missing token. Live HCP job refresh is blocked until the key is set.

Generate the key in Housecall Pro (MAX plan, Admin user): **My Apps → API Key Management → Generate API Key**.

## Supabase storage

`STORAGE_BACKEND=supabase` moves every shared document and photo from Vercel Blob to Supabase. With the variable unset or set to `blob`, the app keeps using Blob. API routes, response shapes, status codes, ETags, `PARTS_WRITE_TOKEN`, `If-Match` checks, and the polling and caching rules above stay the same.

- `lib/blob-store.ts` is still the only way in. It calls Supabase over HTTPS from the server.
- Each former Blob file is one row in `ngc_documents`, under the same name (`ngc-parts-board.json`, `ngc-shop-board.json`, and so on).
- `ngc_write_document` is the only write path. It saves only if the stored revision still matches the one that was read, and records the change in `ngc_document_history` in the same transaction. When two servers save at once, the loser reloads and applies its change again. A stale `If-Match` gets the usual 409.
- Deleting a document sets `deleted_at`. History replaces the `.prior.json` copies.
- Photos go to the private Storage bucket `ngc-photos`. `ngc_photos` lists them with SHA-256 checksums.
- Row level security is on for every table and there are no policies. Only the server's secret key can reach the data.
- The retired `/api/items` inventory app is not part of this move.

Everything fits the Supabase free plan: plain Postgres with no extensions, two projects, and one private bucket. Each document keeps its newest 200 versions, up to about 16 MB of JSON and never fewer than 5. Supabase pauses a free project after about a week without activity, so the test project may need **Restore project** in the dashboard before use.

### Setup

1. Create two Supabase projects, one live and one test. Keep the Data API enabled. The project ref is the first part of `https://<ref>.supabase.co`.
2. Apply the migrations in `supabase/migrations/` to each project. Either paste each file, in name order, into the dashboard SQL editor, or use the Supabase CLI (v3):

   ```bash
   npx supabase login
   npx supabase db push --remote=<ref> --dry-run
   npx supabase db push --remote=<ref>
   ```

3. Mark each project. Run this in its SQL editor, with `'live'` or `'test'`. The first write does the same thing, but marking up front is safer.

   ```sql
   insert into public.ngc_environment (environment) values ('live');
   ```

4. Create a secret key for each project (Project Settings → API Keys). A legacy `service_role` key also works.
5. Import the data (below) **before** switching Production over. If Production goes live empty, the first browser to open the board uploads its own local copy.

### Environment variables

Set these separately for each Vercel environment, then redeploy. All are server-side only.

| Variable | Production | Preview |
| --- | --- | --- |
| `STORAGE_BACKEND` | `supabase` | `supabase` |
| `SUPABASE_URL` | `https://<live-ref>.supabase.co` | `https://<test-ref>.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | live project's secret key | test project's secret key |
| `SUPABASE_PROJECT_REF_LIVE` | `<live-ref>` (recommended) | `<live-ref>` (required) |

Keep `PARTS_WRITE_TOKEN`, `TECH_APP_SESSION_SECRET`, `TECH_APP_BOOTSTRAP_SECRET`, and the other existing variables as they are. `BLOB_READ_WRITE_TOKEN` is ignored while Supabase is on.

**Preview guard.** Only `VERCEL_ENV=production` may use the live project. Anywhere else, including local `next dev`, `lib/storage-mode.ts` refuses Supabase when `SUPABASE_PROJECT_REF_LIVE` is missing, when `SUPABASE_URL` or a legacy key belongs to that project, or when the URL is not `https://<ref>.supabase.co`. The preview then runs read-only with sample data, the same as a preview without its own Blob store. As a second check, a database marked `live` rejects every call from a preview. On Production, wrong settings make storage calls fail with the usual 502. The app never falls back to Blob.

### Running the scripts

Put the three `SUPABASE_*` values in `.env.supabase-live` and `.env.supabase-test`. Git ignores both. Every script takes `--help`, and most need `--target live` or `--target test`, which must agree with those values. This repo is public: keep real data outside it or in the ignored `import-data/` and `backups/` folders.

### Import

The import accepts a stored Blob file or a saved `GET /api/parts` or `GET /api/board` response. It removes the response-only fields (`ok`, `empty`, `configured`), stores the rest unchanged, reads it back, and compares counts and a SHA-256 of the JSON with its keys sorted. The parts revision carries over, so an import at revision 32 makes the next save revision 33.

```bash
# Check without writing
npx tsx --env-file=.env.supabase-live scripts/import-to-supabase.ts --target live \
  --parts import-data/ngc-parts-board.json --board import-data/ngc-shop-board.json --dry-run

# Import
npx tsx --env-file=.env.supabase-live scripts/import-to-supabase.ts --target live \
  --parts import-data/ngc-parts-board.json --board import-data/ngc-shop-board.json

# Verify later, before anyone edits
npx tsx --env-file=.env.supabase-live scripts/import-to-supabase.ts --target live \
  --parts import-data/ngc-parts-board.json --board import-data/ngc-shop-board.json --verify
```

On live the script expects the approved snapshots: parts revision 32 with 14 parts and 57 inventory records (40 soft-deleted), and a job board with 25 jobs, 2 prefs, and 27 dismissed jobs. `--skip-approved-counts` lifts that check. Running the import twice is harmless. It will not overwrite different data without `--replace`.

Chat, technician jobs and photos, training, invites, and live stock start empty. Load a stock catalog later with `--stock <file>`, or use the import screen in `/stock`.

**Admin sign-in.** Existing sessions keep working because they depend only on `TECH_APP_SESSION_SECRET`. With no invites stored, the first-admin bootstrap in `TECH_APP.md` is open again. Sign in that way once, which closes it, and issue new invites from Admin.

### Test stock

```bash
npx tsx --env-file=.env.supabase-test scripts/seed-test-stock.ts
```

This puts 15 TEST items (10 parts, 5 shop supplies, each with a bin and a reorder point) in `ngc-stock-catalog.preview.json`, the catalog previews read. Run it again to start over. It refuses the live project.

### Rollback

To go back to Blob, set `STORAGE_BACKEND=blob` (or remove it) and redeploy. Changes saved in Supabase stay there and do not appear in Blob. Export them first if you need them.

To remove the schema, export a backup, then run the files in `supabase/migrations/rollback/` newest first. The CLI ignores that folder. This deletes all stored documents. If you applied the migrations with the CLI, also run `npx supabase migration repair --remote=<ref> --status reverted 20270102013829 20270102013830`. Supabase does not allow deleting a bucket with SQL, so empty and delete `ngc-photos` in the dashboard.

### Backfill from Blob

When the old Blob store is readable again, merge its chat, technician jobs, photos, training, and invites:

```bash
npx tsx --env-file=.env.supabase-live scripts/merge-blob-backfill.ts --target live --from import-data/blob --dry-run
npx tsx --env-file=.env.supabase-live scripts/merge-blob-backfill.ts --target live --from import-data/blob
```

The folder uses the Blob names (`ngc-manager-threads.json`, `ngc-tech-jobs.json`, `ngc-tech-training.json`, `ngc-tech-invites.json`, `ngc-manager-photos/`, `ngc-tech-photos/`). `--from-blob` reads Blob directly with `BLOB_READ_WRITE_TOKEN` and never writes to it.

Records only in Blob are added. Where both sides have a record, the Supabase version wins and Blob adds only what is missing: messages, clock sessions, photos, unanswered checklist items, finished modules, and sign-offs. A clock left running in Blob is closed at that job's last update. Old invites are skipped until an admin has signed in on Supabase, so they cannot lock admins out. The script is safe to repeat.

### Backup and restore

```bash
npx tsx --env-file=.env.supabase-live scripts/export-supabase.ts --target live --photos
```

The export reads one consistent snapshot and writes two files to `backups/`:

- `ngc-live-<time>.json` holds documents, history, soft deletes, and the photo list with checksums. It includes invite tokens, so keep it private.
- `ngc-live-<time>.shareable.json` is the same without invite tokens. It still contains customer names and phone numbers.

`--photos` also downloads the photo files to `ngc-live-<time>.photos/`. Nothing runs this on a schedule yet.

```bash
npx tsx --env-file=.env.supabase-live scripts/restore-supabase.ts --target live \
  --file backups/<export>.json --photos backups/<export>.photos --dry-run
```

Drop `--dry-run` to restore. The script checks every checksum first and refuses to replace different data without `--overwrite`. To bring back one earlier version, add `--key ngc-parts-board.json --revision 32 --overwrite`. Restoring over newer data moves the revision counter forward so open screens refresh. Earlier history stays in the export file. On an empty database invites are skipped, so sign in with bootstrap and run the restore again to merge them.

### Tests

`npm test` runs the migrations in an in-memory Postgres (PGlite). No Supabase project or network is needed.

## Service manager (`/manager`) and office (`/office`)

Phase 1 is a phone UI for the service manager to see open Housecall Pro jobs and estimates (reads only) and to discuss them with Front Desk. Office staff (Christine and admin) open `/office` to read every thread and join it. Sign-in is the same invite cookie as `/tech`. New roster roles: `service_manager` and `office`. Ryan and Christine stay `admin` and can switch between the two views.

Threads live in the existing Vercel Blob store (`ngc-manager-threads.json`), not a new database. Each thread is tied to an HCP job number, an HCP estimate number, or is general. Replies are labeled **Service Manager**, **Front Desk bot**, or **office staff**, with America/Chicago timestamps, unread counts, and status **Open**, **Waiting on Front Desk**, **Waiting on Service Manager**, or **Resolved**. Photos stay in this app. Nothing here sends HCP messages, estimates, invoices, texts, or emails. Nothing here changes prices or deletes HCP data. Each thread shows: **Customer sends, pricing and approvals still go through Ryan.**

The Front Desk bot is outside this app. It uses a bearer token, same pattern as `/api/parts` writes.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/manager/front-desk/threads` | Threads that need a Front Desk reply. `?needsReply=0` lists every thread. |
| `GET` | `/api/manager/front-desk/threads/:id` | One thread and its messages. |
| `GET` | `/api/manager/front-desk/threads/:id/messages` | Same thread payload (messages included). |
| `POST` | `/api/manager/front-desk/threads/:id/messages` | Post a Front Desk bot reply. JSON `{ "body": "…" }`. Clears typing. |
| `POST` | `/api/manager/front-desk/threads/:id/typing` | Show **Front Desk is typing…** for about 90 seconds. Optional JSON `{ "typing": false }` clears it. |
| `PATCH` | `/api/manager/front-desk/threads/:id` | Set status. JSON `{ "status": "waiting_on_service_manager" }` (`open`, `waiting_on_front_desk`, `waiting_on_service_manager`, `resolved`). |

```bash
curl -sS https://ngc-shop-board.vercel.app/api/manager/front-desk/threads \
  -H "Authorization: Bearer $FRONT_DESK_API_TOKEN"

curl -sS -X POST https://ngc-shop-board.vercel.app/api/manager/front-desk/threads/THREAD_ID/typing \
  -H "Authorization: Bearer $FRONT_DESK_API_TOKEN"

curl -sS -X POST https://ngc-shop-board.vercel.app/api/manager/front-desk/threads/THREAD_ID/messages \
  -H "Authorization: Bearer $FRONT_DESK_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"body":"SAMPLE: Front Desk draft only. No customer send."}'
```

Unauthenticated Front Desk calls return 401. If `FRONT_DESK_API_TOKEN` is unset, those routes return 503.

The open `/manager` and `/office` thread view polls every 30 seconds while the tab is visible and online, shows the user's own message immediately, and shows **Front Desk is typing…** when the bot calls the typing endpoint.

Optional outbound webhook: when a service manager or office user posts, the app POSTs a signed JSON notification if both `FRONT_DESK_WEBHOOK_URL` and `FRONT_DESK_WEBHOOK_SECRET` are set. The send is scheduled with Next.js `after()` so the user's post returns immediately. If either env var is missing, the webhook is a no-op.

Header the Grok Bot routine webhook expects:

```
Stripe-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>" with FRONT_DESK_WEBHOOK_SECRET>
```

The app also sends `X-NGC-Timestamp` (unix seconds) and `X-NGC-Signature: sha256=<same hex>`.

Payload:

```json
{
  "event": "thread.message",
  "threadId": "…",
  "messageId": "…",
  "author": { "kind": "service_manager", "name": "Service Manager", "label": "Service Manager" },
  "body": "…",
  "kind": "job",
  "hcpNumber": "173901",
  "jobNumber": "173901",
  "estimateNumber": null,
  "title": "Job #173901",
  "status": "waiting_on_front_desk",
  "createdAt": 0,
  "messages": [
    {
      "id": "…",
      "body": "…",
      "authorKind": "service_manager",
      "authorName": "Service Manager",
      "authorLabel": "Service Manager",
      "createdAt": 0
    }
  ]
}
```

`messages` is the last 10 messages in the thread, including the one just posted. `kind` is `job`, `estimate`, or `general`.

Set on the existing **ngc-shop-board** Vercel project (Production + Preview). Never commit the values.

| Variable | Required | Purpose |
| --- | --- | --- |
| `FRONT_DESK_API_TOKEN` | Yes, for the Front Desk bot | Bearer secret for `/api/manager/front-desk/*`. |
| `FRONT_DESK_WEBHOOK_URL` | No | Bot URL that receives new service manager or office messages. |
| `FRONT_DESK_WEBHOOK_SECRET` | No | HMAC secret for that webhook. Both URL and secret must be set. |
| `TECH_APP_EMAIL_SERVICE_MANAGER` | Yes to invite the service manager | Login email match. |
| `TECH_APP_EMAIL_OFFICE_STAFF` | Yes to invite extra office staff | Login email match. Christine can use `/office` as admin. |
| `TECH_APP_SESSION_SECRET` | Yes | Same cookie secret as `/tech`. |
| `MANAGER_SAMPLE_THREADS` | No | `1` seeds SAMPLE threads. Preview and local seed by default. `0` disables. |

## Local run

Requires Node.js 20+.

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) (Aging Carts). Parts board: [http://localhost:3000/parts](http://localhost:3000/parts). NGC Inventory: [http://localhost:3000/stock](http://localhost:3000/stock). Wall display: [http://localhost:3000/wall](http://localhost:3000/wall).

```bash
npm run build
npm start
```

## Deploy

Live site: **https://ngc-shop-board.vercel.app** (Vercel project `ngc-shop-board`).

Merging this repo’s `main` branch updates that deployment. Keep it a **separate** project from CartScope.

If you ever re-link the CLI:

```bash
npx vercel link --yes --project ngc-shop-board
npx vercel --prod
```

A `.vercel` folder in this repo should never point at CartScope.

## Stack

- Next.js App Router + TypeScript
- Tailwind CSS
- Shared persistence: Vercel Blob or Supabase Postgres (`/api/board`) plus a `localStorage` cache
- Local `next dev` without Blob: `.data/ngc-shop-board.json` (gitignored)

## People and permissions

Admins manage staff at `/stock/people`. People, role permissions, and a log of every change live in the `ngc-people.json` document in Supabase.

- Until the first change, the six people in `lib/tech/roster.ts` and their `TECH_APP_EMAIL_*` addresses are used. An empty document, or one with no active admin, falls back to those admins.
- Every signed-in request checks this document, so a new role, a changed permission, or turned-off access applies on the next request. Turning access off also ends that person's sessions for good and withdraws unused invites.
- At least one active admin always remains, and admins cannot remove their own access. Managing people is fixed to admins.
- Permission defaults match the earlier fixed rules. Importing needs See costs, and running the monthly count needs See expected numbers.
- On the older Blob storage the fixed list stays in use and cannot be edited.
- The shareable export leaves out staff email addresses.
