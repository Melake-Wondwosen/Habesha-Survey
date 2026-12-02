/**
 * Outlet Survey backend. Standalone: it has its own spreadsheet and its own
 * Apps Script project, separate from the wheel app.
 *
 * Setup:
 * 1. Open the Habesha Survey sheet. Extensions > Apps Script (or any Apps
 *    Script project: the sheet is opened by SURVEY_SPREADSHEET_ID below).
 * 2. Replace Code.gs with this file. Save.
 * 3. Pick surveySetup in the function list and Run. Approve the permissions.
 *    It creates every tab and an admin account. The admin password is in the
 *    Users tab (and in the execution log). Change it after you first sign in.
 * 4. Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone.
 * 5. Copy the URL ending in /exec into src/config.js (API_URL).
 *
 * After any code change: Deploy > Manage deployments > Edit > New version,
 * so the /exec URL stays the same.
 *
 * Users tab: id, username, password, name, role, active. Role is "admin",
 * "manager" or blank (= BA). Put "no" in active to block a user. The admin
 * console fills these in for you.
 */

function doPost(e) {
  var body;
  try { body = JSON.parse(e.postData.contents); } catch (err) { return surveyJson_({ ok: false, message: 'Bad request.' }); }
  var r = surveyRoute_(body);
  return surveyJson_(r || { ok: false, message: 'Unknown action.' });
}

// Opening the /exec URL in a browser shows this, so you can check the deployment is live.
function doGet() {
  return surveyJson_({ ok: true, app: 'Habesha Outlet Survey', time: now_() });
}

// The "Habesha Survey" spreadsheet. The script opens it by ID, so it works
// whichever sheet the Apps Script project was created from.
var SURVEY_SPREADSHEET_ID = '1tf0oQTnZG7a0zxZcYFzYXpeDf5Y57e_1fyvHLEdxcOk';
var ss_cache_ = null;
function ss_() {
  if (!ss_cache_) ss_cache_ = SpreadsheetApp.openById(SURVEY_SPREADSHEET_ID);
  return ss_cache_;
}

var SURVEY_SHEET = 'Surveys';
var USERS_SHEET = 'Users';
var PRESENCE_SHEET = 'Presence';
var TRACK_SHEET = 'Track';
var LOGINS_SHEET = 'Logins';
var FLAGS_SHEET = 'Flags';
var OUTLETS_SHEET = 'Outlets';
var NOTICES_SHEET = 'Notifications';
// Questions the admin added, reworded or turned off from the app
var QUESTIONS_SHEET = 'Questions';
// Master outlet data. The BA types only the ID; everything else comes from here.
var NATIONAL_SHEET = 'National Outlet';
// Built-in answer columns, in sheet order. Keep the same as ANSWER_KEYS in
// src/questionnaire.js: brand ranks (1 = sells most, blank = not sold), weekly
// crates (blank = unknown), Habesha POSM Yes/No and one 1/0 column per piece.
var SURVEY_BRANDS = ['BGI', 'Heineken', 'Dashen', 'Habesha', 'Anbesa', 'Kegna'];
var POSM_ITEMS = ['ABSPoster', 'PaperPoster', 'BottleCutout', 'Banner', 'TableCloth', 'LEDLight', 'Fridge'];
var ANSWER_KEYS = SURVEY_BRANDS.map(function (b) { return 'rank' + b; })
  .concat(SURVEY_BRANDS.map(function (b) { return 'crates' + b; }))
  .concat(['posm'])
  .concat(POSM_ITEMS.map(function (k) { return 'posm' + k; }));
// Answers that are numbers; every other answer is text
var NUMBER_ANSWER = /^(rank|crates)[A-Z0-9]|^posm[A-Z]/;
// Role codes: ba = BE (Brand Executive), rtm = Regional Trade Marketing Manager,
// manager = divisional manager, national = national manager, admin.
var ROLES = ['ba', 'rtm', 'manager', 'national', 'admin'];
// Everyone who opens the manager view. RTMs and divisional managers see their
// own division (their region in Users); national managers and admins see all.
var MANAGER_ROLES = ['rtm', 'manager', 'national'];
// How each role is written in the Users tab when an admin sets it
var ROLE_WORD = { ba: 'BE', rtm: 'RTM', manager: 'Divisional manager', national: 'National manager', admin: 'admin' };

// Reads the role column, however it was typed
function roleOf_(raw) {
  var r = String(raw || '').trim().toLowerCase();
  if (r.indexOf('admin') > -1) return 'admin';
  if (r.indexOf('national') > -1) return 'national';
  if (r === 'rtm' || r.indexOf('regional') > -1 || r.indexOf('trade marketing') > -1) return 'rtm';
  if (r.indexOf('manager') > -1) return 'manager';
  return 'ba';
}
// A survey further than this from its outlet's coordinates raises an alert
var OUTLET_RANGE_M = 100;

var SURVEY_HEADERS = ['id', 'date', 'baId', 'baName', 'outletId', 'outletName', 'area', 'division', 'agent', 'parentTerritory', 'territory', 'skipped']
  .concat(ANSWER_KEYS)
  .concat(['lat', 'lng', 'accuracy', 'distanceM', 'startedAt', 'startLat', 'startLng', 'startAccuracy']);

var SHEET_HEADERS = {
  Users: ['id', 'username', 'password', 'name', 'role', 'active'],
  Surveys: SURVEY_HEADERS,
  Presence: ['baId', 'baName', 'lastSeen', 'state', 'activity', 'lat', 'lng', 'accuracy', 'locTime', 'device'],
  Track: ['date', 'baId', 'baName', 'lat', 'lng', 'accuracy', 'activity'],
  Logins: ['date', 'baId', 'baName', 'role', 'lat', 'lng', 'accuracy', 'device'],
  Flags: ['id', 'date', 'baId', 'baName', 'type', 'detail', 'status', 'resolvedBy', 'resolvedAt'],
  Outlets: ['key', 'outletId', 'outletName', 'status', 'requestedBy', 'requestedByName', 'lat', 'lng', 'createdAt', 'updatedAt'],
  Notifications: ['id', 'date', 'fromId', 'fromName', 'target', 'kind', 'title', 'body'],
  Questions: ['key', 'section', 'after', 'spec', 'columns', 'active', 'updatedAt', 'updatedBy']
};

// Columns that must stay text (stops "0012" becoming 12, keeps ISO dates as typed)
var TEXT_COLS = ['id', 'username', 'password', 'name', 'active', 'key', 'date', 'baId', 'baName', 'outletId', 'outletName', 'otherBrandName', 'reason',
  'reasonOther', 'lastSeen', 'locTime', 'activity', 'device', 'detail', 'type', 'state', 'role', 'status',
  'requestedBy', 'requestedByName', 'createdAt', 'updatedAt', 'resolvedBy', 'resolvedAt',
  'fromId', 'fromName', 'target', 'kind', 'title', 'body', 'division', 'agent', 'parentTerritory', 'territory', 'startedAt', 'posm',
  'spec', 'columns', 'section', 'after', 'updatedBy', 'area', 'skipped', 'region', 'idFront', 'idBack', 'idUpdatedAt'];

// A column that must stay text: the fixed list, plus answers to added questions (except numbers)
function textCol_(h) {
  if (TEXT_COLS.indexOf(h) > -1) return true;
  if (String(h).indexOf('_') < 1) return false;
  var t = customTypes_()[h];
  return !!t && t !== 'number';
}

