# NGC Tech — Phase 1 through Phase 3

Private phone app for Neighborhood Golf Carts technicians. It lives in this repo at **`/tech`** on the existing shop-board deploy (`ngc-shop-board.vercel.app`). That keeps one Vercel project, one Blob store, and a server-side path onto the secured `/api/parts` board. The public shop boards at `/`, `/parts`, and `/wall` are unchanged.

Housecall Pro stays the system of record. All HCP calls go through `lib/tech/hcp-adapter.ts` so a later Shopmaster backend can swap in.

## Who it is for

| Person | Role |
| --- | --- |
| Ryan White | Admin |
| Christine White | Admin / office |
| Marlon Gray | Tech |
| Hayden Silva | Tech |
| Service Manager | Service manager (`/manager`) |
| Office Staff | Office (`/office`) |

Techs see assigned jobs, battery entry, stock qty, and the two parts actions. They never see prices, invoices, pay, HR, or HCP Misc Job Inputs. Gate-code-looking text is scrubbed before it is shown.

## Sign-in and invites

No passwords are stored. Each person gets a one-time invite link.

1. Set `TECH_APP_SESSION_SECRET` on the existing **ngc-shop-board** Vercel project (Production + Preview). Do not change the Vercel plan.
2. Set the `TECH_APP_EMAIL_*` values to each person's email, including `TECH_APP_EMAIL_SERVICE_MANAGER` and `TECH_APP_EMAIL_OFFICE_STAFF` when those people need invites. Confirm the addresses with Ryan before sending anything.
3. Deploy this branch (preview is enough for a first bay test).
4. The first admin cannot use Admin yet. Set `TECH_APP_BOOTSTRAP_SECRET` on the Vercel project to a long random value you can read, then create Ryan's one-time link with that secret. Put the address stored in `TECH_APP_EMAIL_RYAN_WHITE` in the JSON body. The link works once and expires in 30 minutes. When `TECH_APP_BOOTSTRAP_SECRET` is set, `CRON_SECRET` and `PARTS_WRITE_TOKEN` are not accepted. If the dedicated secret is unset, those two existing secrets still work.

```bash
curl -sS -X POST "https://ngc-shop-board.vercel.app/api/tech/bootstrap" \
  -H "Authorization: Bearer $TECH_APP_BOOTSTRAP_SECRET" \
  -H "Content-Type: application/json" \
  -d '{"email":"REPLACE_WITH_TECH_APP_EMAIL_RYAN_WHITE"}'
```

The JSON response includes `link`. Ryan opens that link on his phone. After Ryan or Christine has signed in once, this bootstrap request returns 409 and issues nothing. Christine's first link uses the same curl with the address stored in `TECH_APP_EMAIL_CHRISTINE_WHITE`, and only while no admin has signed in yet.

5. Ryan or Christine opens `/tech`, then **Admin → Issue invite** for everyone else, including the other admin.
6. Copy the link to that person. They open it on their phone. Admin-issued links work once and expire in 7 days.
7. On Production, `/tech/login` does not create invites from a typed email. Ryan or Christine issues the link from Admin. Local `next dev` can still create a copyable link from the email form.

Local `next dev` can use the roster buttons on `/tech/login` without email. Production mock sign-in stays off unless `TECH_APP_MOCK=1`.

To cut someone off, stop issuing invites and rotate `TECH_APP_SESSION_SECRET`.

## What Phase 1 does

- **My jobs today** — assigned HCP jobs, complaint, Fred Tomaro notes, checklist view. An **NGC Inventory** link opens `/stock`.
- **Battery test** — pack and battery voltages, SG, IR, DOM. Flags 12-month DOM, 0.5 mΩ IR matched pack, and Handout thresholds. Writes a price-free note to the HCP job.
- **Parts** — Actual Inventory name, bin, qty. **Pull from stock** when qty on hand is greater than 0 and the job's work or estimate is approved. Otherwise the button stays visible and disabled with a short reason. **Needs ordering** when the part is out of stock or not stocked, and only on jobs with approved work. Job card shows board ETAs.

