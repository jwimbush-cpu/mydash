/* MyDash calendar and to-dos: Google (Calendar + Tasks) and Microsoft (Outlook + To Do).
   Sign-in happens in the browser on this device. Client IDs are typed in Settings, and tokens
   are kept in this device's storage. Nothing personal is in the public code. */
"use strict";

const CAL_KEY = "mydash.calendar.v1"; // { google: {token, exp}, microsoft: {token, exp, refresh} }
const calState = () => JSON.parse(localStorage.getItem(CAL_KEY) || "{}");
const saveCal = (s) => localStorage.setItem(CAL_KEY, JSON.stringify(s));
const REDIRECT = location.origin + location.pathname; // must match the app registration
let calEvents = [], calTasks = [];

// ---------- Google (Identity Services token client) ----------
const G_SCOPES = "https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/tasks.readonly";
function loadScript(src) {
  return new Promise((ok, fail) => {
    if (document.querySelector(`script[src="${src}"]`)) return ok();
    const s = Object.assign(document.createElement("script"), { src, async: true, onload: ok, onerror: () => fail(new Error("couldn't load sign-in")) });
    document.head.append(s);
  });
}
async function connectGoogle() {
  if (!settings.googleClientId) { openSettings(); $("#googleClientId").focus(); return; }
  await loadScript("https://accounts.google.com/gsi/client");
  google.accounts.oauth2.initTokenClient({
    client_id: settings.googleClientId,
    scope: G_SCOPES,
    callback: (r) => {
      if (r.error) return calMessage(`Google sign-in failed: ${r.error}`);
      const s = calState(); s.google = { token: r.access_token, exp: Date.now() + (r.expires_in - 60) * 1000 }; saveCal(s);
      loadCalendar();
    },
  }).requestAccessToken({ prompt: calState().google ? "" : "consent" });
}