function surveyJson_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function surveyRoute_(body) {
  var handlers = {
    surveyLogin: surveyLogin_,
    melaSession: surveyMelaSession_,
    lookupOutlet: surveyLookupOutlet_,
    outletPack: surveyOutletPack_,
    addSurvey: surveyAddSurvey_,
    ping: surveyPing_,
    flag: surveyFlag_,
    notifications: surveyNotifications_,
    outlets: surveyOutlets_,
    requestOutlet: surveyRequestOutlet_,
    managerData: surveyManagerData_,
    adminData: surveyAdminData_,
    saveUser: surveySaveUser_,
    saveOutlet: surveySaveOutlet_,
    importOutlets: surveyImportOutlets_,
    resolveFlag: surveyResolveFlag_,
    sendNotice: surveySendNotice_,
    questionnaire: surveyQuestionnaire_,
    saveQuestion: surveySaveQuestion_,
    saveQuestions: surveySaveQuestion_,
    saveIdPhotos: surveySaveIdPhotos_,
    idPhotos: surveyIdPhotos_
  };
  var fn = body && handlers[body.action];
  if (!fn) return null;
  try { return fn(body); } catch (err) { return { ok: false, message: String(err && err.message || err) }; }
}

/* ---------- tokens ---------- */
// Signed with a secret kept in Script Properties, so a session can't be forged
// by editing the phone's storage.

function tokenSecret_() {
  var props = PropertiesService.getScriptProperties();
  var s = props.getProperty('SURVEY_SECRET');
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); props.setProperty('SURVEY_SECRET', s); }
  return s;
}

function sign_(text) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(text, tokenSecret_()));
}

function makeToken_(user) {
  var payload = [user.id, user.role, Date.now()].join('|');
  return Utilities.base64EncodeWebSafe(payload) + '.' + sign_(payload);
}

function readToken_(token) {
  if (!token || String(token).indexOf('.') < 0) return null;
  var parts = String(token).split('.');
  var payload;
  try { payload = Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString(); } catch (e) { return null; }
  if (sign_(payload) !== parts[1]) return null;
  var p = payload.split('|');
  return { id: p[0], role: p[1] };
}

// Checks the token AND the current Users tab, so a deactivated or demoted
// account loses access straight away.
function requireUser_(token, roles) {
  var t = readToken_(token);
  if (!t) throw new Error('Session not valid. Sign in again.');
  var u = findUser_(t.id);
  if (!u || !u.active) throw new Error('This account is no longer active.');
  if (roles && roles.indexOf(u.role) < 0) throw new Error('This account does not have access to that.');
  return u;
}

/* ---------- users ---------- */

function usersTable_() {
  var sheet = ss_().getSheetByName(USERS_SHEET);
  if (!sheet) throw new Error('Users tab not found.');
  var values = sheet.getDataRange().getValues();
  var head = values[0].map(function (h) { return String(h).trim().toLowerCase().replace(/[\s_]/g, ''); });
  var col = function (names) {
    for (var i = 0; i < names.length; i++) { var idx = head.indexOf(names[i]); if (idx > -1) return idx; }
    return -1;
  };
  var c = { user: col(['username', 'user', 'login']), pass: col(['password', 'pass', 'pin']),
    id: col(['id', 'userid', 'baid']), name: col(['name', 'fullname', 'baname']), role: col(['role', 'type']),
    active: col(['active', 'status']), region: col(['region', 'division']),
    idFront: col(['idfront']), idBack: col(['idback']), idAt: col(['idupdatedat']) };
  if (c.user < 0 || c.pass < 0) throw new Error('Users tab needs username and password columns.');
  var users = [];
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var u = String(row[c.user]).trim();
    if (!u) continue;
    var role = c.role > -1 ? String(row[c.role]).trim().toLowerCase() : '';
    var act = c.active > -1 ? String(row[c.active]).trim().toLowerCase() : '';
    users.push({
      row: r + 1,
      username: u,
      password: String(row[c.pass]).trim(),
      id: c.id > -1 && row[c.id] !== '' ? String(row[c.id]).trim() : u,
      name: c.name > -1 && row[c.name] !== '' ? String(row[c.name]).trim() : u,
      role: roleOf_(role),
      active: ['no', 'false', 'inactive', 'blocked', '0'].indexOf(act) < 0,
      region: c.region > -1 ? String(row[c.region]).trim() : '',
      idFront: c.idFront > -1 ? String(row[c.idFront]).trim() : '',
      idBack: c.idBack > -1 ? String(row[c.idBack]).trim() : '',
      idUpdatedAt: c.idAt > -1 ? String(row[c.idAt]).trim() : ''
    });
  }
  return { sheet: sheet, c: c, users: users };
}

function readUsers_() {
  var cache = CacheService.getScriptCache();
  var hit = cache.get('users_v1');
  if (hit) return JSON.parse(hit);
  var users = usersTable_().users;
  try { cache.put('users_v1', JSON.stringify(users), 60); } catch (e) { /* too big to cache */ }
  return users;
}
function clearUsersCache_() { CacheService.getScriptCache().remove('users_v1'); }

function findUser_(id) {
  var users = readUsers_();
  for (var i = 0; i < users.length; i++) if (users[i].id === String(id)) return users[i];
  return null;
}

function publicUser_(u) {
  return { id: u.id, name: u.name, username: u.username, role: u.role, active: u.active, region: u.region || '',
    hasId: !!(u.idFront && u.idBack), idUpdatedAt: u.idUpdatedAt || '' };
}

/* ---------- divisions ---------- */
// A manager's `region` in Users is their division. They see only BAs with the
// same region and surveys of outlets in that division. Admins see everything.
function sameDiv_(a, b) { return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase(); }

function managerScope_(me) {
  if ((me.role !== 'manager' && me.role !== 'rtm') || !String(me.region || '').trim()) return null;
  var ids = {};
  readUsers_().forEach(function (u) { if (u.role === 'ba' && sameDiv_(u.region, me.region)) ids[u.id] = true; });
  return { division: me.region, ids: ids };
}

// Division names from National Outlet, for the admin's user form. Cached 6 h.
function divisionList_() {
  var cache = CacheService.getScriptCache();
  var hit = cache.get('divisions_v1');
  if (hit) return JSON.parse(hit);
  var out = [];
  var sheet = ss_().getSheetByName(NATIONAL_SHEET);
  if (sheet && sheet.getLastRow() > 1) {
    var head = headers_(sheet).map(function (h) { return String(h).trim().toLowerCase(); });
    var c = head.indexOf('division');
    if (c > -1) {
      var seen = {};
      sheet.getRange(2, c + 1, sheet.getLastRow() - 1, 1).getValues().forEach(function (r) {
        var v = String(r[0]).trim();
        if (v && !seen[v]) { seen[v] = true; out.push(v); }
      });
      out.sort();
    }
  }
  cache.put('divisions_v1', JSON.stringify(out), 21600);
  return out;
}

/* ---------- login ---------- */

function surveyLogin_(body) {
  var username = String(body.username || '').trim().toLowerCase();
  var password = String(body.password || '').trim().toLowerCase();
  if (!username || !password) return { ok: false, message: 'Enter your username and password.' };
  var loc = body.location || {};
  var users = readUsers_();
  var u = null;
  for (var i = 0; i < users.length; i++) {
    if (users[i].username.toLowerCase() === username && users[i].password.toLowerCase() === password) { u = users[i]; break; }
  }
  if (!u) return { ok: false, message: 'Wrong username or password.' };
  if (!u.active) return { ok: false, message: 'This account is blocked. Contact your admin.' };
  if (body.need && body.need !== u.role) return { ok: false, message: 'This account is not an ' + body.need + ' account.' };
  // BAs can't sign in without a GPS fix. Managers and admins on a PC may not have one.
  if (u.role === 'ba' && (loc.lat == null || loc.lng == null)) return { ok: false, message: 'Location is required to sign in.', code: 'location' };

  // Log rows are appended in one atomic call, so sign-in never queues behind
  // other users. Presence is skipped if the sheet is busy; the next heartbeat sets it.
  appendFast_(sheet_(LOGINS_SHEET), {
    date: now_(), baId: u.id, baName: u.name, role: u.role,
    lat: num_(loc.lat), lng: num_(loc.lng), accuracy: num_(loc.accuracy), device: String(body.device || '').slice(0, 200)
  });
  if (u.role === 'ba') {
    appendTrack_(u, loc, 'Signed in');
    tryLock_(3000, function () { upsertPresence_(u, { state: 'online', activity: 'Signed in', location: loc, device: body.device }); });
  }

  return { ok: true, user: { id: u.id, name: u.name, username: u.username, role: u.role, region: u.region || '', hasId: !!(u.idFront && u.idBack), token: makeToken_(u) } };
}