HCP cannot tick native checklist boxes from this API. Checklist answers and battery results go back as job notes only.

## What Phase 2 does

- **Diagnostics** — camera photo of a fault code, meter, or wiring screen. Saved in the tech store and posted to the HCP job as an attachment when the HCP key can write attachments.
- **Curtis rule** — the job asks whether the cart has a Curtis controller. Yes requires a before scan and an after scan before Ready for Pickup. No hides the Curtis scan prompts.
- **CartScope** — job card opens `https://cart-scope.vercel.app/` with `lastName` and `job`. CartScope is not rebuilt here.
- **7-Point and trimmed QC** — mobile findings with photos. **Send findings to Front Desk** writes one HCP note marked for the estimate. Techs never price anything.
- **Clock and status** — Clock on / Clock off, plus In Progress, Waiting on Parts, Ready for QC, and Ready for Pickup. Stored in the tech app only. Clock-off and status changes post a price-free HCP note. Tech status is not written to the HCP job work status. The shop board reads `/api/board/tech-feed` for status and labor minutes.

Phase 2 uses the same Phase 1 env vars. Live HCP attachments also need an HCP key that can write attachments. Without keys, photo and note writes stay in mock mode.

## What Phase 3 does

- **Procedures** — searchable read-only SOP library. Live mode lists the Drive **Procedures** folder, skips Archive, hiring, markup, estimates, and lead-only files, and opens the approved tech docs. Each 7-point, QC, and battery-test step has a **?** link to that SOP.
- **Training** — each tech sees AP-10 / SP-00 to SP-12 Trainer lessons, Monday test, retakes, safety hold, and their sign-offs. Ryan or Christine sees the certification matrix and records sign-offs. Answer keys, `AP-20`, `AP-22`, `AP-31`, `AP-99`, `SP-13`, `SP-14`, pay, and HR stay out.

Without Drive credentials, Procedures uses mock SOP text. Live AP-10 tracker files are not copied into the app.

## Go-live setup for #44 through Phase 3

Do not change the Vercel or Supabase plan. Set these on the existing **ngc-shop-board** project, Production and Preview.

1. `PARTS_WRITE_TOKEN` — already required for Parts bot POST/PATCH/DELETE. Keep the current value so existing writers keep working.
2. `BLOB_READ_WRITE_TOKEN` — existing shared board, parts, invites, tech jobs, photos, and training sign-offs. Used on Production only. Previews use `PREVIEW_BLOB_READ_WRITE_TOKEN` or stay read-only (see README). With `STORAGE_BACKEND=supabase`, the `SUPABASE_*` variables in README replace it.
3. `CRON_SECRET` — existing morning HCP sync.
4. `HOUSECALL_PRO_API_KEY` or `HCP_API_KEY` — read jobs, employees, notes, checklists. The same key must be allowed to write job notes and attachments.
5. Optional HCP: `HOUSECALL_PRO_AUTH_SCHEME`, `HOUSECALL_PRO_COMPANY_ID`, `HOUSECALL_PRO_API_URL`.
6. `TECH_APP_SESSION_SECRET` — long random string for the tech login cookie.
7. `TECH_APP_EMAIL_RYAN_WHITE`, `TECH_APP_EMAIL_CHRISTINE_WHITE`, `TECH_APP_EMAIL_MARLON_GRAY`, `TECH_APP_EMAIL_HAYDEN_SILVA` — confirm the addresses with Ryan. Do not commit them.
8. `GOOGLE_SERVICE_ACCOUNT_JSON` — service account JSON. Enable the Google Sheets API and Google Drive API on that Google Cloud project. Grant Sheets read and Drive read. Share the inventory sheet and the Procedures folder with that service account email.
9. `TECH_INVENTORY_SHEET_ID` — optional. Default `1hTchbXbEAtcKgitv2h7p2JQ2Uq7THFRZxFgDD0GDpCQ`, tab `Actual Inventory`.
10. `GOOGLE_SHEETS_API_KEY` — only if the inventory sheet is link-readable and no service account is used.
11. `TECH_SOP_FOLDER_ID` — optional. Default Procedures folder `1-NjzSQxTsbXqlOhbK7ptZzg1H5G2ntdh`.
12. `TECH_BATTERY_HANDOUT_ID` — optional. Default Battery Diagnostic Handout `1XZa1qLAVZC1ypJc1aLOy-unEsBAfTOe_nI1zUD2Ghgo`. Share that file too if it sits outside the Procedures folder.
13. Leave `TECH_APP_MOCK` and `TECH_APP_SHOW_INVITE_LINK` unset on Production.
14. Deploy the stacked PRs in order: #44, then #45, then #47, then the Phase 3 PR. Do not merge until Ryan asks.
15. Set `TECH_APP_BOOTSTRAP_SECRET`, then create Ryan's first admin link with the bootstrap curl in **Sign-in and invites**. He opens the returned `link` within 30 minutes.
16. After that first admin is signed in, Ryan or Christine issues each remaining invite from Admin and copies the one-time link. Bootstrap stays closed.

