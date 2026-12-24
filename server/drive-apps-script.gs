// OMR Checker: saves each test's Excel and PDF into your Google Drive
//   OMR Checker Results / December 2026 / 10 Dec 2026 / <test> Result.xlsx
// Paste this whole file into a new project on script.google.com.
// 1) Change KEY below to your own password (any letters and numbers).
// 2) Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone.

const KEY = 'CHANGE-THIS-PASSWORD';
const ROOT = 'OMR Checker Results';
const TZ = 'Asia/Kolkata';

function doPost(e) {
  let d;
  try { d = JSON.parse(e.postData.contents); } catch (err) { return out({ ok: false, error: 'bad request' }); }
  if (!d || d.key !== KEY) return out({ ok: false, error: 'wrong key' });
  // a warning from the Worker (free limits, Pro ending soon): mailed to this Google account
  if (d.alert) { MailApp.sendEmail(Session.getEffectiveUser().getEmail(), String(d.alert.subject || 'OMR Checker').slice(0, 150), String(d.alert.text || '').slice(0, 5000)); return out({ ok: true }); }
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const now = new Date();
    const month = Utilities.formatDate(now, TZ, 'MMMM yyyy');
    const day = Utilities.formatDate(now, TZ, 'd MMM yyyy');
    const folder = sub(sub(sub(DriveApp.getRootFolder(), ROOT), month), day);
    const blob = Utilities.newBlob(Utilities.base64Decode(d.data), d.mime || 'application/octet-stream', d.name || 'Result');
    const tag = String(d.tag || '');
    // the same test downloaded again on the same day replaces its earlier file
    const files = folder.getFiles(), names = {};
    while (files.hasNext()) {
      const f = files.next();
      if (tag && f.getDescription() === tag) f.setTrashed(true);
      else names[f.getName()] = true;
    }
    // a different test with the same name gets " (2)", " (3)"…
    let name = d.name || 'Result', n = 2;
    const dot = name.lastIndexOf('.'), base = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : '';
    while (names[name]) name = base + ' (' + (n++) + ')' + ext;
    const file = folder.createFile(blob.setName(name));
    if (tag) file.setDescription(tag);
    return out({ ok: true, name: name });
  } finally {
    lock.releaseLock();
  }
}

function sub(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

// Run this once from the editor (select "setup" and press Run) to give the script permission to use Drive and send you mail.
function setup() {
  sub(DriveApp.getRootFolder(), ROOT);
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'OMR Checker: mail works', 'Warnings about free limits and Pro ending soon will come here.');
}