/* ---------- heartbeat ---------- */

function surveyPing_(body) {
  var t = readToken_(body.token);
  if (!t) return { ok: false, message: 'Session not valid. Sign in again.' };
  var u = { id: t.id, name: String(body.baName || t.id), role: t.role };
  var loc = body.location || {};
  if (loc.lat != null && loc.lng != null) appendTrack_(u, loc, body.activity);
  tryLock_(3000, function () {
    upsertPresence_(u, { state: body.state === 'offline' ? 'offline' : 'online', activity: body.activity, location: loc, device: body.device });
  });
  if (body.state === 'offline') return { ok: true };
  // Piggy-back the bell and the outlet list version so the phone needs no extra calls
  return { ok: true, notes: notesFor_(u), outletsVersion: outletsVersion_(), packVersion: nationalVersion_(), questionsVersion: questionsVersion_() };
}

function surveyFlag_(body) {
  var t = readToken_(body.token);
  if (!t) return { ok: false, message: 'Session not valid.' };
  appendFast_(sheet_(FLAGS_SHEET), {
    id: 'FLG-' + Date.now() + '-' + Utilities.getUuid().slice(0, 4), date: now_(), baId: t.id,
    baName: String(body.baName || t.id), type: String(body.type || '').slice(0, 40),
    detail: String(body.detail || '').slice(0, 300), status: 'open'
  });
  return { ok: true };
}

function upsertPresence_(u, p) {
  var sheet = sheet_(PRESENCE_SHEET);
  var loc = p.location || {};
  var row = { baId: u.id, baName: u.name, lastSeen: now_(), state: p.state, activity: String(p.activity || '').slice(0, 200) };
  if (p.device) row.device = String(p.device).slice(0, 200);
  if (loc.lat != null && loc.lng != null) {
    row.lat = num_(loc.lat); row.lng = num_(loc.lng); row.accuracy = num_(loc.accuracy);
    row.locTime = loc.at ? new Date(loc.at).toISOString() : now_();
  }
  if (!updateWhere_(sheet, 'baId', u.id, row)) appendByHeader_(sheet, row);
}

function appendTrack_(u, loc, activity) {
  if (loc.lat == null || loc.lng == null) return;
  appendFast_(sheet_(TRACK_SHEET), {
    date: now_(), baId: u.id, baName: u.name, lat: num_(loc.lat), lng: num_(loc.lng),
    accuracy: num_(loc.accuracy), activity: String(activity || '').slice(0, 200)
  });
}

/* ---------- notifications ---------- */

function surveyNotifications_(body) {
  var u = requireUser_(body.token);
  // hasId tells a BE's phone whether the ID card photos are on file
  return { ok: true, notes: notesFor_(u), hasId: !!(u.idFront && u.idBack) };
}

var FLAG_TEXT = { devtools: 'Developer tools detected', 'location-off': 'Location switched off', 'out-of-range': 'Survey away from outlet' };

function notesFor_(u) {
  var since = new Date(Date.now() - 30 * 864e5).toISOString();
  var notes = readRows_(NOTICES_SHEET, 400).filter(function (n) {
    var tg = String(n.target);
    return String(n.date) >= since && (tg === 'all' || tg === u.role || (tg === 'manager' && MANAGER_ROLES.indexOf(u.role) > -1) || tg === 'user:' + u.id);
  }).map(function (n) {
    return { id: String(n.id), date: String(n.date), kind: String(n.kind || 'notice'), title: String(n.title), body: String(n.body || ''), from: String(n.fromName || '') };
  });
  if (MANAGER_ROLES.indexOf(u.role) > -1 || u.role === 'admin') {
    var fSince = new Date(Date.now() - 14 * 864e5).toISOString();
    var scope = u.role === 'manager' || u.role === 'rtm' ? managerScope_(findUser_(u.id) || u) : null;
    readRows_(FLAGS_SHEET, 300).forEach(function (f) {
      if (String(f.status) === 'resolved' || String(f.date) < fSince) return;
      if (scope && !scope.ids[String(f.baId)]) return;
      notes.push({ id: 'flag:' + f.id, date: String(f.date), kind: 'flag', title: String(f.baName) + ': ' + (FLAG_TEXT[f.type] || f.type), body: String(f.detail || '') });
    });
  }
  if (u.role === 'admin') {
    readRows_(OUTLETS_SHEET, 0).forEach(function (o) {
      if (String(o.status) !== 'pending') return;
      notes.push({ id: 'req:' + o.key, date: String(o.createdAt), kind: 'request', title: 'New outlet request', body: String(o.outletName) + ' from ' + String(o.requestedByName) });
    });
  }
  notes.sort(function (a, b) { return a.date < b.date ? 1 : -1; });
  return notes.slice(0, 60);
}

function addNotice_(from, target, kind, title, body) {
  appendByHeader_(sheet_(NOTICES_SHEET), {
    id: 'NTF-' + Date.now() + '-' + Utilities.getUuid().slice(0, 4), date: now_(), fromId: from.id, fromName: from.name,
    target: target, kind: kind, title: String(title).slice(0, 120), body: String(body || '').slice(0, 1000)
  });
}

/* ---------- outlets ---------- */

function outletsVersion_() {
  return PropertiesService.getScriptProperties().getProperty('OUTLETS_VERSION') || '0';
}

function bumpOutlets_() {
  PropertiesService.getScriptProperties().setProperty('OUTLETS_VERSION', String(Date.now()));
}