Training sign-offs are recorded in the tech app. The DRAFT Tech Advancement Program folder `1aXqkgRY1IqEmXWNmej7XaMYhOQN3k_N9` is not ingested, so pay or HR text in those tracker files cannot leak.

## Environment variables

Existing shop-board vars still apply: `HOUSECALL_PRO_API_KEY` (or `HCP_API_KEY`), `BLOB_READ_WRITE_TOKEN`, `PARTS_WRITE_TOKEN`, `CRON_SECRET`.

New for `/tech`:

| Variable | Required | Purpose |
| --- | --- | --- |
| `TECH_APP_SESSION_SECRET` | Yes on Vercel | Signs the HttpOnly session cookie. |
| `TECH_APP_BOOTSTRAP_SECRET` | Yes for the first admin link | Bearer secret for `POST /api/tech/bootstrap`. Preferred when set. If unset, bootstrap falls back to `CRON_SECRET` or `PARTS_WRITE_TOKEN`. |
| `TECH_APP_EMAIL_RYAN_WHITE` | Yes to invite Ryan | Login email match. |
| `TECH_APP_EMAIL_CHRISTINE_WHITE` | Yes to invite Christine | Login email match. |
| `TECH_APP_EMAIL_MARLON_GRAY` | Yes to invite Marlon | Login email match. |
| `TECH_APP_EMAIL_HAYDEN_SILVA` | Yes to invite Hayden | Login email match. |
| `TECH_APP_EMAIL_SERVICE_MANAGER` | Yes to invite the service manager | Login email match for `/manager`. |
| `TECH_APP_EMAIL_OFFICE_STAFF` | Yes to invite extra office staff | Login email match for `/office`. |
| `HCP_API_KEY` / `HOUSECALL_PRO_API_KEY` | Yes for live jobs | Read jobs, employees, notes, checklists. Writes job notes and photo attachments. Prefer a key that can write both. |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | Yes for a private sheet or live SOPs | Service-account JSON with Sheets read and Drive read. Share the inventory sheet and Procedures folder with that service account email. |
| `GOOGLE_SHEETS_API_KEY` | Only if the sheet is link-readable | Fallback when no service account is set. Cost columns are dropped. |
| `TECH_INVENTORY_SHEET_ID` | No | Defaults to that sheet id. |
| `TECH_APP_MOCK` | No | `1` forces mock jobs/stock and local roster sign-in. |
| `TECH_APP_SHOW_INVITE_LINK` | No | `1` returns invite URLs from the login API. Local only. |
| `TECH_SOP_FOLDER_ID` | No | Drive Procedures folder. Default `1-NjzSQxTsbXqlOhbK7ptZzg1H5G2ntdh`. Needs Drive read on the service account. |
| `TECH_BATTERY_HANDOUT_ID` | No | Battery Diagnostic Handout file. Default `1XZa1qLAVZC1ypJc1aLOy-unEsBAfTOe_nI1zUD2Ghgo`. |

