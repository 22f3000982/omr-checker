# OMR Checker: kya kahan hai (setup guide)

Ye file isliye hai taaki 6 mahine baad bhi yaad rahe ki app ka kaun sa hissa kahan chal raha hai, kis account mein hai, aur update kaise karna hai.

> ⚠️ **Ye repo PUBLIC hai.** Isme koi password, poora ya aadha, mat likhiye. Passwords apne phone ke notes ya password manager mein rakhiye. Neeche jahan "Password" likha hai, wahan sirf ye bataya hai ki **kis cheez ka** password chahiye.

---

## 1. Poori tasveer (ek nazar mein)

```
                    ┌────────────────────────────────────────────┐
 Teacher ka phone → │  WEBSITE / APP                              │
                    │  omr-checker-bzj.pages.dev                  │
                    │  (Cloudflare account A: Pages "omr-checker")│
                    └───────────────┬────────────────────────────┘
                                    │ Excel / PDF / reports
                                    ▼
                    ┌────────────────────────────────────────────┐
                    │  WORKER (chhota server)                     │
                    │  omr-share.ashraj77777.workers.dev          │
                    │  (Cloudflare account B: Worker "omr-share") │
                    │  + storage KV "omr-results"                 │
                    └──────┬───────────────────────┬─────────────┘
                           │                       │
              students ka Excel link         Drive mein save
              + problem reports                    │
              + bheji gayi photos                  ▼
                                    ┌──────────────────────────────┐
                                    │ GOOGLE APPS SCRIPT "OMR Drive"│
                                    │ → Google Drive folder         │
                                    │   "OMR Checker Results"       │
                                    └──────────────────────────────┘

 Naam padhna (Gemini): har teacher apni Gemini key app ke Settings mein daalta hai.
 Code: GitHub repo 22f3000982/omr-checker
```

---

## 2. Accounts: kaun sa kya, kis Gmail mein

| # | Kya | Kahan login | Gmail (khud bhariye) | Kya hai isme |
|---|---|---|---|---|
| A | **Cloudflare (website)** | dash.cloudflare.com | `______________@gmail.com` | Pages project **omr-checker** = website `omr-checker-bzj.pages.dev`. Account ID `98ae134b…` |
| B | **Cloudflare (Worker)** | dash.cloudflare.com | `ashraj77777@gmail.com` (subdomain `ashraj77777.workers.dev`) | Worker **omr-share**, KV storage **omr-results**, secrets. Account ID `6f3f7926…` |
| C | **Google (Drive + Apps Script)** | script.google.com, drive.google.com | `______________@gmail.com` | Apps Script project **OMR Drive**, Drive folder **OMR Checker Results** |
| D | **GitHub** | github.com | user **22f3000982** | Repo **omr-checker**: saara code, ye guide |
| E | **Gemini API keys** | aistudio.google.com/apikey | har teacher ka apna | Naam aur stream padhne ke liye. Key sirf us teacher ke phone mein rehti hai |
| F | Adsterra (ab use nahi) | adsterra.com → **Publisher** login | `______________` | Purani ads ki kamai dekhne/nikalne ke liye. App mein ab koi ad nahi |

> Website (A) aur Worker (B) **alag Cloudflare accounts** mein hain. Worker ka kaam karna ho to B mein login kijiye, website ka kaam ho to A mein.

---

## 3. Secrets aur passwords (values yahan NAHI likhni)

Ye sab **Cloudflare account B → Workers & Pages → omr-share → Settings → Variables and secrets** mein hain:

| Naam | Kya hai | Kahan se aaya |
|---|---|---|
| `DRIVE_URL` | Apps Script ka "Web app URL" (`https://script.google.com/macros/s/…/exec`) | Apps Script → Deploy → Manage deployments |
| `DRIVE_KEY` | Drive script ka password | Apps Script code ki line 7: `const KEY = '…'` mein **bilkul wahi** |
| `ADMIN_KEY` | Report page ka password (Manager view bhi isi se khulta hai) | Aapne khud chuna |
| `RZP_KEY_SECRET` | Razorpay ka **Key Secret** (payment ke liye) | Razorpay Dashboard → Account & Settings → API Keys. Secret sirf banate waqt dikhta hai |
| `RZP_WEBHOOK_SECRET` | Razorpay webhook ka password (backup: app beech mein band ho jaye tab bhi Pro chalu ho) | Aapne khud chuna, Razorpay webhook mein bhi wahi |
| `GEMINI_KEYS` | Aapki Gemini keys, comma se alag: `key1,key2,key3` (sab phones ke naam isi se padhe jaate hain) | aistudio.google.com/apikey: har key **alag Google project** se |
| `GOOGLE_CLIENT_SECRET` | Google sign-in ka Client secret (optional sign-in aur Drive backup ke liye) | Google Cloud → Credentials → OAuth client (Web) → Client secret. Section 15 |
| `RZP_KEY_ID` (sirf agar key badli) | Naya Key ID. Na ho to code wala `rzp_live_TwyNU2xqhwqTrt` chalta hai | Razorpay → API Keys |

> Razorpay **Key ID** public hota hai (app mein dikhta hai), isliye code mein hai. **Key Secret kabhi bhi GitHub, chat ya app mein nahi.** Sirf yahan secret ke roop mein.

Binding (secret nahi, par zaroori):

| Type | Naam | Value |
|---|---|---|
| KV namespace | `RESULTS` | `omr-results` |

![Worker bindings](images/cf-worker-bindings.png)

Secret jodne ka dialog aisa dikhta hai (Key, Value, **Secret ☑**, phir *Add variable and deploy*):

![Add secret](images/cf-worker-add-secret.png)

> **Galti jo pehle hui thi:** secrets website (account A, omr-checker) mein daal diye gaye the. Wahan inka koi kaam nahi. **Sirf omr-share (account B) mein.**

---

## 4. Links: kahan kya dikhega

| Link | Kholne par kya dikhega |
|---|---|
| https://omr-checker-bzj.pages.dev/ | **Asli app** (teachers yahi use karte hain, APK bhi isi se bana hai) |
| https://22f3000982.github.io/omr-checker/ | Wahi app, GitHub Pages par (backup link) |
| https://claude.ai/artifact/CFaWucVmB1oyt1kmXLaQ1i | Claude wala preview. Isme camera, Drive, Excel link aur reports **nahi** chalte. Sirf aapke Claude account se khulta hai |
| https://omr-share.ashraj77777.workers.dev/ | Sirf likha aayega: `OMR Checker share service`. Ye dikhe to Worker chal raha hai |
| `https://omr-share.ashraj77777.workers.dev/stats?k=ADMIN_KEY` | **Problem reports page** (ADMIN_KEY ki jagah apna password). Galat password par "Not allowed" |
| App → **📊** → 🔒 Manager view (ADMIN_KEY wala password) | **Saare phones ka hisaab**: kul sheets, aaj, is mahine, phones, coaching, 30 din ka graph, aur "pehle ki sheets" jodne ka box. Teacher ko 📊 mein sirf apne phone ka hisaab dikhta hai |
| `https://omr-share.ashraj77777.workers.dev/r/xxxxxxxxxxxx` | Students ka Excel download (PDF ke hare button se). 180 din chalta hai |
| Google Drive → **OMR Checker Results** | Har test ki Excel aur PDF: `December 2026 / 12 Dec 2026 / <test> Result.xlsx` |
| https://script.google.com | Apps Script project **OMR Drive** |
| https://github.com/22f3000982/omr-checker | Code. Har badlaav ek Pull Request se aata hai, **Merge** dabana hota hai |

Problem reports page aisa dikhta hai:

![Report page](images/report-page.png)

---

## 5. Kaise update karein

### 5a. Website / app (account A)

1. Naya `omr-checker-site.zip` laptop par **Extract All** kijiye. Isme **11 files** honi chahiye:
   `index.html, admin.html, engine.js, policy.html, manifest.webmanifest, sw.js, icon-192.png, icon-512.png, icon-maskable-512.png, about.jpg, README.md`
