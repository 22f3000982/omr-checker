# OMR Checker

A free, phone-friendly website that checks OMR answer sheets from a photo.
Set up the test once, take photos of the sheets, and get marks, wrong answers, a rank list and a colour Excel report.

**Live site:** https://22f3000982.github.io/omr-checker/

---

## Features

- **Works with different OMR designs.** No special template to print. The site finds the answer bubbles in each photo by itself, including sheets where the bubbles touch each other, and it ignores roll-number and set-code bubbles.
- **Two exam rules.**
  - *Answer all questions*: every question is checked.
  - *Answer any N questions* (e.g. any 50 of 100, 40 of 100, 35 of 70): the site goes from Q1 in order and checks the first N questions the student filled. Anything filled after that is **ignored** (no marks, no cut). A question with two bubbles filled counts as one answered question.
- **Answer key on one screen.** All questions with A B C D bubbles; tap to mark. Or type the whole key at once (e.g. `ADBCA…`).
- **Single or batch checking.** Scan one sheet with the camera, or upload 10–50 photos from the gallery.
- **Nothing is guessed.** If a bubble is unclear, the question goes to **Check**: you see a zoomed photo of that row and tap what the student marked.
- **Two bubbles filled** → *Double*: 0 marks or counted as wrong (your choice).
- **Leniency setting** for lightly filled bubbles: Lenient, Normal or Strict.
- **Marking scheme.** Set marks for correct and the cut for wrong (e.g. +4 / −1).
- **Safety check on numbering.** The site learns the sheet layout (e.g. 33 + 33 + 34, or 15 × 6 + 10) from the first sheet of a test. If a later photo doesn't match, it asks for a new photo instead of shifting question numbers.
- **Automatic student names (optional).** Add a free Google Gemini API key in step 1 and the handwritten name is read from each sheet. Without a key, the name area is shown and you type the name.
- **Results.** Rank list, wrong question numbers for each student, and the questions most students got wrong.
- **Colour Excel report** with three sheets:
  - *Result*: rank (top 3 highlighted), marks, percentage (green / yellow / red), correct, wrong, blank, answered, counted, ignored.
  - *Answers*: every student's answer to every question, coloured correct / wrong / blank / double / to check / ignored.
  - *Question analysis*: how many students got each question right.
- Also: CSV download and a ready-made result list to copy into WhatsApp.

---

## How to use

1. **Set up** (tab 1)
   - Test name, total questions on the sheet, options per question.
   - Exam rule: *Answer all questions* or *Answer any N questions*.
   - Marks for correct / wrong, and what to do when two bubbles are filled.
   - Tap the correct option for every question (or use *Type the whole key at once*).
   - Optional: paste a Gemini API key to read names automatically.
2. **Scan sheets** (tab 2)
   - **Scan one sheet** opens the camera; **Upload many sheets** opens the gallery.
   - Open a sheet to see its marks, check the name, and answer any **Check these questions** items.
3. **Results** (tab 3)
   - Rank list and class stats. Tap a student to open their sheet.
   - **Download Excel (colour)**, **Download CSV**, or **Copy for WhatsApp**.

### Getting a free Gemini API key (optional)

1. Open https://aistudio.google.com/apikey and sign in with Google.
2. Tap **Create API key** and copy it.
3. In the site, step 1 → *Read student names automatically* → paste the key → **Save and test**.

The free plan allows only a limited number of requests per minute and per day; when the limit is reached the name is left for you to type. On the free plan Google may use the submitted name images to improve its products. Each phone (and each coaching centre) uses its own key.

### Tips for good photos

- Keep the whole sheet in the photo, including the name at the top.
- Lay the sheet flat with the header at the top; hold the phone straight above it.
- Use good light and avoid shadows across the bubbles.

---

## Good to know

- **Data stays on each phone.** Answer keys and results are saved in that phone's browser. Another phone will not see them.
- **Download your results.** If browser data is cleared, saved results are lost. Download the Excel file after each test.
- **Photos are not saved.** After the page is reloaded, marks remain but the sheet photos are gone. Finish the *Check* items before closing the page.
- **One sheet design per test.** If you switch to a different OMR design within the same test, use *Reset layout* in step 1 (or create a new test).
- **Accuracy.** Unclear bubbles go to *Check* and unreadable photos are rejected, so the site does not silently guess. Still, compare the overlay with the first few sheets of any new sheet design.

---

## Technical notes

- A single `index.html` file: plain HTML, CSS and JavaScript, with no build step and no server.
- Bubble detection runs fully in the browser: it removes printed box lines, finds round and oval bubbles (splitting bubbles that touch), groups them into columns and rows (handling tilt and curled paper), and compares how dark each bubble is against nearby bubbles.
- The colour Excel file is made with [xlsx-js-style](https://www.npmjs.com/package/xlsx-js-style), loaded from jsDelivr when you tap the button.
- Optional name reading calls the Google Gemini API directly from the browser with your own key.

### Update the site

Replace `index.html` (and `README.md`) in this repository: **Add file → Upload files → Commit changes**. GitHub Pages updates within a minute or two.