## Parts actions

The job card **Parts** button opens `/tech/parts?job=`. After a tech picks a part, the app re-reads inventory qty on the server.

- **Pull from stock** is available only when the inventory sheet qty on hand is greater than 0 (same name or part number, bins summed) and the job's work or estimate is approved. It posts a price-free HCP job note with part, qty, tech, Chicago time, and job number, then writes a parts board line. It does not place an order and it does not show prices. Qty cannot exceed on-hand. On a job without approved work, the button stays visible and disabled with a short reason, and the server rejects the pull.
- **Needs ordering** is for a part that is out of stock (qty 0) or not on the inventory sheet. It writes the existing **Requested** board line with part, qty, tech, HCP job number, and note. It shows only when the job has approved work.
- On a job without approved work, **Needs ordering** is hidden. The screen points the tech to **Findings to Front Desk** on the 7-Point page.
- Tech job status stays in the tech app. It posts the job note and is not synced to the HCP work status.

### Approved work

HCP job `work_status` is only the operational state (`needs scheduling`, `scheduled`, `in progress`, `complete`). Diagnosis can be in progress before a customer approves, so `work_status` is not used as approval.

The reliable HCP signal is estimate option `approval_status`. A job copied from an estimate exposes `original_estimate_id` and `original_estimate_uuids`. The server loads those estimates and treats `approved` or `pro approved` as approved work. Prices on the estimate are never returned to the tech app. If a linked estimate exists and no option is approved, ordering stays blocked even if the shop pipeline already says In Progress.

If the job has no linked estimate, the fallback is the NGC Jobs pipeline stage already used on the shop board (`pipeline_status` or a matching tag). Stages from **Awaiting Deposit** through **Invoice Paid** count as past approval. **Awaiting Estimate**, **Awaiting Approval**, and earlier stages do not. If the estimate lookup fails, ordering fails closed and the tech is sent to Findings.

Mock jobs: `173901` has approved work. `173902` and `173903` do not. Mock stock includes `SAMPLE 10A fuse` at qty 0.

### Parts bot watch fields

`GET /api/parts` is the source. Watch these fields on each line: `id`, `jobNumber`, `partDescription`, `note`, `status`, `customerName`, `destinationName`.

| Tech action | Board `status` | What the Parts bot should do |
| --- | --- | --- |
| Pull from stock | `Pulled from stock - deduct` | Deduct the qty in `partDescription` (`Name xQty`) from the Actual Inventory sheet. The `note` also says `Deduct from inventory sheet` and includes tech and Chicago time. Do not place a vendor order. After the sheet is updated, move the line off this status (shop process: **Checked in**, then delete the id on the next regular update). |
| Needs ordering | `Requested` | Treat as a shop-floor ask to order. `partDescription` is `Name xQty`. `note` starts with the tech name and `requested from tech app`. `jobNumber` is the HCP job. Do not deduct inventory for this status. |

A line with status `Pulled from stock - deduct` is never a `Requested` order. A line with status `Requested` is never a stock pull.

Without HCP or Sheets keys, `/tech` runs on mock data so the screens can be tested.

## Phone install

Open `/tech` in Safari or Chrome, sign in, then **Add to Home Screen**. The home screen app keeps its own sign-in. When that runs out, copy a new invite link without opening it and paste it on the sign-in screen inside the app.

## Tests

```bash
npm test
npm run build
```

Mock jobs use SAMPLE customers only. Do not put real gate codes, prices, or customer records in the repo.
