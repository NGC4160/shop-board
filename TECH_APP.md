# NGC Tech — Phase 1 and Phase 2

Private phone app for Neighborhood Golf Carts technicians. It lives in this repo at **`/tech`** on the existing shop-board deploy (`ngc-shop-board.vercel.app`). That keeps one Vercel project, one Blob store, and a server-side path onto the secured `/api/parts` board. The public shop boards at `/`, `/parts`, `/inventory`, and `/wall` are unchanged.

Housecall Pro stays the system of record. All HCP calls go through `lib/tech/hcp-adapter.ts` so a later Shopmaster backend can swap in.

## Who it is for

| Person | Role |
| --- | --- |
| Ryan White | Admin |
| Christine White | Admin / office |
| Marlon Gray | Tech |
| Hayden Silva | Tech |

Techs see assigned jobs, battery entry, stock qty, and parts requests. They never see prices, invoices, pay, HR, or HCP Misc Job Inputs. Gate-code-looking text is scrubbed before it is shown.

## Sign-in and invites

No passwords are stored. Each person gets a one-time invite link.

1. Set `TECH_APP_SESSION_SECRET` on the existing **ngc-shop-board** Vercel project (Production + Preview). Do not change the Vercel plan.
2. Set the four `TECH_APP_EMAIL_*` values to each person's email. Confirm the addresses with Ryan before sending anything.
3. Deploy this branch (preview is enough for a first bay test).
4. Ryan or Christine opens `/tech`, signs in, then **Admin → Issue invite**.
5. Copy the link to that person. They open it on their phone. The link works once and expires in 7 days.
6. On Production, `/tech/login` does not create invites from a typed email. Ryan or Christine issues the link from Admin. Local `next dev` can still create a copyable link from the email form.

Local `next dev` can use the roster buttons on `/tech/login` without email. Production mock sign-in stays off unless `TECH_APP_MOCK=1`.

To cut someone off, stop issuing invites and rotate `TECH_APP_SESSION_SECRET`.

## What Phase 1 does

- **My jobs today** — assigned HCP jobs, complaint, Fred Tomaro notes, checklist view.
- **Battery test** — pack and battery voltages, SG, IR, DOM. Flags 12-month DOM, 0.5 mΩ IR matched pack, and Handout thresholds. Writes a price-free note to the HCP job.
- **Parts** — Actual Inventory name, bin, qty. One-tap **Requested** line on `/api/parts` stamped with the HCP job number. Job card shows board ETAs.

HCP cannot tick native checklist boxes from this API. Checklist answers and battery results go back as job notes only.

## What Phase 2 does

- **Diagnostics** — camera photo of a fault code, meter, or wiring screen. Saved in the tech store and posted to the HCP job as an attachment when the HCP key can write attachments.
- **Curtis rule** — the job asks whether the cart has a Curtis controller. Yes requires a before scan and an after scan before Ready for Pickup. No hides the Curtis scan prompts.
- **CartScope** — job card opens `https://cart-scope.vercel.app/` with `lastName` and `job`. CartScope is not rebuilt here.
- **7-Point and trimmed QC** — mobile findings with photos. **Send findings to Front Desk** writes one HCP note marked for the estimate. Techs never price anything.
- **Clock and status** — Clock on / Clock off, plus In Progress, Waiting on Parts, Ready for QC, and Ready for Pickup. Stored in the tech app. Clock-off and status changes post a price-free HCP note. The shop board reads `/api/board/tech-feed` for status and labor minutes.

Phase 2 uses the same Phase 1 env vars. Live HCP attachments also need an HCP key that can write attachments. Without keys, photo and note writes stay in mock mode.

## Environment variables

Existing shop-board vars still apply: `HOUSECALL_PRO_API_KEY` (or `HCP_API_KEY`), `BLOB_READ_WRITE_TOKEN`, `PARTS_WRITE_TOKEN`, `CRON_SECRET`.

New for `/tech`:

| Variable | Required | Purpose |
| --- | --- | --- |
| `TECH_APP_SESSION_SECRET` | Yes on Vercel | Signs the HttpOnly session cookie. |
| `TECH_APP_EMAIL_RYAN_WHITE` | Yes to invite Ryan | Login email match. |
| `TECH_APP_EMAIL_CHRISTINE_WHITE` | Yes to invite Christine | Login email match. |
| `TECH_APP_EMAIL_MARLON_GRAY` | Yes to invite Marlon | Login email match. |
| `TECH_APP_EMAIL_HAYDEN_SILVA` | Yes to invite Hayden | Login email match. |
| `HCP_API_KEY` / `HOUSECALL_PRO_API_KEY` | Yes for live jobs | Read jobs, employees, notes, checklists. Writes job notes and photo attachments. Prefer a key that can write both. |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | Yes for a private sheet | Service-account JSON with Sheets read access. Share the inventory sheet with that service account email. |
| `GOOGLE_SHEETS_API_KEY` | Only if the sheet is link-readable | Fallback when no service account is set. Cost columns are dropped. |
| `TECH_INVENTORY_SHEET_ID` | No | Defaults to that sheet id. |
| `TECH_APP_MOCK` | No | `1` forces mock jobs/stock and local roster sign-in. |
| `TECH_APP_SHOW_INVITE_LINK` | No | `1` returns invite URLs from the login API. Local only. |

Without HCP or Sheets keys, `/tech` runs on mock data so the screens can be tested.

## Phone install

Open `/tech` in Safari or Chrome, sign in, then **Add to Home Screen**.

## Tests

```bash
npm test
npm run build
```

Mock jobs use SAMPLE customers only. Do not put real gate codes, prices, or customer records in the repo.
