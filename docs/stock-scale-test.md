# NGC Inventory scale test

Measured January 2, 2027 on the code in PR #60. Nothing in the app was changed for this test.

## Short answer

**250 parts is an easy load. Browsing, searching, and opening items stay fast for years. Saving is what slows down, because every save rewrites the whole history.**

1. **Fix before the first monthly count.** Each entry saved in a monthly count stores an extra full copy of that count (about 200 KB). After 50 entries the stored data is 10 MB and a save takes 1.3 seconds. After 200 entries it is 39 MB and 4.5 seconds. This happens in the very first month. The fix is small.
2. **With that fixed, the app is comfortable for roughly the first six to nine months.** Saves pass 1 second at about 9 months, reach 1.3 seconds at one year, and 3 seconds at three years.
3. **Plan to move history out of the single stored document before about month 9.** That keeps saves fast for good.
4. **Storage space is fine.** The database stays well under the 500 MB free limit.

## What was tested

- 250 made-up items: 200 parts and 50 shop supplies, with 1 to 3 vendor lines each (428 lines).
- 40 receives or uses every weekday, about 10,000 a year. A few popular items get most of the activity.
- 12 monthly counts a year, each counting all 428 lines and saving a month-end summary.
- A production build of the app, using the same Supabase code and database functions, against Postgres 16 on the same 4-core machine.

The live app will be somewhat slower than these numbers. A hosted database adds network time to every read and write, and the free plan has less computing power than this test machine.

Except where marked "as built", the figures leave out the extra copies described in point 1, so they show how the app behaves once that is fixed.

## Results

| What | Day one | 1 month | 1 year | 3 years | Verdict |
| --- | ---: | ---: | ---: | ---: | --- |
| Stored data size | 303 KB | 1,587 KB | 11,874 KB | 24,803 KB | Grows about 1 MB a month |
| History entries kept | 250 | 1,340 | 13,330 | 20,000 (limit) | Older entries drop off after about 18 months |
| Home | 30 ms | 31 ms | 30 ms | 29 ms | Fast |
| Parts list | 22 ms | 20 ms | 23 ms | 22 ms | Fast |
| Search | 9 ms | 10 ms | 10 ms | 9 ms | Fast |
| Item page | 3 ms | 7 ms | 85 ms | 232 ms | Fine, slowly growing |
| Low stock | 3 ms | 3 ms | 4 ms | 4 ms | Fast |
| First read after the server wakes | 146 ms | 174 ms | 513 ms | 1,050 ms | Noticeable after a year |
| Receive | 61 ms | 199 ms | 1,318 ms | 3,087 ms | Slow from about month 9 |
| Use | 54 ms | 199 ms | 1,326 ms | 3,132 ms | Slow from about month 9 |
| Monthly count save | 100 ms | 227 ms | 1,422 ms | 3,447 ms | Slow from about month 9 |
| Review before Finish | 24 ms | 71 ms | 595 ms | 1,190 ms | Acceptable |
| Finish count | 128 ms | 323 ms | 1,797 ms | 3,689 ms | Acceptable for once a month |
| Database size with backups | 6 MB | 6 MB | 27 MB | 53 MB | Far below 500 MB |

Server times are medians. Review and Finish were measured once each. The low stock list was nearly empty in the later data; with all 250 items low it took under 15 ms.

### Where the stored data goes (KB)

| Part | Day one | 1 month | 1 year | 3 years |
| --- | ---: | ---: | ---: | ---: |
| Items and vendor lines | 189 | 189 | 189 | 189 |
| History | 114 | 650 | 6,564 | 9,935 |
| Past monthly counts | 0 | 196 | 2,351 | 7,062 |
| Month-end summaries | 0 | 201 | 2,412 | 7,259 |
| Protection against double saves | 0 | 352 | 357 | 357 |

The catalog itself is under 200 KB. Each finished monthly count is stored twice, once as the count and once as its summary.

### Data sent to the phone (KB, before / after compression)

| Screen | Day one | 1 year | 3 years | Verdict |
| --- | ---: | ---: | ---: | --- |
| Home | 294 / 34 | 295 / 35 | 296 / 35 | Sends all 250 items to show 8 |
| Parts list | 234 / 27 | 235 / 28 | 235 / 28 | Fine |
| Search | 20 / 3 | 20 / 3 | 20 / 3 | Fine |
| Item page | 2 / 1 | 70 / 11 | 121 / 18 | Sends the item's whole history |
| Low stock | 9 / 2 | 1 / 0 | under 1 | Fine |
| All history | 43 / 10 | 55 / 11 | 55 / 11 | Fine, capped at 80 entries |
| Receive or Use | 2 / 1 | 2 / 1 | 2 / 1 | Fine |
| Each monthly count save | 187 / 26 | 187 / 26 | 187 / 26 | Sends the whole count every time |
| Review | 321 / 51 | 322 / 53 | 323 / 54 | Fine |
| Finish | 393 / 57 | 395 / 60 | 396 / 61 | Fine |

### On a mid-range phone

Simulated with a 4x slower processor and slow 4G (1.6 Mbps, 150 ms delay). Times are in seconds until the content is usable. The page frame appears in about 1.3 seconds on a first visit and 0.15 seconds after that.