2. Cloudflare **account A** → Workers & Pages → **omr-checker** → **Create deployment**.
3. Saari 11 files ek saath daaliye → **Save and Deploy**.
4. List mein sabse upar nayi line aa jayegi.

![Website deployments](images/cf-website-deployments.png)

> Sirf `index.html` upload ki to app **install nahi hoga** ("This app cannot be installed"). Hamesha saari 11 files.
> App ka version: app → ⚙ Settings → sabse neeche (jaise `version 2026.12.12`).

### 5b. Worker ka code (account B)

1. Cloudflare **account B** → Workers & Pages → **omr-share** → upar right **Edit code**.
2. Purana code **Ctrl+A → Delete**, naya `server/share-worker.js` paste → **Deploy**.
3. Deployments tab mein naya version "a few seconds ago" dikhega.

![Worker deployments](images/cf-worker-deployments.png)

Code ka original: is repo mein `server/share-worker.js`.

### 5c. Drive wali script (account C)

1. script.google.com → **OMR Drive** → code badliye (original: `server/drive-apps-script.gs`).
2. Password line 7 par hai. Badla to Cloudflare mein `DRIVE_KEY` bhi wahi kijiye.
3. **Deploy → Manage deployments → ✏️ Edit → Version: New version → Deploy.** "New deployment" mat banaiye, warna URL badal jayega aur `DRIVE_URL` bhi badalna padega.

---

## 6. Data kahan rehta hai

| Data | Kahan | Kab tak |
|---|---|---|
| Tests, answer keys, marks, naam | Har teacher ke **phone** mein (browser storage) | Jab tak teacher delete na kare. Backup: ⚙ Settings → Download backup |
| Sheet ki photos (hare/laal gheron wali) | Teacher ke phone mein | Default: hamesha. Settings mein 1/3/7/30 din baad auto-delete chun sakte hain |
| Excel + PDF (poori, Copy check ke saath) | **Aapka Google Drive**: OMR Checker Results | Hamesha (jab tak aap na hatayein) |
| Students wali Excel (PDF ka hara button) | Worker KV `omr-results` | 180 din, phir apne aap delete |
| Problem reports (ginti, error message, phone model) | Worker KV `omr-results` (`log:…`) | 90 din |
| Roz ki ginti (har phone, har din kitni sheets) | Worker KV `omr-results` (`use:…`, `phone:…`, `meta:adj`) | **Hamesha** (record ke liye) |
| Teacher ki bheji fail sheet photos | Worker KV `omr-results` (`photo:…`) | 30 din |
| Gemini keys | Har teacher ke phone mein | Jab tak teacher hataye |

Free seemayein: Cloudflare KV 1 GB storage, 1000 writes/din. Google Drive 15 GB.

---

## 7. Kuch toote to (troubleshooting)

| Dikkat | Wajah | Kya karein |
|---|---|---|
| "This app cannot be installed", icon par "P" | Website par sirf index.html gayi, baaki files nahi | 5a dobara, **saari 8 files** |
| Site par ad dikh raha hai / purana design | Phone mein purana version cache mein | App band karke kholiye. Chrome → Site settings → Clear & reset |
| Drive mein file nahi aa rahi | Secrets galat account mein, ya `DRIVE_KEY` ≠ script ka password, ya script ka naya version deploy nahi hua | Section 3 aur 5c check kijiye |
| PDF mein hara Excel button nahi | Internet nahi, ya Worker band | `omr-share.ashraj77777.workers.dev` kholkar dekhiye |
| Report page "Not allowed" | `?k=` mein galat password | `ADMIN_KEY` wala password |
| Laptop par site nahi khulti ("ERR_QUIC…", "Not secure") | Laptop ka antivirus (Avast Web Shield) | Avast mein omr-checker-bzj.pages.dev ko exception mein daaliye |
| Bahut sheets "doesn't match a saved design" | Photo mein column kat raha hai, ya naya OMR design | Report page par exact message dekhiye. Fail sheet kholkar "Send this photo to the app maker" dabaiye |
| Naam nahi aa rahe | Gemini key ki din ki limit khatam, ya key galat | ⚙ Settings → Save and test. Dusri key (alag Google project se) jodiye |

