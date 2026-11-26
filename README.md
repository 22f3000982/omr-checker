# OMR Checker

A free, phone-friendly website that checks OMR answer sheets from a photo.
Enter the answer key once, take photos of the sheets, and get marks, wrong answers and a class report.

**Live site:** https://22f3000982.github.io/omr-checker/

---

## Features

- **Answer key on one screen.** All questions are shown with A B C D bubbles; tap to mark. Or type the whole key at once (e.g. `ADBCA…`).
- **Works with most OMR sheets.** There is no special template to print. The site finds the bubbles and columns in each photo by itself.
- **Single or batch checking.** Take one photo for an instant result, or pick 10–50 photos from the gallery at once.
- **Doubt review.** If a bubble isn't clearly filled, it goes to **Doubt** instead of being guessed. You see a zoomed photo of that row and tap the right option.
- **Two bubbles filled** → marked as *Double*: 0 marks or counted as wrong (your choice).
- **Leniency setting.** Choose Lenient, Normal or Strict for lightly filled bubbles.
- **Marking scheme.** Set marks for a correct answer and the minus for a wrong one (e.g. +4 / −1).
- **Safety check on numbering.** The site learns the sheet format (e.g. 33 + 33 + 34 = 100 questions) from the first good sheet. If a later photo doesn't match, it asks for a retake instead of shifting question numbers.
- **Report.** Rank list, wrong question numbers for each student, and the questions most students got wrong.
- **Export.** Download Excel (.xlsx) or CSV, or copy a ready-made result list for WhatsApp.
- **Private.** Photos are processed on your phone; nothing is uploaded to any server.

---

## How to use

1. **Answer key tab**
   - Enter the test name, number of questions and options (4 or 5).
   - Set marks for correct / wrong answers.
   - Tap the correct option for every question (or use *Quick type*).
2. **Check tab**
   - Tap **Take photo** for one sheet, or **Choose from gallery** for many.
   - Open a sheet to see its marks, type the student's name (the name area of the sheet is shown above the box), and resolve any **Doubt** items.
3. **Report tab**
   - See the rank list and class stats.
   - Download Excel / CSV, or tap **Copy for WhatsApp**.

### Tips for good photos

- Keep the whole sheet in the frame, including the name area at the top.
- Hold the sheet flat and upright (header at the top).
- Use good light and avoid shadows across the bubbles.
- Take the photo from close enough that the sheet fills most of the screen.

---

## Good to know

- **Data stays on each phone.** Answer keys and results are saved in the browser of the phone that used them. Another teacher's phone will not see them.
- **Download your results.** If browser data is cleared, saved results are lost. Download the Excel file after each test.
- **Photos are not saved.** After the page is reloaded, results remain but the sheet photos and overlays do not. Finish checking doubts before closing the page.
- **Student names are typed by hand.** The site does not read handwriting automatically.
- **Accuracy.** The site never silently guesses: unclear bubbles go to *Doubt* and unreadable photos are rejected. Still, check the overlay on the first few sheets of any new sheet design.

---

## Technical notes

- A single `index.html` file: plain HTML, CSS and JavaScript, with no build step and no server.
- The bubble detection runs fully in the browser. It works by finding bubbles, grouping them into columns and rows (handles tilt and curled paper), and comparing how dark each bubble is against the other bubbles near it.
- Excel export loads [SheetJS](https://sheetjs.com/) from cdnjs when you tap the button.

### Update the site

Replace `index.html` in this repository with the new version (Add file → Upload files → Commit). GitHub Pages updates within a minute or two.