function normId_(v) { return String(v || '').trim().toUpperCase().replace(/^'/, ''); }

// Active outlets for the phones. Sent as [id, name, lat, lng] to keep it small.
function surveyOutlets_(body) {
  requireUser_(body.token);
  var version = outletsVersion_();
  if (body.version && String(body.version) === version) return { ok: true, same: true, version: version };
  var list = readRows_(OUTLETS_SHEET, 0).filter(function (o) { return String(o.status) === 'active'; })
    .map(function (o) { return [normId_(o.outletId), String(o.outletName).replace(/^'/, ''), coord_(o.lat, 90), coord_(o.lng, 180)]; });
  return { ok: true, version: version, list: list };
}

function activeOutletMap_() {
  var map = {};
  readRows_(OUTLETS_SHEET, 0).forEach(function (o) { if (String(o.status) === 'active') map[normId_(o.outletId)] = o; });
  return map;
}

/* ---------- national outlet lookup ---------- */

// Finds an outlet by ID in the National Outlet tab. Headers are matched by
// name, so columns can be moved. Returns null if the tab or the ID is missing.
function nationalLookup_(id) {
  id = normId_(id);
  if (!id) return null;
  var cache = CacheService.getScriptCache();
  var hit = cache.get('nat_' + id);
  if (hit) return hit === '-' ? null : JSON.parse(hit);

  var sheet = ss_().getSheetByName(NATIONAL_SHEET);
  if (!sheet || sheet.getLastRow() < 2) return null;
  var head = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0]
    .map(function (h) { return String(h).trim().toLowerCase().replace(/[\s_]/g, ''); });
  var col = function (names) {
    for (var i = 0; i < names.length; i++) { var x = head.indexOf(names[i]); if (x > -1) return x; }
    return -1;
  };
  var c = { id: col(['id', 'outletid', 'accountid']), name: col(['account', 'outletname', 'accountname', 'name']),
    division: col(['division']), agent: col(['agent']), parent: col(['parentterritory']), territory: col(['territory', 'salesterritory']), area: col(['area']) };
  if (c.id < 0) return null;

  var found = sheet.getRange(2, c.id + 1, sheet.getLastRow() - 1, 1)
    .createTextFinder(id).matchEntireCell(true).matchCase(false).findNext();
  var out = null;
  if (found) {
    var row = sheet.getRange(found.getRow(), 1, 1, head.length).getValues()[0];
    var at = function (i) { return i < 0 ? '' : String(row[i]).trim(); };
    out = { outletId: id, outletName: at(c.name), division: at(c.division), agent: at(c.agent),
      parentTerritory: at(c.parent), territory: at(c.territory), area: at(c.area) };
  }
  cache.put('nat_' + id, out ? JSON.stringify(out) : '-', 21600);
  return out;
}

// Changes whenever rows are added or removed, or the first or last ID changes.
// Phones also refresh once a day, which covers edits in the middle.
function nationalVersion_() {
  var sheet = ss_().getSheetByName(NATIONAL_SHEET);
  if (!sheet || sheet.getLastRow() < 2) return '';
  var last = sheet.getLastRow(), cols = sheet.getLastColumn();
  var a = sheet.getRange(2, 1, 1, cols).getValues()[0].join('|');
  var b = sheet.getRange(last, 1, 1, cols).getValues()[0].join('|');
  return last + '-' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, a + '#' + b)).slice(0, 10);
}

/* The BA's division from National Outlet, packed small for the phone: repeated
   agent and territory names are sent once and referred to by number. A BA with
   no region, or one that matches no division, gets every outlet. */
function surveyOutletPack_(body) {
  var u = requireUser_(body.token);
  var version = nationalVersion_();
  var region = String(u.region || '').trim().toLowerCase();
  var key = version + '|' + region;
  if (body.version && body.version === key) return { ok: true, same: true, version: key };

  var sheet = ss_().getSheetByName(NATIONAL_SHEET);
  if (!sheet || sheet.getLastRow() < 2) return { ok: true, version: key, division: '', dict: [], rows: [] };
  var values = sheet.getDataRange().getValues();
  var head = values[0].map(function (h) { return String(h).trim().toLowerCase().replace(/[\s_]/g, ''); });
  var at = function (names) { for (var i = 0; i < names.length; i++) { var x = head.indexOf(names[i]); if (x > -1) return x; } return -1; };
  var c = { id: at(['id', 'outletid', 'accountid']), name: at(['account', 'outletname', 'accountname', 'name']),
    division: at(['division']), agent: at(['agent']), parent: at(['parentterritory']), territory: at(['territory', 'salesterritory']), area: at(['area']) };
  if (c.id < 0) return { ok: true, version: key, division: '', dict: [], rows: [] };

  var mine = region && c.division > -1 && values.some(function (r, i) { return i > 0 && String(r[c.division]).trim().toLowerCase() === region; });
  var dict = [], index = {};
  var ref = function (v) {
    v = String(v == null ? '' : v).trim();
    if (!(v in index)) { index[v] = dict.length; dict.push(v); }
    return index[v];
  };
  var cell = function (r, i) { return i < 0 ? '' : r[i]; };
  var rows = [];
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var id = normId_(row[c.id]);
    if (!id) continue;
    if (mine && String(row[c.division]).trim().toLowerCase() !== region) continue;
    rows.push([id, String(cell(row, c.name)).trim(), ref(cell(row, c.division)), ref(cell(row, c.agent)), ref(cell(row, c.parent)), ref(cell(row, c.territory)), ref(cell(row, c.area))]);
  }
  return { ok: true, version: key, division: mine ? u.region : '', dict: dict, rows: rows };
}

function nationalExists_() {
  var sheet = ss_().getSheetByName(NATIONAL_SHEET);
  return !!sheet && sheet.getLastRow() > 1;
}

// National Outlet first, then outlets the admin approved in the Outlets tab.
function findOutlet_(id) {
  var n = nationalLookup_(id);
  if (n) return n;
  var o = activeOutletMap_()[normId_(id)];
  if (!o) return null;
  return { outletId: normId_(id), outletName: String(o.outletName).replace(/^'/, ''), division: '', agent: '', parentTerritory: '', territory: '', area: '' };
}

function surveyLookupOutlet_(body) {
  requireUser_(body.token);
  var id = normId_(body.outletId);
  if (!id) return { ok: false, message: 'Enter the outlet ID.' };
  var o = findOutlet_(id);
  if (!o) return { ok: true, found: false };
  return { ok: true, found: true, outlet: o };
}

function surveyRequestOutlet_(body) {
  var u = requireUser_(body.token, ROLES);
  var name = String(body.outletName || '').trim();
  var id = normId_(body.outletId);
  if (!name) return { ok: false, message: 'Enter the outlet name.' };
  if (id) {
    var hit = activeOutletMap_()[id];
    if (hit) return { ok: false, message: id + ' is already on the list as ' + hit.outletName + '.' };
  }
  var loc = body.location || {};
  withLock_(function () {
    appendByHeader_(sheet_(OUTLETS_SHEET), {
      key: 'OUT-' + Utilities.getUuid().slice(0, 8).toUpperCase(), outletId: id, outletName: name,
      status: 'pending', requestedBy: u.id, requestedByName: u.name,
      lat: num_(loc.lat), lng: num_(loc.lng), createdAt: now_(), updatedAt: now_()
    });
  });
  return { ok: true };
}

function surveySaveOutlet_(body) {
  var me = requireUser_(body.token, ['admin']);
  var o = body.outlet || {};
  var id = normId_(o.outletId);
  var name = String(o.outletName || '').trim();
  var status = ['active', 'inactive', 'pending', 'rejected'].indexOf(o.status) > -1 ? o.status : 'active';
  if (status !== 'rejected' && (!id || !name)) return { ok: false, message: 'Outlet ID and name are both required.' };

  var result = null;
  withLock_(function () {
    var sheet = sheet_(OUTLETS_SHEET);
    var rows = readRows_(OUTLETS_SHEET, 0);
    var clash = rows.filter(function (r) { return normId_(r.outletId) === id && r.key !== o.key && (r.status === 'active' || r.status === 'inactive'); })[0];
    if (id && status !== 'rejected' && clash) { result = { ok: false, message: id + ' is already used by ' + clash.outletName + '.' }; return; }
    var before = rows.filter(function (r) { return o.key && r.key === o.key; })[0];
    var row = { outletId: id, outletName: name, status: status, updatedAt: now_() };
    if (o.lat !== undefined) row.lat = coord_(o.lat, 90);
    if (o.lng !== undefined) row.lng = coord_(o.lng, 180);
    if (before) {
      updateWhere_(sheet, 'key', o.key, row);
      if (before.status === 'pending' && before.requestedBy) {
        if (status === 'active') addNotice_(me, 'user:' + before.requestedBy, 'approved', 'Outlet approved', name + ' (' + id + ') is on the list. You can survey it now.');
        if (status === 'rejected') addNotice_(me, 'user:' + before.requestedBy, 'rejected', 'Outlet request declined', String(before.outletName) + (o.reason ? ': ' + String(o.reason).slice(0, 300) : ''));
      }
    } else {
      row.key = 'OUT-' + Utilities.getUuid().slice(0, 8).toUpperCase();
      row.createdAt = now_();
      appendByHeader_(sheet, row);
    }
    bumpOutlets_();
    result = { ok: true, key: before ? o.key : row.key };
  });
  return result;
}

// Paste from the outlet master: one [id, name, lat, lng] per row. Existing IDs
// get their name and coordinates updated; new IDs are added as active.
function surveyImportOutlets_(body) {
  requireUser_(body.token, ['admin']);
  var rows = (body.rows || []).map(function (r) { return [normId_(r[0]), String(r[1] || '').trim(), coord_(r[2], 90), coord_(r[3], 180)]; })
    .filter(function (r) { return r[0] && r[1]; });
  var added = 0, updated = 0, skipped = (body.rows || []).length - rows.length;
  withLock_(function () {
    var sheet = sheet_(OUTLETS_SHEET);
    var headers = headers_(sheet);
    var existing = {};
    readRows_(OUTLETS_SHEET, 0).forEach(function (o) { if (o.status !== 'rejected' && o.outletId) existing[normId_(o.outletId)] = o; });
    var seen = {};
    var fresh = [];
    rows.forEach(function (r) {
      if (seen[r[0]]) { skipped++; return; }
      seen[r[0]] = true;
      var hit = existing[r[0]];
      if (hit) {
        var patch = {};
        if (String(hit.outletName) !== r[1]) patch.outletName = r[1];
        if (r[2] !== '' && r[3] !== '' && (Number(hit.lat) !== r[2] || Number(hit.lng) !== r[3])) { patch.lat = r[2]; patch.lng = r[3]; }
        if (Object.keys(patch).length) {
          patch.updatedAt = now_();
          updateWhere_(sheet, 'key', hit.key, patch);
          updated++;
        } else skipped++;
      } else {
        var o = { key: 'OUT-' + Utilities.getUuid().slice(0, 8).toUpperCase(), outletId: r[0], outletName: r[1], lat: r[2], lng: r[3], status: 'active', createdAt: now_(), updatedAt: now_() };
        fresh.push(headers.map(function (h) { return Object.prototype.hasOwnProperty.call(o, h) ? safe_(o[h]) : ''; }));
        added++;
      }
    });
    if (fresh.length) {
      var start = sheet.getLastRow() + 1;
      headers.forEach(function (h, i) { if (textCol_(h)) sheet.getRange(start, i + 1, fresh.length, 1).setNumberFormat('@'); });
      sheet.getRange(start, 1, fresh.length, headers.length).setValues(fresh);
    }
    bumpOutlets_();
  });
  return { ok: true, added: added, updated: updated, skipped: skipped };
}

/* ---------- addSurvey ---------- */

function surveyAddSurvey_(body) {
  var s = body.survey;
  if (!s || !s.outletId) return { ok: false, message: 'Survey is missing the outlet ID.' };
  // The token travels inside the survey, so a queued survey is credited to the BA
  // who filled it even if someone else is signed in when it uploads.
  var t = readToken_(s.token);
  if (!t || t.id !== String(s.baId)) return { ok: false, message: 'Survey has no valid sign-in. Sign out and in again.' };

  // The BA only sends the ID. Name, division, agent and territory always come
  // from the outlet data, so a survey can't carry wrong details.
  var outletId = normId_(s.outletId);
  var master = activeOutletMap_();
  var outlet = master[outletId]; // only used for the distance check
  var info = findOutlet_(outletId);
  if (!info && (nationalExists_() || Object.keys(master).length)) {
    return { ok: false, message: 'Outlet ID ' + outletId + ' is not in the outlet data.' };
  }
  info = info || { outletName: String(s.outletName || ''), division: '', agent: '', parentTerritory: '', territory: '', area: '' };
  var outletName = info.outletName;
  var start = s.startLocation || {};

  var loc = s.location || {};
  var row = {
    id: s.id || ('SRV-' + Date.now() + '-' + Utilities.getUuid().slice(0, 6).toUpperCase()),
    date: s.date || now_(),
    baId: s.baId, baName: s.baName || '',
    outletId: outletId, outletName: outletName, area: info.area || String(s.area || ''),
    skipped: String(s.skipped || '').slice(0, 120),
    division: info.division, agent: info.agent, parentTerritory: info.parentTerritory, territory: info.territory,
    startedAt: s.startedAt || '', startLat: num_(start.lat), startLng: num_(start.lng), startAccuracy: num_(start.accuracy),
    lat: num_(loc.lat), lng: num_(loc.lng), accuracy: num_(loc.accuracy), distanceM: ''
  };
  // How far the phone was from the outlet's coordinates when the survey was sent
  if (outlet && coord_(outlet.lat, 90) !== '' && coord_(outlet.lng, 180) !== '' && row.lat !== '' && row.lng !== '') {
    row.distanceM = Math.round(distanceM_(row.lat, row.lng, Number(outlet.lat), Number(outlet.lng)));
  }
  if (s.answers) {
    // Answers: numbers stay numbers, the rest is text. Blank = not asked or not answered.
    var answers = s.answers;
    var types = customTypes_();
    ANSWER_KEYS.concat(Object.keys(types)).forEach(function (k) {
      var v = answers[k];
      if (v == null || v === '') { row[k] = ''; return; }
      row[k] = NUMBER_ANSWER.test(k) || types[k] === 'number' ? num_(v) : String(v).slice(0, 500);
    });
  } else {
    // A survey queued on a phone that still runs the older app version
    var ranks = s.ranks || {}, crates = s.crates || {}, posmItems = s.posmItems || [];
    row.posm = s.hasPosm === true ? 'Yes' : s.hasPosm === false ? 'No' : '';
    POSM_ITEMS.forEach(function (k) { row['posm' + k] = row.posm === '' ? '' : (s.hasPosm === true && posmItems.indexOf(k) > -1 ? 1 : 0); });
    SURVEY_BRANDS.forEach(function (b) {
      row['rank' + b] = ranks[b] == null ? '' : Number(ranks[b]);
      row['crates' + b] = crates[b] == null ? '' : Number(crates[b]);
    });
  }

  var duplicate = false;
  withLock_(function () {
    var sheet = sheet_(SURVEY_SHEET);
    // A queued survey can be re-sent after a reply was lost. Same id = already saved.
    if (findRow_(sheet, 'id', row.id)) { duplicate = true; return; }
    appendByHeader_(sheet, row);
    if (row.distanceM !== '' && row.distanceM > OUTLET_RANGE_M) {
      appendByHeader_(sheet_(FLAGS_SHEET), {
        id: 'FLG-' + Date.now() + '-' + Utilities.getUuid().slice(0, 4), date: now_(), baId: String(row.baId), baName: String(row.baName),
        type: 'out-of-range', detail: outletName + ' (' + outletId + ') ' + row.distanceM + ' m away', status: 'open'
      });
    }
  });
  return { ok: true, id: row.id, duplicate: duplicate };
}

/* ---------- manager ---------- */

function surveyManagerData_(body) {
  var me = requireUser_(body.token, MANAGER_ROLES.concat(['admin']));
  var from = body.from ? String(body.from) : '';
  var trackFrom = body.trackFrom ? String(body.trackFrom) : new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  var scope = managerScope_(me);
  var mine = function (baId) { return !scope || scope.ids[String(baId)]; };
  var bas = readUsers_().filter(function (u) { return u.role === 'ba' && u.active && mine(u.id); })
    .map(function (u) { return { id: u.id, name: u.name, username: u.username, region: u.region || '' }; });
  return {
    ok: true,
    serverTime: now_(),
    division: scope ? scope.division : '',
    bas: bas,
    presence: readRows_(PRESENCE_SHEET, 0).filter(function (p) { return mine(p.baId); }),
    // Outlets in the division; surveys saved before outlets carried a division count by BA
    surveys: readRows_(SURVEY_SHEET, 0).filter(function (r) {
      if (from && String(r.date) < from) return false;
      if (!scope) return true;
      return String(r.division || '').trim() ? sameDiv_(r.division, scope.division) : mine(r.baId);
    }),
    track: readRows_(TRACK_SHEET, 8000).filter(function (r) { return String(r.date) >= trackFrom && mine(r.baId); }),
    flags: readRows_(FLAGS_SHEET, 500).filter(function (r) { return String(r.date) >= trackFrom && mine(r.baId); }),
    notes: notesFor_(me)
  };
}

/* ---------- admin ---------- */

function surveyAdminData_(body) {
  var me = requireUser_(body.token, ['admin']);
  var since = new Date(Date.now() - 60 * 864e5).toISOString();
  var presence = {};
  readRows_(PRESENCE_SHEET, 0).forEach(function (p) { presence[p.baId] = String(p.lastSeen); });
  return {
    ok: true,
    serverTime: now_(),
    users: readUsers_().map(function (u) { var p = publicUser_(u); p.lastSeen = presence[u.id] || ''; return p; }),
    outlets: readRows_(OUTLETS_SHEET, 0).map(function (o) {
      return { key: o.key, outletId: normId_(o.outletId), outletName: String(o.outletName).replace(/^'/, ''), status: o.status,
        requestedBy: o.requestedBy, requestedByName: o.requestedByName, lat: o.lat, lng: o.lng, createdAt: o.createdAt, updatedAt: o.updatedAt };
    }),
    flags: readRows_(FLAGS_SHEET, 1000).filter(function (f) { return String(f.date) >= since; }),
    notices: readRows_(NOTICES_SHEET, 200).filter(function (n) { return n.kind === 'notice'; }),
    divisions: divisionList_(),
    notes: notesFor_(me)
  };
}

function surveySaveUser_(body) {
  var me = requireUser_(body.token, ['admin']);
  var u = body.user || {};
  var username = String(u.username || '').trim();
  var name = String(u.name || '').trim();
  var id = String(u.id || '').trim() || username;
  var role = ROLES.indexOf(u.role) > -1 ? u.role : 'ba';
  var active = u.active !== false;
  var password = String(u.password || '').trim();
  var region = role === 'national' || role === 'admin' ? '' : String(u.region || '').trim();
  if (!username || !name) return { ok: false, message: 'Name and username are required.' };
  if (/\s/.test(username)) return { ok: false, message: 'Usernames cannot contain spaces.' };

  var result = null;
  withLock_(function () {
    var t = usersTable_();
    // Make sure the optional columns exist before writing to them
    var need = [['id', 'id'], ['name', 'name'], ['role', 'role'], ['active', 'active'], ['region', 'region']].filter(function (p) { return t.c[p[0]] < 0; });
    if (need.length) {
      var lastCol = t.sheet.getLastColumn();
      t.sheet.getRange(1, lastCol + 1, 1, need.length).setValues([need.map(function (p) { return p[1]; })]).setFontWeight('bold');
      t = usersTable_();
    }
    var editing = u.originalId ? t.users.filter(function (x) { return x.id === String(u.originalId); })[0] : null;
    if (u.originalId && !editing) { result = { ok: false, message: 'That user no longer exists.' }; return; }
    var clashName = t.users.filter(function (x) { return x !== editing && x.username.toLowerCase() === username.toLowerCase(); })[0];
    if (clashName) { result = { ok: false, message: 'Username ' + username + ' is already taken.' }; return; }
    var clashId = t.users.filter(function (x) { return x !== editing && x.id === id; })[0];
    if (clashId) { result = { ok: false, message: 'ID ' + id + ' is already used by ' + clashId.name + '.' }; return; }
    if (!editing && !password) { result = { ok: false, message: 'Set a password for the new user.' }; return; }
    if (editing && editing.id === me.id && (role !== 'admin' || !active)) { result = { ok: false, message: 'You cannot remove your own admin access.' }; return; }

    var r = editing ? editing.row : t.sheet.getLastRow() + 1;
    var put = function (ci, v) {
      if (ci < 0) return;
      var cell = t.sheet.getRange(r, ci + 1);
      cell.setNumberFormat('@');
      cell.setValue(v);
    };
    put(t.c.user, username);
    put(t.c.id, id);
    put(t.c.name, name);
    // Leave the role cell exactly as typed unless the admin changed the role
    if (!editing || editing.role !== role) put(t.c.role, ROLE_WORD[role]);
    put(t.c.active, active ? 'yes' : 'no');
    put(t.c.region, region);
    if (password) put(t.c.pass, password);
    clearUsersCache_();
    result = { ok: true, id: id };
  });
  return result;
}

function surveyResolveFlag_(body) {
  var me = requireUser_(body.token, MANAGER_ROLES.concat(['admin']));
  var done = false;
  withLock_(function () {
    done = updateWhere_(sheet_(FLAGS_SHEET), 'id', String(body.id), { status: 'resolved', resolvedBy: me.name, resolvedAt: now_() });
  });
  return done ? { ok: true } : { ok: false, message: 'Flag not found.' };
}

function surveySendNotice_(body) {
  var me = requireUser_(body.token, ['admin']);
  var target = String(body.target || 'all');
  if (['all', 'ba', 'manager', 'admin'].indexOf(target) < 0 && target.indexOf('user:') !== 0) return { ok: false, message: 'Pick who should get it.' };
  if (!String(body.title || '').trim()) return { ok: false, message: 'Add a title.' };
  withLock_(function () { addNotice_(me, target, 'notice', String(body.title).trim(), String(body.body || '').trim()); });
  return { ok: true };
}

/* ---------- BE ID card photos ---------- */
// Photos are kept in a private Drive folder owned by the script owner.
// The Users tab only stores the Drive file IDs. Only admins can view them.
function idFolder_() {
  var props = PropertiesService.getScriptProperties();
  var fid = props.getProperty('ID_FOLDER');
  if (fid) {
    try { var f = DriveApp.getFolderById(fid); if (!f.isTrashed()) return f; } catch (e) { /* gone, make a new one */ }
  }
  var folder = DriveApp.createFolder('Habesha Survey ID photos');
  props.setProperty('ID_FOLDER', folder.getId());
  return folder;
}

function photoBlob_(dataUrl, name) {
  var m = /^data:(image\/(jpeg|png|webp));base64,(.+)$/.exec(String(dataUrl || ''));
  if (!m) throw new Error('The photo could not be read. Take it again.');
  if (m[3].length > 6000000) throw new Error('The photo is too big. Take it again.');
  return Utilities.newBlob(Utilities.base64Decode(m[3]), m[1], name + (m[2] === 'png' ? '.png' : '.jpg'));
}

function surveySaveIdPhotos_(body) {
  var me = requireUser_(body.token, ROLES);
  var stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd-HHmm');
  var safe = String(me.id).replace(/[^A-Za-z0-9_-]/g, '_');
  var front = photoBlob_(body.front, safe + '_front_' + stamp);
  var back = photoBlob_(body.back, safe + '_back_' + stamp);
  var folder = idFolder_();
  var fFile = folder.createFile(front), bFile = folder.createFile(back);
  var old = [];
  var at = new Date().toISOString();
  withLock_(function () {
    var t = usersTable_();
    var need = [['idFront', 'idFront'], ['idBack', 'idBack'], ['idAt', 'idUpdatedAt']].filter(function (p) { return t.c[p[0]] < 0; });
    if (need.length) {
      t.sheet.getRange(1, t.sheet.getLastColumn() + 1, 1, need.length).setValues([need.map(function (p) { return p[1]; })]).setFontWeight('bold');
      t = usersTable_();
    }
    var u = t.users.filter(function (x) { return x.id === me.id; })[0];
    if (!u) throw new Error('Your user was not found.');
    old = [u.idFront, u.idBack].filter(String);
    [[t.c.idFront, fFile.getId()], [t.c.idBack, bFile.getId()], [t.c.idAt, at]].forEach(function (p) {
      var cell = t.sheet.getRange(u.row, p[0] + 1);
      cell.setNumberFormat('@');
      cell.setValue(p[1]);
    });
    clearUsersCache_();
  });
  // Old photos go to the bin once the new ones are saved
  old.forEach(function (id) { try { DriveApp.getFileById(id).setTrashed(true); } catch (e) { /* already gone */ } });
  return { ok: true, idUpdatedAt: at };
}

function surveyIdPhotos_(body) {
  requireUser_(body.token, ['admin']);
  var u = usersTable_().users.filter(function (x) { return x.id === String(body.userId || ''); })[0];
  if (!u) return { ok: false, message: 'User not found.' };
  if (!u.idFront && !u.idBack) return { ok: true, front: '', back: '', updatedAt: '' };
  var asUrl = function (id) {
    if (!id) return '';
    try {
      var b = DriveApp.getFileById(id).getBlob();
      return 'data:' + b.getContentType() + ';base64,' + Utilities.base64Encode(b.getBytes());
    } catch (e) { return ''; }
  };
  return { ok: true, front: asUrl(u.idFront), back: asUrl(u.idBack), updatedAt: u.idUpdatedAt };
}

/* ---------- questions the admin changes from the app ---------- */
// One row per question the admin touched. `spec` is the question in plain data
// (wording, answers, follow-up boxes, number boxes, rating rows, groups,
// condition); the app explains each part in src/questionnaire.js. A built-in
// key holds only what changed; an x_ key is a question the admin built.
// `columns` lists the Surveys columns the question needs beyond the built-in
// ones; they are added at the end of the Surveys tab and never removed.
// Rows keyed _order_<section> hold the order of that section.

var SECTION_IDS = ['brands', 'visibility'];

function questionsVersion_() {
  return PropertiesService.getScriptProperties().getProperty('QUESTIONS_VERSION') || '0';
}

function parseJson_(v, fallback) {
  if (v == null || String(v).trim() === '') return fallback;
  try { return JSON.parse(String(v)); } catch (e) { return fallback; }
}

var question_rows_ = null;
function questionRows_() {
  if (question_rows_) return question_rows_;
  var yes = function (v) { return ['yes', 'true', '1'].indexOf(String(v).trim().toLowerCase()) > -1; };
  var list = function (v) { return String(v || '').split(/\n|\|/).map(function (x) { return x.trim(); }).filter(String); };
  question_rows_ = readRows_(QUESTIONS_SHEET, 0).filter(function (r) { return String(r.key).trim(); }).map(function (r) {
    var row = {
      key: String(r.key).trim(), section: String(r.section || '').trim(), after: String(r.after || '').trim(),
      spec: parseJson_(r.spec, null), columns: parseJson_(r.columns, []),
      active: String(r.active).trim() === '' ? true : yes(r.active),
      updatedAt: String(r.updatedAt || ''), updatedBy: String(r.updatedBy || '')
    };
    // Rows from the first version of the editor, before `spec`
    if (!row.spec && r.type) {
      row.type = String(r.type).trim(); row.q = String(r.q || '').trim(); row.hint = String(r.hint || '').trim();
      row.options = list(r.options); row.unit = String(r.unit || '').trim(); row.required = yes(r.required);
      row.groups = list(String(r.groups || '').replace(/,/g, '|'));
      if (row.key.indexOf('x_') === 0) row.columns = [{ key: row.key, number: row.type === 'number' }];
    }
    return row;
  });
  return question_rows_;
}

// Added answer columns and their type ('number' or 'text'), in the order they were added
function customTypes_() {
  var out = {};
  questionRows_().forEach(function (r) {
    (r.columns || []).forEach(function (c) {
      var k = String(c && c.key || '');
      if (/^[A-Za-z]\w{2,60}$/.test(k) && ANSWER_KEYS.indexOf(k) < 0 && SURVEY_HEADERS.indexOf(k) < 0) out[k] = c.number ? 'number' : 'text';
    });
  });
  return out;
}

function surveyQuestionnaire_(body) {
  requireUser_(body.token);
  var version = questionsVersion_();
  if (body.version && String(body.version) === version) return { ok: true, same: true, version: version };
  return { ok: true, version: version, rows: questionRows_() };
}

// Saves one question (body.question) or several (body.questions) in one go
function surveySaveQuestion_(body) {
  var me = requireUser_(body.token, ['admin']);
  var items = body.questions || (body.question ? [body.question] : []);
  if (!items.length) return { ok: false, message: 'Nothing to save.' };
  var rows = [];
  for (var i = 0; i < items.length; i++) {
    var q = items[i] || {};
    var key = String(q.key || '').trim();
    if (!/^(x_[A-Za-z0-9]{3,16}|_order_[a-z]+|[a-z]_[A-Za-z]{2,30}|posm)$/.test(key)) return { ok: false, message: 'Question key ' + key + ' is not valid.' };
    var section = key.indexOf('_order_') === 0 ? key.slice(7) : String(q.section || '').trim();
    if (SECTION_IDS.indexOf(section) < 0) return { ok: false, message: 'Pick a section.' };
    var spec = JSON.stringify(q.spec || {});
    if (spec.length > 45000) return { ok: false, message: 'That question is too long to save.' };
    var cols = (q.columns || []).filter(function (c) { var k = String(c && c.key || ''); return /^[A-Za-z]\w{2,60}$/.test(k) && ANSWER_KEYS.indexOf(k) < 0 && SURVEY_HEADERS.indexOf(k) < 0; })
      .map(function (c) { return { key: String(c.key), number: !!c.number }; });
    rows.push({ key: key, section: section, after: String(q.after || '').slice(0, 40), spec: spec, columns: JSON.stringify(cols),
      active: q.active === false ? 'no' : 'yes', updatedAt: now_(), updatedBy: me.name });
  }
  withLock_(function () {
    var sheet = sheet_(QUESTIONS_SHEET);
    rows.forEach(function (row) { if (!updateWhere_(sheet, 'key', row.key, row)) appendByHeader_(sheet, row); });
    question_rows_ = null;
    // New answer columns go into the Surveys tab straight away
    sheet_(SURVEY_SHEET);
    PropertiesService.getScriptProperties().setProperty('QUESTIONS_VERSION', String(Date.now()));
  });
  return { ok: true };
}

/* ---------- sheet helpers ---------- */

// Reads a tab as objects keyed by header. tail > 0 reads only the last N rows.
function readRows_(name, tail) {
  var sheet = ss_().getSheetByName(name);
  if (!sheet || sheet.getLastRow() < 2) return [];
  var headers = headers_(sheet);
  var last = sheet.getLastRow();
  var start = tail > 0 ? Math.max(2, last - tail + 1) : 2;
  var values = sheet.getRange(start, 1, last - start + 1, headers.length).getValues();
  return values.map(function (v) {
    var o = {};
    headers.forEach(function (h, i) { if (h) o[h] = v[i] instanceof Date ? v[i].toISOString() : v[i]; });
    return o;
  });
}

function sheet_(name) {
  var ss = ss_();
  var sheet = ss.getSheetByName(name) || ss.insertSheet(name);
  var want = name === SURVEY_SHEET ? SURVEY_HEADERS.concat(Object.keys(customTypes_())) : SHEET_HEADERS[name];
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, want.length).setValues([want]).setFontWeight('bold');
    sheet.setFrozenRows(1);
  } else if (sheet.getLastRow() === 1 && headers_(sheet).join('|') !== want.join('|')) {
    // Only a header row and no data yet: lay the columns out fresh, in order
    sheet.getRange(1, 1, 1, sheet.getMaxColumns()).clearContent();
    sheet.getRange(1, 1, 1, want.length).setValues([want]).setFontWeight('bold');
  } else {
    // Add any new columns at the end. Existing columns are never moved or renamed.
    var have = headers_(sheet);
    var missing = want.filter(function (h) { return have.indexOf(h) < 0; });
    if (missing.length) sheet.getRange(1, have.length + 1, 1, missing.length).setValues([missing]).setFontWeight('bold');
  }
  return sheet;
}

function headers_(sheet) {
  return sheet.getRange(1, 1, 1, Math.max(1, sheet.getLastColumn())).getValues()[0].map(function (h) { return String(h).trim(); });
}

function findRow_(sheet, header, value) {
  var col = headers_(sheet).indexOf(header) + 1;
  if (col < 1 || sheet.getLastRow() < 2) return 0;
  var hit = sheet.getRange(2, col, sheet.getLastRow() - 1, 1).createTextFinder(String(value)).matchEntireCell(true).findNext();
  return hit ? hit.getRow() : 0;
}

// Updates the given fields on the row where `header` equals `value`. Returns false if no row.
function updateWhere_(sheet, header, value, obj) {
  var r = findRow_(sheet, header, value);
  if (!r) return false;
  headers_(sheet).forEach(function (h, i) {
    if (!Object.prototype.hasOwnProperty.call(obj, h)) return;
    var cell = sheet.getRange(r, i + 1);
    if (textCol_(h)) cell.setNumberFormat('@');
    cell.setValue(safe_(obj[h]));
  });
  return true;
}

// Maps object keys onto header names. Column order does not matter. A renamed
// header means that field lands nowhere, so don't rename headers by hand.
function appendByHeader_(sheet, obj) {
  var headers = headers_(sheet);
  var values = headers.map(function (h) { return Object.prototype.hasOwnProperty.call(obj, h) ? safe_(obj[h]) : ''; });
  var r = sheet.getLastRow() + 1;
  headers.forEach(function (h, i) { if (textCol_(h)) sheet.getRange(r, i + 1).setNumberFormat('@'); });
  sheet.getRange(r, 1, 1, headers.length).setValues([values]);
}

// Free text starting with = + - @ would be read as a formula
function safe_(v) { return typeof v === 'string' && /^[=+\-@]/.test(v) ? "'" + v : v; }
function num_(v) { return v == null || v === '' || isNaN(Number(v)) ? '' : Number(v); }
// A latitude (limit 90) or longitude (limit 180), or blank if missing or impossible
function coord_(v, limit) {
  if (v == null || String(v).trim() === '') return '';
  var n = Number(String(v).trim().replace(',', '.'));
  return isNaN(n) || Math.abs(n) > limit || n === 0 ? '' : n;
}
function distanceM_(lat1, lng1, lat2, lng2) {
  var R = 6371000, toRad = Math.PI / 180;
  var dLat = (lat2 - lat1) * toRad, dLng = (lng2 - lng1) * toRad;
  var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.asin(Math.sqrt(h));
}
function now_() { return new Date().toISOString(); }

// Runs fn only if the lock is free within `ms`. Used for presence, which the
// next heartbeat refreshes anyway, so a busy sheet never makes a phone wait.
function tryLock_(ms, fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(ms)) return false;
  try { fn(); } finally { lock.releaseLock(); }
  return true;
}

// One atomic appendRow: safe without the lock. Text columns get a leading
// apostrophe so IDs and ISO dates stay as typed.
function appendFast_(sheet, obj) {
  var headers = headers_(sheet);
  var values = headers.map(function (h) {
    if (!Object.prototype.hasOwnProperty.call(obj, h)) return '';
    var v = safe_(obj[h]);
    return textCol_(h) && typeof v === 'string' && v !== '' && v.charAt(0) !== "'" ? "'" + v : v;
  });
  sheet.appendRow(values);
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { fn(); } finally { lock.releaseLock(); }
}

/* Run once from the editor: creates the tabs and approves permissions. */
function surveySetup() {
  Object.keys(SHEET_HEADERS).forEach(sheet_);
  tokenSecret_();
  // First run only: add an admin so someone can sign in to /admin/login.
  if (readUsers_().length === 0) {
    var pass = Utilities.getUuid().slice(0, 8);
    appendByHeader_(sheet_(USERS_SHEET), { id: 'ADMIN1', username: 'admin', password: pass, name: 'Admin', role: 'admin', active: 'yes' });
    Logger.log('Admin account created. Username: admin  Password: ' + pass);
  }
}

/* Run from the editor to copy users (with passwords and roles) from the wheel
   app's sheet. Safe to run again: usernames already here are skipped. */
var WHEEL_SHEET_ID = '1c79mDNHJStKA6IJIF0-VO50vnMxeszSKT4R9JIQltAU';

function importWheelUsers() {
  var src = SpreadsheetApp.openById(WHEEL_SHEET_ID).getSheetByName('Users');
  if (!src) throw new Error('Users tab not found in the wheel app sheet.');
  var values = src.getDataRange().getValues();
  var head = values[0].map(function (h) { return String(h).trim().toLowerCase(); });
  var at = function (row, name) { var i = head.indexOf(name); return i > -1 ? String(row[i]).trim() : ''; };

  var target = sheet_(USERS_SHEET);
  var have = {}, ids = {};
  readUsers_().forEach(function (u) { have[u.username.toLowerCase()] = true; ids[u.id] = true; });

  var added = 0, skipped = 0;
  withLock_(function () {
    for (var r = 1; r < values.length; r++) {
      var username = at(values[r], 'username');
      if (!username) continue;
      if (have[username.toLowerCase()]) { skipped++; continue; }
      var id = at(values[r], 'id') || username;
      if (ids[id]) id = id + '-' + r;
      var role = at(values[r], 'role').toLowerCase();
      appendByHeader_(target, {
        id: id, username: username, password: at(values[r], 'password'),
        name: at(values[r], 'name') || username,
        role: role.indexOf('admin') > -1 ? 'admin' : role.indexOf('manager') > -1 ? 'manager' : '',
        active: 'yes'
      });
      have[username.toLowerCase()] = true; ids[id] = true; added++;
    }
  });
  Logger.log('Imported ' + added + ' users. Skipped ' + skipped + ' already here.');
}

/* Adds a Survey menu to the sheet, so setup can be run without the editor. */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('Survey')
    .addItem('Run setup', 'surveySetupFromMenu')
    .addToUi();
}

function surveySetupFromMenu() {
  surveySetup();
  SpreadsheetApp.getUi().alert('Setup done. Surveys, Presence, Logins, Track, Flags, Outlets and Notifications tabs are ready.');
}

/* ================= MELA sign-in ================= */
// MELA, the one-in-all app, signs a person in once and opens this app with a
// ticket. The ticket names the person's username in this app, is signed with
// MELA_KEY (Project settings > Script properties, same value as in MELA), and
// works once, within two minutes of being made.

var MELA_APP_ID = 'ba';

function melaPad_(s) {
  s = String(s);
  while (s.length % 4) s += '=';
  return s;
}

// Returns the username the ticket is for, or throws with a message for the person.
function melaTicketUser_(ticket) {
  var key = PropertiesService.getScriptProperties().getProperty('MELA_KEY');
  if (!key) throw new Error('MELA sign-in is not switched on for this app yet. Ask your admin to add MELA_KEY.');
  var parts = String(ticket || '').split('.');
  if (parts.length !== 2) throw new Error('MELA sign-in link is not valid. Open the app from MELA again.');
  var want = Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(parts[0], key)).replace(/=+$/, '');
  if (want !== parts[1]) throw new Error('MELA sign-in link is not valid. Open the app from MELA again.');
  var p;
  try { p = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(melaPad_(parts[0]))).getDataAsString()); } catch (e) { p = null; }
  if (!p || p.a !== MELA_APP_ID) throw new Error('MELA sign-in link is for another app.');
  if (!(p.e > Date.now())) throw new Error('MELA sign-in link has expired. Open the app from MELA again.');
  var cache = CacheService.getScriptCache();
  if (cache.get('mela_' + p.n)) throw new Error('MELA sign-in link was already used. Open the app from MELA again.');
  cache.put('mela_' + p.n, '1', 600);
  return String(p.u || '').trim().toLowerCase();
}