---

## 8. App ke andar (teacher ko kya dikhta hai)

- **1. Set up**: test details, exam rule (all / any N of M), marking, streams, answer key. Question number par tap karne se ⭐ bonus ya ✕ cancelled.
- **2. Scan sheets**: ek sheet (camera) ya bahut saari (gallery). Filters: All / To check / Failed / No name, aur naam se search.
- **3. Results**: rank list, stream filter, possible copying, Download Excel, Download PDF.
- **⚙ Settings**: Gemini keys, OMR designs, My tests (delete / photos hatao), Backup, Problem reports.

![Bonus question](images/app-bonus.png)
![Sheets list](images/app-sheets.png)
![Settings](images/app-settings.png)

---

## 9. Repo ki files

| File | Kya hai |
|---|---|
| `index.html` + `admin.html`, `engine.js`, `policy.html`, `manifest.webmanifest`, `sw.js`, `icon-*.png`, `about.jpg` | Website (yahi 11 files Cloudflare A par jaati hain) |
| `admin.html` | Admin dashboard (`/admin`) |
| `policy.html` | Privacy, Terms, Refund, Contact (Razorpay ko website par chahiye) |
| `src/app.html`, `src/engine.js` | Asli code (app aur OMR padhne wala engine) |
| `src/build.py` | `python3 src/build.py` chalane par `index.html` banta hai |
| `server/share-worker.js` | Cloudflare Worker (account B) ka code |
| `server/drive-apps-script.gs` | Google Apps Script (account C) ka code |
| `docs/SETUP-GUIDE.md` | Ye file |

---

## 10. Pro (paid) aur Vidya Kunj

| | Vidya Kunj phones | Baaki coaching |
|---|---|---|
| Kitna | **Free** | ₹1,999 / 1 mahina, ₹19,990 / 12 mahine (coupon se kam) |
| PDF credit | Poora: photo card + neeche maroon patti | Sirf neeche chhoti line: naam + email |
| Excel Credits sheet | Photo wala card | Chhota: naam + email |
| Google Drive mein copy | Haan | **Nahi** |
| Counts / problem reports | Haan | Haan (sirf numbers) |

- **1 payment = 1 phone.** Licence phone ke app ID se juda hai (Settings → Pro mein dikhta hai).
- **Vidya Kunj kaise pehchana jata hai:** jo phone 14 Dec 2026 se pehle app chala chuke the (unka count Worker tak pahuncha tha), wo apne aap free. Naya Vidya Kunj phone: 📊 → Manager view → ⭐ Pro licences → us phone par **Free (Vidya Kunj)**.
- **Khatam hone par:** purane results khulte rahte hain, sirf naya scan band. 5 din pehle Scan page par yaad dilata hai. Pehle renew kiya to naya time upar jud jata hai.
- **Phone badla:** teacher Pro screen → *Already paid? Changed phone?* mein payment ID (`pay_…`) daale. 3 baar tak khud; uske baad aap Manager view se **Move to phone…**.
- **Manager view → ⭐ Pro licences:** is mahine ki kamai, kul kamai, har phone ki licence (Free / +31 days / Stop Pro / Move), **coupons** (code, % off, kitni baar, kab tak), aur latest payments.

### Pro chalu karne ke steps (ek baar)

**Order zaroori hai: pehle Worker, phir website.** (Ulta hua to bhi koi block nahi hoga, par Pro tab tak band rahega.)

1. **Worker (account B):** naya `server/share-worker.js` paste → Deploy (5b jaisa).
2. **Secret:** omr-share → Settings → Variables and Secrets → Add → Type **Secret** → Name `RZP_KEY_SECRET` → Value = Razorpay ka Key Secret → Deploy.
   - Secret yaad nahi? Razorpay → API Keys → **Regenerate**. Isse Key ID bhi badal jayega: naya Key ID ek **Text** variable `RZP_KEY_ID` mein daaliye.