// ---------- Microsoft (authorization code + PKCE, no library) ----------
const MS_AUTH = "https://login.microsoftonline.com/common/oauth2/v2.0";
const MS_SCOPES = "openid offline_access Calendars.Read Tasks.Read";
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function connectMicrosoft() {
  if (!settings.msClientId) { openSettings(); $("#msClientId").focus(); return; }
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  const state = b64url(crypto.getRandomValues(new Uint8Array(12)));
  sessionStorage.setItem("mydash.ms.pkce", JSON.stringify({ verifier, state }));
  location.href = `${MS_AUTH}/authorize?` + new URLSearchParams({
    client_id: settings.msClientId, response_type: "code", redirect_uri: REDIRECT, response_mode: "query",
    scope: MS_SCOPES, code_challenge: challenge, code_challenge_method: "S256", state, prompt: "select_account",
  });
}
async function msToken(params) {
  const r = await fetch(`${MS_AUTH}/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: settings.msClientId, redirect_uri: REDIRECT, scope: MS_SCOPES, ...params }) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error_description?.split("\n")[0] || j.error || `HTTP ${r.status}`);
  const s = calState();
  s.microsoft = { token: j.access_token, exp: Date.now() + (j.expires_in - 60) * 1000, refresh: j.refresh_token || s.microsoft?.refresh };
  saveCal(s);
}
async function finishMicrosoftSignIn() {
  const q = new URLSearchParams(location.search);
  if (!q.has("code") && !q.has("error")) return;
  const saved = JSON.parse(sessionStorage.getItem("mydash.ms.pkce") || "null");
  history.replaceState(null, "", REDIRECT + "#calendar"); // drop the code from the address bar
  showPage("calendar");
  sessionStorage.removeItem("mydash.ms.pkce");
  if (q.has("error")) return calMessage(`Microsoft sign-in failed: ${q.get("error_description") || q.get("error")}`);
  if (!saved || saved.state !== q.get("state")) return calMessage("Microsoft sign-in didn't match. Please try again.");
  try { await msToken({ grant_type: "authorization_code", code: q.get("code"), code_verifier: saved.verifier }); }
  catch (e) { calMessage(`Microsoft sign-in failed: ${e.message}`); }
}
async function msAccess() {
  const m = calState().microsoft;
  if (!m) return null;
  if (Date.now() < m.exp) return m.token;
  if (!m.refresh) return null;
  try { await msToken({ grant_type: "refresh_token", refresh_token: m.refresh }); return calState().microsoft.token; }
  catch { return null; }
}

// ---------- Loading ----------
const dayStart = (d = new Date()) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
async function api(url, token, headers = {}) {
  const r = await fetch(url, { headers: { authorization: `Bearer ${token}`, ...headers } });
  if (r.status === 401) throw Object.assign(new Error("signed out"), { auth: true });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
async function loadGoogle(from, to) {
  const g = calState().google;
  if (!g) return { connected: false };
  if (Date.now() > g.exp) return { connected: true, expired: true };
  const ev = await api(`https://www.googleapis.com/calendar/v3/calendars/primary/events?${new URLSearchParams({ timeMin: from.toISOString(), timeMax: to.toISOString(), singleEvents: "true", orderBy: "startTime", maxResults: "25" })}`, g.token);
  const events = (ev.items || []).map((e) => ({ title: e.summary || "(no title)", start: e.start.dateTime || e.start.date, end: e.end?.dateTime || e.end?.date, allDay: !e.start.dateTime, where: e.location || "", link: e.htmlLink, src: "Google" }));
  const lists = await api("https://tasks.googleapis.com/tasks/v1/users/@me/lists?maxResults=10", g.token);
  const tasks = [];
  for (const l of (lists.items || []).slice(0, 5)) {
    const t = await api(`https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(l.id)}/tasks?showCompleted=false&maxResults=30`, g.token);
    for (const x of t.items || []) if (x.title) tasks.push({ title: x.title, due: x.due || "", list: l.title, src: "Google Tasks" });
  }
  return { connected: true, events, tasks };
}
async function loadMicrosoft(from, to) {
  if (!calState().microsoft) return { connected: false };
  const token = await msAccess();
  if (!token) return { connected: true, expired: true };
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const ev = await api(`https://graph.microsoft.com/v1.0/me/calendarview?${new URLSearchParams({ startDateTime: from.toISOString(), endDateTime: to.toISOString(), $orderby: "start/dateTime", $top: "25", $select: "subject,start,end,isAllDay,location,webLink" })}`, token, { Prefer: `outlook.timezone="${tz}"` });
  const events = (ev.value || []).map((e) => ({ title: e.subject || "(no title)", start: e.start.dateTime, end: e.end.dateTime, allDay: e.isAllDay, where: e.location?.displayName || "", link: e.webLink, src: "Outlook" }));
  const lists = await api("https://graph.microsoft.com/v1.0/me/todo/lists", token);
  const tasks = [];
  for (const l of (lists.value || []).slice(0, 5)) {
    const t = await api(`https://graph.microsoft.com/v1.0/me/todo/lists/${encodeURIComponent(l.id)}/tasks?$filter=status ne 'completed'&$top=30`, token);
    for (const x of t.value || []) tasks.push({ title: x.title, due: x.dueDateTime?.dateTime || "", list: l.displayName, src: "Microsoft To Do" });
  }
  return { connected: true, events, tasks };
}

function calMessage(text) { const el = $("#calMsg"); el.textContent = text; el.hidden = !text; }
async function loadCalendar() {
  const from = dayStart(), to = new Date(from.getTime() + 2 * 864e5); // today and tomorrow
  const [g, m] = await Promise.all([
    loadGoogle(from, to).catch((e) => ({ connected: true, expired: !!e.auth, error: e.auth ? "" : e.message })),
    loadMicrosoft(from, to).catch((e) => ({ connected: true, expired: !!e.auth, error: e.auth ? "" : e.message })),
  ]);
  calEvents = [...(g.events || []), ...(m.events || [])].sort((a, b) => new Date(a.start) - new Date(b.start));
  calTasks = [...(g.tasks || []), ...(m.tasks || [])].sort((a, b) => (a.due || "9") < (b.due || "9") ? -1 : 1);
  renderCalendar(g, m);
  if (typeof renderBrief === "function") renderBrief();
}
function renderCalendar(g, m) {
  const btn = (who, st, fn) => `<button class="btn${st.connected && !st.expired ? "" : " primary"}" data-cal="${fn}">${
    !st.connected ? `Connect ${who}` : st.expired ? `Reconnect ${who}` : `${who} connected ✓`}</button>`;
  $("#calButtons").innerHTML = btn("Google", g, "google") + btn("Outlook", m, "microsoft") +
    (g.connected || m.connected ? `<button class="btn small" data-cal="signout">Sign out</button>` : "");
  const errs = [g.error && `Google: ${g.error}`, m.error && `Outlook: ${m.error}`].filter(Boolean).join(" · ");
  if (errs) calMessage(errs);
  const fmtT = (e) => e.allDay ? "All day" : new Date(e.start).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const today = dayStart().getTime();
  const group = (offset) => calEvents.filter((e) => dayStart(new Date(e.allDay ? e.start + "T00:00" : e.start)).getTime() === today + offset * 864e5);
  const evHtml = (list) => list.length ? list.map((e) => `<li><span class="t">${fmtT(e)}</span><div><a href="${esc(safeUrl(e.link))}" target="_blank" rel="noopener">${esc(e.title)}</a>${e.where ? `<div class="meta">${esc(e.where)}</div>` : ""}</div></li>`).join("") : `<li class="muted">Nothing scheduled.</li>`;
  const any = g.connected || m.connected;
  $("#calBody").innerHTML = !any ? `<p class="muted">Connect Google or Outlook to see today's events and to-dos. You sign in on this device, and nothing goes to the app's public code. First-time setup steps are in the guide linked below.</p>` : `
    <h3 class="sub">Today</h3><ul class="events">${evHtml(group(0))}</ul>
    <h3 class="sub">Tomorrow</h3><ul class="events">${evHtml(group(1))}</ul>
    <h3 class="sub">To-dos</h3><ul class="todos">${calTasks.length ? calTasks.slice(0, 15).map((t) => `<li>☐ ${esc(t.title)}${t.due ? ` <span class="meta">due ${new Date(t.due).toLocaleDateString([], { month: "short", day: "numeric", timeZone: t.src === "Google Tasks" ? "UTC" : undefined })}</span>` : ""} <span class="meta">· ${esc(t.list)}</span></li>`).join("") : `<li class="muted">No open to-dos.</li>`}</ul>`;
}
// Next event line for the morning brief.
function nextEventLine() {
  const now = Date.now();
  const next = calEvents.find((e) => !e.allDay && new Date(e.start).getTime() > now && dayStart(new Date(e.start)).getTime() === dayStart().getTime());
  const left = calTasks.length;
  if (!next && !left && !calEvents.length) return "";
  return `📅 ${next ? `Next: <b>${esc(next.title)}</b> at ${new Date(next.start).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : "No more events today"}${left ? `, ${left} open to-do${left === 1 ? "" : "s"}` : ""}. <a href="#calendar">See your day</a>`;
}

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-cal]");
  if (!b) return;
  const what = b.dataset.cal;
  if (what === "google") connectGoogle().catch((err) => calMessage(err.message));
  if (what === "microsoft") connectMicrosoft();
  if (what === "signout") {
    const g = calState().google;
    if (g && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(g.token, () => {});
    localStorage.removeItem(CAL_KEY); calEvents = []; calTasks = []; calMessage(""); loadCalendar();
  }
});
finishMicrosoftSignIn().finally(loadCalendar);
setInterval(() => { if (!document.hidden) loadCalendar(); }, 15 * 60 * 1000);