// Same as surveyLogin_ without the password: MELA has already checked it.
function surveyMelaSession_(body) {
  var username;
  try { username = melaTicketUser_(body.ticket); } catch (err) { return { ok: false, message: err.message }; }
  var users = readUsers_();
  var u = null;
  for (var i = 0; i < users.length; i++) {
    if (users[i].username.toLowerCase() === username) { u = users[i]; break; }
  }
  if (!u) return { ok: false, message: 'There is no account with the username "' + username + '" in this app. Ask your admin to check MELA.' };
  if (!u.active) return { ok: false, message: 'This account is blocked. Contact your admin.' };
  var loc = body.location || {};
  appendFast_(sheet_(LOGINS_SHEET), {
    date: now_(), baId: u.id, baName: u.name, role: u.role,
    lat: num_(loc.lat), lng: num_(loc.lng), accuracy: num_(loc.accuracy), device: ('MELA ' + String(body.device || '')).slice(0, 200)
  });
  if (u.role === 'ba' && loc.lat != null && loc.lng != null) {
    appendTrack_(u, loc, 'Signed in');
    tryLock_(3000, function () { upsertPresence_(u, { state: 'online', activity: 'Signed in', location: loc, device: body.device }); });
  }
  return { ok: true, user: { id: u.id, name: u.name, username: u.username, role: u.role, region: u.region || '', hasId: !!(u.idFront && u.idBack), token: makeToken_(u) } };
}