3. **Webhook (recommended):** Razorpay Dashboard → Account & Settings → **Webhooks → Add New Webhook**
   - URL: `https://omr-share.ashraj77777.workers.dev/pay/hook`
   - Secret: koi naya password banaiye
   - Events: `payment.captured` aur `order.paid` → Create
   - Wahi password Cloudflare mein secret `RZP_WEBHOOK_SECRET`.
4. **Website (account A):** naya zip (9 files) upload (5a jaisa).
5. **Razorpay website details:** Razorpay mein website `https://omr-checker-bzj.pages.dev` aur policy links `…/policy.html#privacy`, `#terms`, `#refund`, `#contact` daaliye (Razorpay inhe check karta hai).
6. **Test (₹2):** Manager view → Coupons → code `TEST`, 99.9% off, max uses 1 → Save. Ek doosre phone par Pro → `TEST` → ₹2 pay. Pro chalu hona chahiye aur Manager view mein payment dikhna chahiye. Baad mein us phone par **Stop Pro** aur coupon **Delete**.

### Kuch na chale to

| Dikkat | Kya karein |
|---|---|
| Pro screen par "Payments are not set up yet" | `RZP_KEY_SECRET` secret omr-share mein nahi hai |
| Payment hua par Pro chalu nahi | Teacher "Already paid?" mein payment ID daale. Ya Manager view → us phone par **+31 days** |
| Vidya Kunj teacher ko Pro screen dikh rahi hai | Manager view → us phone par **Free (Vidya Kunj)**. Teacher ⚙ Settings → Pro → *Check again* |
| Manager view mein "Pro details could not be loaded" | Worker purana hai: naya `share-worker.js` deploy kijiye |

---

## 11. Naam padhna (aapki Gemini keys)

- Pro aur Vidya Kunj phones par naam app khud padhta hai. Teacher ko key nahi daalni padti.
- Teacher ne apni key daali hai to **pehle uski**, uski limit khatam hone par **aapki keys** use hoti hain.
- Keys sirf Cloudflare secret `GEMINI_KEYS` mein rehti hain: app, GitHub ya chat mein kabhi nahi.

**Keys daalna:** aistudio.google.com/apikey → *Create API key in new project* (har key naye project mein) → Cloudflare account B → omr-share → Settings → Variables and Secrets → Secret `GEMINI_KEYS` = `key1,key2,key3` → Deploy.

---

## 12. Admin dashboard

**https://omr-checker-bzj.pages.dev/admin**: manager password (`ADMIN_KEY`) se khulta hai. Phone par upar daayein ☰ menu, laptop par upar tabs.

**Phone se kholna:** app → ⚙ Settings → sabse neeche **version wali line par 7 baar tap** → admin login. (Ya Chrome mein link kholkar ⋮ → *Add to Home screen*.) App ka purana "Manager view" hata diya gaya hai. Admin mein login karne par aapke phone ke app mein "☁ Library" / "Send all to library" buttons dikhte hain.

| Menu | Kya hai |
|---|---|
| 🏠 Home | Aaj / mahine ki sheets, kamai, paid phones, coachings, Google sign-ins, chetavniyan (Worker purana, secret missing, Gemini limit, storage, 7 din mein khatam hone wala Pro), graphs |
| 🏫 Coachings | Nayi coaching; har coaching ke designs (photo / library / `25+25+25+25`), phones, Gmail, rename, **free (Vidya Kunj jaisa)**, delete |
| 📱 Phones | Search; har phone: naam, coaching, Pro (Free / +31 / +1 saal / Stop / Move), **Block / Unblock** |
| ₹ Money | Payments (mahina filter, CSV) aur coupons |
| ☰ More | Design library, Google sign-ins, **ads**, Server & names (storage, roz ke writes, Gemini keys), problem reports, settings |

---

