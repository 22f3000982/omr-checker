# OMR Checker

A free, phone-first OMR sheet checker for coaching teachers.
Take a photo of a filled OMR sheet and get marks, ranks and a colourful Excel or PDF report in seconds.

**Live app:** https://omr-checker-bzj.pages.dev/

Everything runs inside the browser. Photos and results stay on the teacher's phone; nothing is uploaded to a server (the only exception is the optional name reading, described below).

---

## Features

**Answer key**
- All questions on one screen with A / B / C / D bubbles to tap, or type the whole key at once (e.g. `ABCDA…`). Two small buttons show the questions across (default) or down, column by column. Filled questions get a light green colour, and there is a line after every 5 rows.
- Marking: marks for correct, negative marks for wrong, and what to do with double-filled answers.
- Exam rules: *Answer all*, or *Answer any N of M* (e.g. any 50 of 100). The first N attempted questions, in question order, are counted and the rest are ignored.

**Checking sheets**
- Scan one sheet with the camera, or upload 10–50 photos at once from the gallery.
- **Scan one after another:** the camera stays open and takes a full size photo of each sheet by itself when it lies still (or press the round button). Short buzz = photo taken, change the sheet; the marks appear a moment later, names come in the background. Long buzz = take that sheet again. On phones where this camera is slow (over 1.8 s a photo), small or unclear, the app changes to the phone's own camera by itself.
- Sheets are read in a background worker, so the page stays smooth during bulk checking.
- Photos taken sideways or upside down are turned by the app. If it can't be sure which way is up, it gives no marks and asks.
- A failed sheet shows its photo, so you can see whose it is. Turn it with ↺ ↻ and read it again, or take a new photo in its place. Failed photos are read again only when you tap (one sheet, or **Retry all failed**).
- Blurred and very dark photos are pointed out.
- Old results read upside down by earlier versions are found once in the background and corrected only when you tap.
- Uploads are saved on the phone right away, so a big batch survives a page reload and continues where it stopped.

**Accuracy first**
- Each bubble gets a fill score. Clear marks are counted; light or unclear marks go to **To check** instead of being guessed. You choose how lenient to be.
- Two bubbles filled in one question are flagged as **Double filled** (0 marks by default).
- Bent or tilted sheets are straightened. If any row can't be read reliably, the sheet is stopped with a clear message rather than marked wrong.
- **OMR designs:** every sheet is matched against saved designs (built in: *Old design* 33+33+34 and *Vidya Kunj* 15×6+10). Different designs can be mixed in one test. A new design is saved automatically the first time a complete sheet of it is scanned. A sheet that matches only part of a design is never accepted, so question numbers can't shift.

**Student names**
- Optional: names are read from the top of the sheet using Google Gemini (teachers enter their own free API key; up to two keys are used in turn).
- Names can always be typed or corrected by hand.
- Duplicates are removed: the same name with the same answers counts once. The same name with different answers is kept as two students.

**Speed**
- 2–3 sheets are read at the same time on phones with enough memory (one background worker each); marks are shown first and the photos are saved right after.
- The design found on the previous sheet is tried first, with a quick single-size look.
- Names (and streams) are read in groups: every request carries all names waiting in line (up to 8), so one photo at a time still gets its name in a few seconds and a big batch is named 8 at a time.
- Each sheet shows how long it took (photo, bubbles, photos), and a batch ends with the time per sheet.

**Google Drive copy**
- Every Excel and PDF that is downloaded is also saved to the coaching's Google Drive: `OMR Checker Results / December 2026 / 10 Dec 2026 / <test> Result.xlsx`. The same test saved again on the same day replaces its file. The Drive address and password stay in the Worker's secrets (`DRIVE_URL`, `DRIVE_KEY`), not in the app.

**Long batches**
- 150–200 sheets in one go. Checked sheets are stored in the phone's IndexedDB (not the 5 MB localStorage), photos waiting in line are shrunk to the size the reader uses, and the reader restarts every 15 sheets to keep memory low.
- Leave the app mid-batch (WhatsApp etc.) and come back: checking continues from where it stopped, even if the phone closed the tab.

**My tests and backup**
- Sheet photos (with the green/red marking) are kept as proof until you remove them. Optionally remove them automatically after 1, 3, 7 or 30 days.
- Delete old tests, or remove only their photos (marks, names, Excel and PDF stay).
- Download a backup file of all tests and restore it on another phone or laptop.

**Streams (optional)**
- For a test given to several streams (e.g. Science, Arts, Commerce): the stream written on the sheet is read together with the name, Results can be filtered by stream, Excel gets one Result sheet per stream, and the PDF follows the chosen stream.

**Bonus and cancelled questions**
- Tap a question number in the answer key: once for bonus (full marks to everyone), twice for cancelled (not counted), three times for normal. Neither uses up one of the N attempts.

**Sheets list**
- Filters for long lists: All, To check, Failed, No name, plus a name search and "Delete failed".

**Settings**
- Gemini keys, OMR designs, My tests, backup and problem reports are on a separate ⚙ Settings page; the Setup page holds only the test itself.

**Usage stats**
- 📊 in the header: this phone's sheets checked, tests, time saved, today / 7 days / month and a 14-day chart. On first run the sheets already on the phone are counted by their date.
- 🔒 Manager view (ADMIN_KEY): all phones together. Each day counts the bigger of what phones counted and the students in the Excel files saved to Drive that day (`drv:` records, plus the files already in Drive on 12 Dec 2026), so deleted tests are not lost. Phones show their real model (from Chrome), OS, RAM, installed/browser, coaching, sheets, tests, first/last use, and can be given a name by the manager.