| Screen | Day one, first visit | Day one, return | 1 year, return | 3 years, return |
| --- | ---: | ---: | ---: | ---: |
| Home | 3.6 | 1.0 | 1.0 | 1.0 |
| Parts list | 3.6 | 1.0 | 1.0 | 1.0 |
| Busiest item | 3.6 | 0.4 | 1.0 | 1.5 |
| Monthly count | 3.7 | 1.0 | 1.0 | 1.0 |
| Search in Parts | | 0.4 | 0.4 | 0.4 |
| Tap Save in a count | | 0.9 | 2.6 | 4.4 |

Most of the first visit is downloading the app itself (about 500 KB in total), whatever the number of parts. Lists of 200 to 430 rows display quickly enough, so list virtualization is not needed. If the server has to wake first, add about 0.5 seconds at one year and 1 second at three years.

### Two people counting at once

Each person saved through a separate server, which is the worst case. When two saves collide, the app quietly retries up to 5 times.

| Situation | Pace per person | Saves | Collisions retried | Saves that failed | Typical wait | Slow wait (95%) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Day one, fixed | every 2 s | 40 | 0 | 0 | 0.07 s | 0.08 s |
| 1 year, fixed | every 10 s | 16 | 1 | 0 | 1.4 s | 2.4 s |
| 3 years, fixed | every 10 s | 12 | 3 | 0 | 3.2 s | 5.6 s |
| Day one, as built | every 2 s | 60 | 13 | 0 | 0.6 s | 1.8 s |
| 1 month, as built | every 3 s | 40 | 5 | 0 | 0.6 s | 1.4 s |
| 1 year, as built | every 5 s | 24 | 3 | 0 | 1.7 s | 3.0 s |
| Day one, as built | no pause | 60 | 54 | 5 | 0.7 s | 3.7 s |
| 1 year, as built | no pause | 16 | 13 | 2 | 1.7 s | 8.2 s |

At a normal counting pace nothing is lost. A failed save keeps the number on screen so the person can tap Save again. These samples are small, so read the collision counts as rough.

## The monthly count problem (as built)

To avoid applying a save twice, the app remembers its last 200 answers. For a monthly count entry, that answer holds the entire count.

| Entries saved in the count | Day one: data size | Day one: save time | 1 year: data size | 1 year: save time |
| --- | ---: | ---: | ---: | ---: |
| 25 | | | 17 MB | 2.1 s |
| 50 | 10 MB | 1.3 s | 22 MB | 2.3 s |
| 100 | 20 MB | 2.1 s | 31 MB | 3.5 s |
| 200 or more | 39 MB | 4.5 s | 51 MB | 5.8 s |

At three years the data reaches about 65 MB. The slowness continues after the count until 200 ordinary saves, about a week, have pushed those copies out. On a hosted free database, saves of this size are likely to be slower still and could hit the app's 15-second limit. The database itself would use 61 MB (day one) to 87 MB (one year).

## When it gets slow

With the fix above, a Receive takes:

| Months of use | 0 | 1 | 3 | 6 | 9 | 12 | 36 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Data size (MB) | 0.3 | 1.6 | 3.4 | 6.1 | 8.9 | 11.6 | 24.2 |
| Save time (s) | 0.06 | 0.2 | 0.4 | 0.7 | 1.0 | 1.3 | 3.1 |

Saves cross 1 second at around 9 MB, or about 9 months. Twice the daily activity gets there in roughly half the time. At one year, most of a save is the database writing the full document (0.6 s) and reading it back (0.15 s), plus the app preparing it (about 0.25 s).

Two side effects of the same design:

- **Data transfer.** Every save pulls the whole document from the database. At one year that is about 13 MB per save, or roughly 11 GB a month at 870 saves. Supabase's free plan has historically included 5 GB a month, so check the current allowance.
- **Fewer backups.** The automatic backup copies shrink from 50 versions on day one to 9 after a month and 5 after that. Five versions covers only the last five saves.

## Recommendation

| Order | Change | What it fixes | Effort |
| --- | --- | --- | --- |
| 1. Now | Remember only a small receipt for each monthly count save, and rebuild the full answer if a save is repeated. | Removes the 39 MB of extra copies. | **Small.** Two files (`lib/stock/http.ts`, the count route) and tests. No database change. |
| 2. Before month 6 to 9 | Move finished monthly counts and summaries, and history older than a few months, into separate stored records. | Keeps the working document near 2 to 4 MB and saves around 0.2 to 0.5 s. | **Medium.** New storage keys, changes to Finish, item history, and the summary screen, a migration, and updates to the backup and restore scripts. |
| 2, alternative | Store items, vendor lines, history, and counts as their own database rows. | Saves stay fast at any size, and two people counting rarely collide. | **Large.** New tables and a rewrite of the storage layer behind every inventory route, plus migration, backup, and restore. |
| 3. Optional | Send Home only the 8 items it shows, send only the changed line on a count save, and load item history 50 entries at a time. | Slightly quicker screens on weak signal. | **Small.** A few routes and screens. |

Option 2's first choice is enough for a shop of this size. The full move to database rows pays off if the catalog grows to thousands of items or several people save constantly.

List virtualization and search indexing are not needed at 250 items.