## 13. Naye OMR design pehle se save karna

- **App mein:** ⚙ Settings → OMR designs → **＋ Add design from photo** → coaching ki khaali (ya bhari) OMR ki photo → app blocks aur Q1, Q2… dikhata hai → naam → Save. Uske baad us design ki sheets pehli koshish mein padhi jaati hain.
- **Admin se coaching ke phone par:** /admin → OMR designs → photo padhiye ya `10+10+10+10+10` likhiye → Save to library → us coaching ke phone par **Give to phone**. Wo phone app agli baar kholte hi design le leta hai.
- App sabse **aakhir mein save / use kiya design** pehle try karta hai.
- Designs backup file mein bhi jaate hain.
- `docs/omr-sheets/`: 50 sawaal ke 4 printable designs (PDF). `tools/omr-sheets-make.py` unhe banata hai.

---

## 14. Coachings (ek coaching = uske designs + phones + Gmail)

- /admin → 🏫 Coachings → naam likh kar **Add**.
- **Designs:** 📷 From photo (khaali sheet), library se, ya `10+10+10+10+10` likh kar. Coaching ke **har phone** par design apne aap pahunchta hai, aur wahi sabse pehle try hota hai.
- **Phones:** "＋ Add a phone…" se phone jodiye (ya Phones menu mein phone ki Coaching chuniye). Ek phone ek hi coaching mein hota hai.
- **Gmail:** teacher ki Gmail jodiye. Wo kisi bhi phone par Google sign-in kare to wo phone apne aap is coaching mein aa jata hai.
- **Free:** "Make free (like Vidya Kunj)" se coaching ke saare phones free Pro ho jaate hain. Vidya Kunj ko ek coaching banakar free kar dijiye, phir reinstall ke baad bhi teacher free rahega (sign-in ya phone jodne se).
- Teacher phone par khud design save kare, to wo design us coaching ke baaki phones par bhi chala jata hai.
- Admin se design hataya to phones se bhi hat jata hai. Teacher ke apne banaye design phone par rehte hain.
- Bahut saare designs (100 bhi) hon to app sirf utne sawaal wale designs try karta hai jitne test mein hain, aur sabse kareeb ke 8 tak. Kuch na mile to sheet "check karein" mein aati hai, atakti nahi.

---

## 15. Google sign-in (optional) aur Drive backup

Teacher ke liye: ⚙ Settings → **Sign in with Google**. Fayde: Pro Gmail ke saath naye phone par aata hai (din mein ek baar move), coaching ke designs wapas aate hain, aur roz ek baar tests / keys / marks ka backup **teacher ki apni Google Drive** ke chhupe app folder mein (photos nahi). Backup hamare server par nahi rehta.

**Ek baar ka setup (Google Cloud, account jisme OAuth Client ID banaya):**
1. Google Cloud → APIs & Services → **Library** → "Google Drive API" → **Enable**.
2. **OAuth consent screen / Branding:** App name `OMR Checker`, support email `ashraj77777@gmail.com`, privacy policy `https://omr-checker-bzj.pages.dev/policy.html`. Audience **External** → **Publish app** (In production).
3. **Data access / Scopes:** `openid`, `email`, `profile`, `.../auth/drive.appdata` jodiye (sab non-sensitive hain, Google ka review nahi lagta).
4. **Credentials** → OAuth client (Web application) → Authorized JavaScript origins: `https://omr-checker-bzj.pages.dev`. Client ID app aur Worker mein pehle se hai (ye public hota hai).
5. Usi client ka **Client secret** copy karke Cloudflare (account B) → omr-share → Settings → Variables and Secrets → **Secret** `GOOGLE_CLIENT_SECRET` → Deploy. Ye secret kisi ko mat bhejiye, GitHub ya chat mein mat daaliye.

Admin → More → Google sign-ins mein dikhta hai kaun, kis phone par, kab.

---

## 16. Free sheets by ad (bina Pro wale phone)