**Problem reports (anonymous)**
- Counts of failed sheets by kind of problem, time per sheet, app version, phone model and a random app number are sent in small bundles to the share Worker (`/log`). No photos, names or marks. The maker sees them at `/stats (opened from the admin page)`. Teachers can turn this off in Settings.

**Results**
- Rank list with marks, %, correct, wrong, blank, double filled and questions to check. Ranks 1, 2 and 3 get a gold, silver and bronze medal.
- *Questions most students got wrong.*
- **Possible copying:** pairs of students who share far more of the same *wrong* answers than chance would explain. The chance is calculated question by question from how popular each wrong option was in the class. Tap a pair to compare their answers side by side. It is a reason to look closer, not proof.
- **Download Excel** with sheets for Result, Answers, Question analysis, Copy check (when relevant) and Credits.
- **Download PDF** with a printable rank list (Rank, Student name, Marks, Out of, %, Correct, Wrong), a credit band on every page and a creator card on the last page. The PDF also has an **Open full result (Excel)** button: a student copy of the Excel (without the Answers and Copy check sheets) is put online through a small Cloudflare Worker (`server/share-worker.js`, Workers KV, links expire after 60 days).

**Coaching details and OMR sheet maker**
- **Add your coaching name** on the Results page prints it in gold at the top of the Excel and PDF; empty means plain files. Logo, address and phone: Settings → Coaching details.
- ☰ → Make an OMR sheet: 10–200 questions, 4 or 5 options, with live preview, print and PDF. Free for everyone; the design is saved in the app.

**Pro reminders**
- 7, 3 and 1 day before Pro ends, and once when it has ended. The admin page has a WhatsApp reminder button.

**Installable app**
- Works as a PWA ("Add to Home screen"). An Android APK can be made from the live URL with [PWABuilder](https://www.pwabuilder.com/).
- Updates reach installed apps automatically; an open app shows "A new version of the app is ready".

---

## Setup guide

Where everything runs (accounts, Worker, Drive, secrets, links, how to update): see [docs/SETUP-GUIDE.md](docs/SETUP-GUIDE.md).

## Files

| File | What it is |
|---|---|
| `index.html` | The complete app (built file, ready to host) |
| `manifest.webmanifest`, `sw.js`, `icon-*.png` | Install-as-app support |
| `lib-excel.js`, `lib-pdf.js`, `lib-zip.js` | xlsx-js-style 1.2.0 (Apache-2.0), jsPDF 2.5.1 (MIT), JSZip 3.10.1 (MIT): kept with the app so Excel and PDF work without internet |
| `about.jpg` | Photo for the About page |
| `src/app.html` | App source: layout, logic, reports |
| `src/engine.js` | OMR reading engine (bubble detection, pure JavaScript) |
| `src/build.py` | Builds `index.html` from the source files |
| `server/drive-apps-script.gs` | Google Apps Script that saves every downloaded Excel and PDF into the manager's Drive (`OMR Checker Results / Month / Date`) |
| `server/share-worker.js` | Cloudflare Worker that stores the student Excel and serves the share link (needs a KV binding named `RESULTS`) |

## Build and host

```bash
python3 src/build.py     # regenerates index.html from src/
```

To host, upload the files in the repo root (everything except `src/` and this README) to any static host: Cloudflare Pages, GitHub Pages or Netlify. The camera needs **https**.

## How the reading engine works (short)

1. The photo is downscaled and the paper brightness is estimated locally, so shadows and uneven light don't look like ink. Red or pink printed bubbles are separated from pencil or pen marks.
2. Bubble-shaped marks are found and grouped into columns, rows and answer blocks, including bubbles that touch each other.
3. Rows are aligned across neighbouring columns so a slightly curved or slanted sheet is still read row by row.
4. Each bubble's fill is measured against its own column's background, then classified as marked, blank or unclear.
5. The result must match a saved OMR design exactly; otherwise the sheet is stopped instead of guessed.

---

## Credits

Created by **Ashish Maurya**, Physics Teacher, Vidya Kunj
B.S. in Data Science & Programming, IIT Madras
Feedback: ashraj77777@gmail.com · Also built [MauryaHub.in](https://mauryahub.in)

Built with the help of Claude (Anthropic).

## Opening the app

- `sw.js` waits at most 1.5 seconds for the newest page, then opens the copy on the phone; the newest one is kept for the next opening.
- For every new version: write the same new code in `// build:` (sw.js, first line) and `const BUILD` (index.html), and the version in `APP_VERSION` and `#splash`. The app shows "A new version of the app is ready" when the two codes differ.

## Undo

- A deleted sheet, design, test, key or list of failed sheets goes at once; **Undo** is shown for 3 seconds. Deleting a whole test, all results or the whole key still asks once first.

## Reader

- `engine.js` is the same code as inside `index.html` (also as `ENGINE_SRC`). On 22 Dec 2026 its slow loops were rewritten: results are identical on 83 test photos, about 27% less time.

## PDF (Test Report)

- One design (maroon and gold frame).
- Top: logo at the side, coaching name, slogan and/or address and phone (Settings → Coaching details). Empty fields print nothing; with nothing filled in the page says *Test Report*.
- The first three students are on cards, the others in the table with a count (S.No.) and rank. Rows move a little closer when that saves a page.