- Adsterra dashboard → **Smartlink** banaiye → link copy.
- /admin → More → **Free sheets by ad** → link, sheets per ad (5), seconds (30), roz ki free sheets (0) → Save.
- Bina Pro wala phone scan dabaye to "Watch a short ad" aata hai; ad naye tab mein khulta hai; 30 sec baad wapas aane par 5 sheets milti hain.
- Pro aur Vidya Kunj phones par ad kabhi nahi. Link khaali chhodne par ads band (tab bina Pro scan nahi hota).
- Adsterra mein "mainstream only" (no adult / gambling) maangiye.

---

## 17. Phone block karna

/admin → 📱 Phones → phone kholiye → **⛔ Block this phone**. App par "This phone is blocked" screen aati hai (purane result safe rehte hain). Unblock se wapas.

---

## 18. Server ki seema (50 coachings ki tayyari)

- Cloudflare free plan: roz **1,000 writes**. App ab kam likhta hai: har phone ki ginti din mein ~2–3 baar, reports kuch ghante mein ek saath, Gemini ginti 15 min mein ek baar.
- Admin → More → Server & names mein roz ke writes ka andaza dikhta hai.
- **15–20 coachings Pro par aate hi Cloudflare Workers Paid ($5/mahina) le lijiye**, taaki Excel links aur payments kabhi na rukein.

---

## 19. Nayi coaching par jaana: seedha tareeka

**Demo (aapke phone par):** ⚙ Settings → OMR designs → ＋ Add design from photo → unki khaali OMR → naam → Save. Phir test banaiye, key bhariye, 5–10 bhari sheets scan karke Excel / PDF dikhaiye.

**Pro lene par (unke phone par):** app khol kar Pro kharidwaiye (coaching ka naam likhwaiye) → ⚙ Settings → OMR designs → ＋ Add design from photo → wahi khaali OMR → Save. Bas, unka phone taiyaar.

**Sirf tab, jab coaching ke 2+ phone hon:** /admin → Coachings → naam → Add → "Add a phone" se unke phone jodiye. Pehle phone par save kiye design apne aap coaching mein chale jaate hain, aur baaki phones par pahunch jaate hain. Vidya Kunj jaisi free coaching ho to "Make free".

---

## 20. Plans aur Refer & earn

- Plans: **1 month ₹1,999 · 6 months ₹9,990 (1 month free) · 12 months ₹19,990 (2 months free)**.
- Har phone ki apni link: app → ☰ → **Refer & earn** (WhatsApp par share, copy). Koi nayi coaching us link se app khole (ya code daale) aur **pehli baar** Pro le, to link wale phone ki **agli kharid** par: 1 month liya → 10%, 6 months → 20%, 12 months → 40% off.
- Discount Pay dabate hi apne aap lagta hai. Coupon aur referral jode nahi jaate: jo bada ho wahi lagta hai. Ek kharid par ek inaam (sabse bada pehle).
- Sirf naya phone (7 din se purana nahi, kabhi paid nahi) aur apna code apne liye nahi.
- Admin → Payments & coupons ke neeche **Refer & earn**: kisne kitne laaye, kiske inaam baaki. Payment list mein `REFER 40%` dikhta hai.

---

## 21. Server backup (roz)

- Kya: Pro licences, payments, coupons, coachings, Google sign-ins (bina tokens), referrals, designs, phones. (Student Excel links aur photos nahi.)
- **Roz apne aap aapki Drive mein:** Cloudflare (account B) → omr-share → **Settings → Triggers → Cron Triggers → Add** → `30 21 * * *` → Add/Deploy. (Ye UTC hai = roz raat 3:00 baje IST.) File Drive ke "OMR results" folder mein us din ke folder mein: `OMR Checker server backup YYYY-MM-DD.json`.
- Admin → Settings → **Server backup**: aakhri backup kab hua, **Download backup**, **Save to my Drive now**, **Restore from a file** (sirf jo gayab hai wahi wapas, kuch overwrite nahi; free plan par ek din mein 900 tak).
- 2 din tak backup na ho to admin Home par chetavni aati hai.

