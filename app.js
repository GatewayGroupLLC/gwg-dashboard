(function () {
  "use strict";
  const CFG = window.GWG_CONFIG || {};
  const SNAPS = (window.GWG_SNAPSHOTS || []).slice().sort((a, b) => a.date.localeCompare(b.date));
  const TH = CFG.stall_threshold_days || 7;
  const PARTNERS = CFG.partners || { LM: "Lance", RDR: "Roy" };
  const PCODES = Object.keys(PARTNERS);
  const SHELF = CFG.shelf || { pattern: "unassign", codes: {} };
  const shelfRe = new RegExp(SHELF.pattern || "unassign", "i");
  const urgentRe = new RegExp(CFG.urgent_pattern || "unassign|unprocess|no current", "i");
  let VIEW = CFG.default_partner || PCODES[0];
  try { const h = (location.hash || "").replace("#", "").toUpperCase(); if (h === "ALL" || PCODES.includes(h)) VIEW = h; } catch (e) {}
  const isMe = c => VIEW === "ALL" ? PCODES.includes(c) : c === VIEW;
  const meName = () => VIEW === "ALL" ? "partners" : "you";
  const NAMES = CFG.staff_names || {};
  const neverRe = CFG.never_recurring_pattern ? new RegExp(CFG.never_recurring_pattern, "i") : null;
  const PQ = CFG.payroll_queues || {};
  const PARKC = (CFG.parked || {}).codes || {};
  const PARKD = {}; for (const e of (window.GWG_PARKED || [])) PARKD[e.job + "||" + e.client] = e;
  const payRe = new RegExp(CFG.payroll_pattern || "payroll processing", "i");
  // "2026 - Payroll Processing Month 10" -> "2026-10-31"
  const payMonthEnd = proj => {
    const m = /(\d{4})\s*-.*payroll processing\s+month\s+(\d{1,2})/i.exec(proj || "");
    if (!m) return null;
    const y = +m[1], mo = +m[2];
    if (mo < 1 || mo > 12) return null;
    const d = new Date(Date.UTC(y, mo, 0));
    return d.toISOString().slice(0, 10);
  };
  const isPayroll = p => payRe.test(p.project) || !!PQ[p.staff];
  const queueLabel = c => PQ[c] ? `${c} - ${name(PQ[c])}` : c;
  const rules = (CFG.recurring_rules || []).map(r => ({ cat: r.category, re: new RegExp(r.pattern, "i") }));

  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const key = p => p.project + "||" + p.contact;
  const name = c => NAMES[c] || c || "No staff";
  const first = c => (NAMES[c] && NAMES[c] !== c) ? NAMES[c].split(" ")[0] : (c || "No staff");
  const initials = c => {
    const n = NAMES[c];
    if (n && n !== c) return n.split(" ").map(w => w[0]).join("").slice(0, 2).toUpperCase();
    return (c || "—").slice(0, 2);
  };
  const fmtD = iso => {
    if (!iso) return "—";
    const [y, m, d] = iso.split("-").map(Number);
    return `${m}/${d}/${String(y).slice(2)}`;
  };
  const longD = iso => {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  };
  const dayDiff = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

  // ---------- enrichment ----------
  function classify(p) {
    const ov = (CFG.overrides || {})[key(p)];
    if (ov === "recurring") return { recurring: true, cat: "Recurring" };
    if (ov === "non-recurring") return { recurring: false, cat: subCat(p) };
    if (neverRe && neverRe.test(p.project)) return { recurring: false, cat: subCat(p) };
    for (const r of rules) if (r.re.test(p.project)) return { recurring: true, cat: r.cat };
    return { recurring: false, cat: subCat(p) };
  }
  function subCat(p) {
    const s = p.project;
    if (/special project/i.test(s)) return "Special project";
    if (/1040|1120|1065|990|1041|706|709/i.test(s)) return "Tax return";
    if (/property tax/i.test(s)) return "Property tax";
    return "Other";
  }
  function owner(p) {
    if (/^P[A-Z]$/.test(p.staff) && p.mgr) return p.mgr; // payroll queue -> manager
    return p.staff || "";
  }
  function shelfOf(p) {
    const code = p.staff || "";
    if ((SHELF.codes || {})[code]) return SHELF.codes[code] === "mgr" ? (PCODES.includes(p.mgr) ? p.mgr : "?") : SHELF.codes[code];
    const src = srcInfo(p);
    if (src && src.shelf && src.owner) return src.owner;
    if (shelfRe.test(code)) { const m = code.match(/(RDR|LM|[A-Z]{2,4})\s*$/); return m ? m[1] : "?"; }
    return null;
  }
  let SRC = {};
  const srcInfo = p => SRC[p.src] || null;
  // client -> partner learned from any job whose Proj Mgr is a partner
  const CLIENT_PARTNER = (() => {
    const tally = {};
    for (const sn of (window.GWG_SNAPSHOTS || [])) for (const p of sn.projects) if (PCODES.includes(p.mgr)) {
      const t = tally[p.contact] = tally[p.contact] || {}; t[p.mgr] = (t[p.mgr] || 0) + 1;
    }
    const out = {};
    for (const [c, t] of Object.entries(tally)) out[c] = Object.entries(t).sort((a, b) => b[1] - a[1])[0][0];
    return out;
  })();
  function partnerOf(p, shelf) {
    if (PCODES.includes(p.mgr)) return p.mgr;
    const cfgp = (CFG.client_partners || {})[p.contact];
    if (cfgp && PCODES.includes(cfgp)) return cfgp;
    const bk = (CFG.client_book || {})[p.contact];
    if (bk && PCODES.includes(bk)) return bk;
    if (shelf && PCODES.includes(shelf)) return shelf;
    const src = srcInfo(p);
    if (src && PCODES.includes(src.owner)) return src.owner;
    if (CLIENT_PARTNER[p.contact]) return CLIENT_PARTNER[p.contact];
    const cp = (CFG.client_partners || {})[p.contact];
    if (cp && PCODES.includes(cp)) return cp;
    return "?";
  }
  function enrich(snap) {
    const d = snap.date;
    SRC = {};
    for (const x of (snap.sources || [])) SRC[x.file] = x;
    return snap.projects.map(p => {
      const c = classify(p);
      const done = /^complete/i.test(p.status || "");
      const noStatus = !p.status;
      let stag = noStatus ? (p.days_in_office ?? 0) : (p.days_with_staff ?? (p.status_date ? dayDiff(p.status_date, d) : 0));
      if (PARKC[p.staff]) { // parked on a fake "Stalled jobs" staff: not stalled, not urgent
        const done = /^complete/i.test(p.status || "");
        return Object.assign({}, p, { key: key(p), payroll: false, recurring: c.recurring, cat: c.cat, done, noStatus: !p.status, stag: p.days_with_staff ?? 0, owner: "",
          shelf: null, parked: p.staff, park: PARKD[key(p)] || null, partner: PCODES.includes(PARKC[p.staff]) ? PARKC[p.staff] : partnerOf(p, null), urgent: false, reasons: [], nopm: false, flagged: false, review: false, mine: false });
      }
      const shelf0 = shelfOf(p);
      const o = shelf0 ? "" : owner(p);
      const partner = partnerOf(p, shelf0);
      const shelf = shelf0 === "?" && PCODES.includes(partner) ? partner : shelf0; // "U-" with a non-partner Proj Mgr -> client's partner
      const reasons = [];
      if (!done) {
        if (shelf) reasons.push("On work shelf");
        else if (!p.staff) reasons.push("No staff assigned");
        if (noStatus) reasons.push("No current status");
        const txt = [p.status, p.staff, p.location].join(" ");
        if (!shelf && /unassign/i.test(txt) && !reasons.includes("No staff assigned")) reasons.push("Unassigned");
        if (/unprocess/i.test(txt)) reasons.push("Unprocessed");
      }
      const payroll = isPayroll(p);
      if (payroll) reasons.length = 0; // payroll processing: tracked on its own tab, never flagged
      const urgent = reasons.length > 0;
      if (urgent && (shelf || noStatus || !p.staff)) stag = p.days_in_office ?? stag;
      return Object.assign({}, p, {
        key: key(p), payroll, recurring: c.recurring || payroll, cat: payroll ? "Payroll processing" : c.cat, done, noStatus, stag, owner: o,
        shelf, partner, urgent, reasons,
        nopm: !done && !payroll && !PCODES.includes(p.mgr),
        flagged: !urgent && !c.recurring && !done && stag >= TH,
        review: !done && !urgent && isMe(o) && /review/i.test(p.status || ""),
        mine: !done && !urgent && !payroll && isMe(o),
      });
    });
  }

  // ---------- diff ----------
  function diff(cur, prev) {
    if (!prev) return null;
    const pm = new Map(prev.map(p => [p.key, p]));
    const cm = new Map(cur.map(p => [p.key, p]));
    const out = { handoff: [], billed: [], toBill: [], toMe: [], moved: [], added: [], gone: [] };
    for (const p of cur) {
      const q = pm.get(p.key);
      if (!q) { if (p.done) out.toBill.push({ p, q: null }); else out.added.push({ p }); continue; }
      const nz = x => JSON.stringify(x.notes || []);
      const changed = q.status !== p.status || q.owner !== p.owner || q.status_date !== p.status_date || nz(q) !== nz(p);
      if (p.done && !q.done) out.toBill.push({ p, q });
      else if (p.handoff && !q.handoff) out.handoff.push({ p, q });
      else if (isMe(p.owner) && !isMe(q.owner) && !p.done) out.toMe.push({ p, q });
      else if (changed) out.moved.push({ p, q });
    }
    for (const q of prev) if (!cm.has(q.key)) out.gone.push({ p: q });
    return out;
  }
  function diffAt(i) {
    if (i <= 0) return null;
    const d = diff(ENR[i].rows, ENR[i - 1].rows);
    const owners = srcOwners(ENR[i]);
    const stay = [];
    for (const x of d.gone) {
      if (owners.has(srcOwner(ENR[i - 1], x.p))) d.billed.push({ p: x.p, q: x.p, dropped: true });
      else stay.push(x);
    }
    d.gone = stay;
    return d;
  }

  // history for drawer + billed log
  let ENR = [];
  const isoMinus = (iso, n) => { const t = new Date(Date.parse(iso) - n * 864e5); return t.toISOString().slice(0, 10); };
  const rebuild = () => {
    ENR = SNAPS.map(s => ({ date: s.date, snap: s, allRows: enrich(s) }));
    // Project age: keep the earliest start date ever seen for each project (reports reset days per assignment)
    const START = {};
    for (const e of ENR) for (const r of e.allRows) {
      const c = [e.date, r.received, r.status_date];
      if (r.days_in_office != null) c.push(isoMinus(e.date, r.days_in_office));
      if (r.days_with_staff != null && r.status_date) c.push(isoMinus(e.date, r.days_with_staff));
      for (const n of r.notes || []) if (n.date) c.push(n.date);
      const m = c.filter(Boolean).sort()[0];
      START[r.key] = START[r.key] && START[r.key] < m ? START[r.key] : m;
      r.start = START[r.key];
      r.age = Math.max(0, dayDiff(r.start, e.date));
      if (r.urgent && (r.noStatus || !r.staff)) r.stag = r.age;
    }
    // Missed handoff: the job now has no current assignment, but an earlier report showed it with a
    // staff member on a task. That person finished their task without creating the next assignment.
    const LAST = {};
    for (const e of ENR) {
      for (const r of e.allRows) {
        const prev = LAST[r.key];
        if (r.payroll) {
          // Payroll: the month's assignment should be marked Complete and sent to Reagan after the last payroll.
          // Still on the same assignment after month end = missed handoff by the staff who runs it.
          const end = payMonthEnd(r.project);
          if (!r.done && end && e.date > end) {
            const mo = new Date(end + "T12:00:00").toLocaleDateString("en-US", { month: "long" });
            r.handoff = { by: r.owner || r.staff, status: `${mo} payroll not sent to Reagan`, last: end, payroll: true };
            r.urgent = true;
            r.reasons = [`Handoff missed · ${first(r.handoff.by)} did not complete ${mo} payroll and assign to Reagan`];
            r.stag = dayDiff(end, e.date);
          }
          continue;
        }
        if (!r.done && (r.noStatus || !r.staff) && prev) {
          r.handoff = prev;
          r.urgent = true; r.flagged = false; r.mine = false; r.review = false;
          r.reasons = [`Handoff missed · ${first(prev.by)} finished “${prev.status}”`].concat(r.reasons.filter(x => x !== "No current status" && x !== "No staff assigned"));
          r.stag = Math.max(0, dayDiff(prev.last, e.date));
        }
        if (r.status && r.staff && !r.shelf && !r.done) LAST[r.key] = { by: r.owner || r.staff, staff: r.staff, status: r.status, last: e.date, since: r.status_date };
        else if (r.done) delete LAST[r.key];
      }
    }
    ENR.forEach(e => { e.rows = e.allRows.filter(inView); });
  };
  const inView = r => VIEW === "ALL" || r.partner === VIEW || r.partner === "?";
  function history(k, uptoIdx) {
    const h = []; let last = null;
    for (let i = 0; i <= uptoIdx; i++) {
      const r = ENR[i].rows.find(x => x.key === k);
      const sig = r ? [r.status, r.owner, r.status_date].join("|") : "(not on report)";
      if (sig !== last) { h.push({ date: ENR[i].date, r }); last = sig; }
    }
    return h;
  }
  // "Complete" assignment (with Reagan) = to be billed. Billed = Reagan closed the project, so it dropped off the report.
  // Kept on the Billed list for BILLED_KEEP days, then removed automatically.
  const BILLED_KEEP = CFG.billed_keep_days || 7;
  const srcOwners = e => new Set((e.snap.sources || []).map(x => x.owner));
  const srcOwner = (e, r) => ((e.snap.sources || []).find(x => x.file === r.src) || {}).owner;
  function billedLog(uptoIdx) {
    const log = new Map();
    for (let i = 0; i <= uptoIdx; i++) {
      const e = ENR[i], cur = new Map(e.rows.map(r => [r.key, r]));
      for (const r of e.rows) {
        log.delete(r.key); // still (or back) on the report = not billed
      }
      if (i > 0) {
        const p = ENR[i - 1], owners = srcOwners(e);
        for (const q of p.rows) {
          if (cur.has(q.key) || log.has(q.key)) continue;
          if (!owners.has(srcOwner(p, q))) continue; // that report wasn't uploaded this day; can't tell
          log.set(q.key, { r: q, on: e.date, how: q.done ? "Closed after Complete" : "Closed (skipped Complete step)" });
        }
      }
    }
    const today = ENR[uptoIdx].date;
    return [...log.values()].map(x => Object.assign(x, { ago: dayDiff(x.on, today), left: BILLED_KEEP - dayDiff(x.on, today) }))
      .filter(x => x.ago <= BILLED_KEEP);
  }
  const isToBill = r => r.done; // "Complete" assignment = with Reagan to bill
  const AB = CFG.awaiting_billing || {};
  const isAwaiting = r => (AB.codes || []).includes(r.staff) || new RegExp(AB.pattern || "await", "i").test(r.staff || "");

  // ---------- age bands + weekly flow ----------
  const BANDS = [[`${TH}–13`, r => r.stag < 14], ["14–29", r => r.stag >= 14 && r.stag < 30], ["30+", r => r.stag >= 30]];
  const bandOf = r => r.stag >= 30 ? "30+" : r.stag >= 14 ? "14–29" : `${TH}–13`;
  const bandCls = { "30+": "b-red", "14–29": "b-orange" };
  const bandBadge = r => `<span class="b ${bandCls[bandOf(r)] || "b-gray"}">${bandOf(r)}d</span>`;
  // In = new non-payroll jobs that showed up; Out = jobs marked Complete (sent to Reagan) or closed off the report.
  // Per staff: In = landed on their desk (new or handed to them); Out = left their desk (handed on, Complete or closed).
  function flowWindow(i, days, all) {
    const end = ENR[i].date, res = { in: 0, out: 0, staff: {}, pairs: 0, from: null };
    const st = code => (res.staff[code] = res.staff[code] || { in: 0, out: 0 });
    const rowsOf = e => (all ? e.allRows : e.rows).filter(r => !r.payroll);
    for (let j = i; j >= 1; j--) {
      if (dayDiff(ENR[j].date, end) >= days) break;
      const A = new Map(rowsOf(ENR[j - 1]).map(r => [r.key, r])), B = new Map(rowsOf(ENR[j]).map(r => [r.key, r]));
      res.pairs++; res.from = ENR[j - 1].date;
      for (const [k, b] of B) {
        const a = A.get(k);
        if (!a) { if (!b.done) { res.in++; if (b.owner) st(b.owner).in++; } continue; }
        if (!a.done && b.done) { res.out++; if (a.owner) st(a.owner).out++; continue; }
        if (!a.done && !b.done && a.owner !== b.owner) { if (a.owner) st(a.owner).out++; if (b.owner) st(b.owner).in++; }
      }
      for (const [k, a] of A) if (!B.has(k) && !a.done) { res.out++; if (a.owner) st(a.owner).out++; }
    }
    return res;
  }
  function weeklyFlow(i, weeks) {
    const out = [];
    for (let w = 0; w < weeks; w++) {
      const target = isoMinus(ENR[i].date, 7 * w);
      let k = -1; for (let j = i; j >= 0; j--) if (ENR[j].date <= target) { k = j; break; }
      if (k < 1 || (out.length && out[out.length - 1].k === k)) break;
      const f = flowWindow(k, 7, false);
      if (!f.pairs) break;
      out.push({ k, end: ENR[k].date, from: f.from, in: f.in, out: f.out, open: ENR[k].rows.filter(r => !r.done && !r.payroll).length });
    }
    return out;
  }
  const signed = n => n > 0 ? `+${n}` : String(n);

  // ---------- state ----------
  rebuild();
  const state = { idx: ENR.length - 1, tab: "rundown", all: { q: "", type: "open", staff: "" }, sorts: {}, expanded: {} };

  // ---------- render helpers ----------
  const daysCls = r => !r.recurring && !r.done ? (r.stag >= 30 ? "red" : r.stag >= 14 ? "orange" : r.stag >= TH ? "amber" : "calm") : "calm";
  const daysHtml = r => r.done ? `<span class="days calm">—</span>` : `<span class="days ${daysCls(r)}">${r.stag}d</span>`;
  const who = c => `<span class="who"><span class="av">${esc(initials(c))}</span>${esc(first(c))}</span>`;
  function statusBadge(r) {
    if (r.done) return `<span class="b b-green">Complete · to be billed</span>`;
    if (r.urgent) return `<span class="b b-urgent">${esc(r.reasons.join(" · "))}</span>`;
    if (r.noStatus) return `<span class="b b-orange">No status</span>`;
    if (/review/i.test(r.status)) return `<span class="b b-blue">${esc(r.status)}</span>`;
    if (/missing/i.test(r.status)) return `<span class="b b-amber">${esc(r.status)}</span>`;
    return `<span class="b b-gray">${esc(r.status)}</span>`;
  }
  const typeBadge = r => r.recurring ? `<span class="b b-gray">${esc(r.cat)}</span>` : `<span class="b b-accent">${esc(r.cat)}</span>`;
  const flagBadge = r => r.flagged ? `<span class="b b-red" title="Non-recurring, no movement ${TH}+ days">Stalled</span>` : "";
  const ageHtml = r => `<span class="days calm">${r.age}d</span>`;
  const noteTxt = n => [n.text, (n.date || n.by) ? `(${[fmtD(n.date) === "—" ? "" : fmtD(n.date), n.by].filter(Boolean).join(" · ")})` : ""].filter(Boolean).join(" ");
  const notesHtml = r => (r.notes || []).length ? `<div class="note"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M4 4h16v12H8l-4 4z"/></svg><span>${(r.notes).map(n => esc(noteTxt(n))).join(" / ")}</span></div>` : "";
  const ptag = r => VIEW === "ALL" ? ` <span class="ptag p-${esc(r.partner === "?" ? "x" : r.partner)}">${esc(PARTNERS[r.partner] || "Unattributed")}</span>` : "";
  const jobCell = r => `<div class="job">${esc(r.contact)}${ptag(r)}</div><div class="job-sub">${esc(r.project)}</div>${notesHtml(r)}`;

  // Sortable table. tid = id for remembering sort; def = default sort. Click a header to sort, click again to flip.
  function table(rows, cols, tid, def) {
    if (!rows.length) return "";
    let st = null;
    if (tid) {
      st = state.sorts[tid] = state.sorts[tid] || Object.assign({ sort: "stag", dir: -1 }, def || {});
      const col = cols.find(c => c.sort === st.sort);
      rows = sortRows(rows, st, col && col.sv);
    }
    const head = cols.map(c => {
      const s = c.sort && st ? ` class="sort${c.n ? " n" : ""}${st.sort === c.sort ? " on" : ""}" data-sort="${c.sort}" data-sk="${esc(tid)}" data-num="${c.n ? 1 : ""}" title="Sort by ${esc(c.h.replace(/<[^>]+>/g, "")) || "this column"}"` : (c.n ? ` class="n"` : "");
      const arr = st && c.sort ? `<span class="arr">${st.sort === c.sort ? (st.dir < 0 ? "↓" : "↑") : "↕"}</span>` : "";
      return `<th${s}>${c.h}${arr}</th>`;
    }).join("");
    const body = rows.map(r => `<tr data-key="${esc(r.key)}">${cols.map(c => `<td class="${c.n ? "n" : ""}">${c.v(r)}</td>`).join("")}</tr>`).join("");
    return `<div class="tbl-wrap"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
  }
  function sortRows(rows, s, sv) {
    const get = sv || {
      stag: r => r.stag, client: r => r.contact.toLowerCase(), job: r => r.project.toLowerCase(),
      owner: r => (r.shelf ? "~shelf " + r.shelf : r.owner ? name(r.owner) : "~~").toLowerCase(), status: r => (r.status || "").toLowerCase(), age: r => r.age,
      since: r => r.status_date || r.received || "", type: r => (r.recurring ? "1" : "0") + r.cat.toLowerCase(),
    }[s.sort] || (r => r.stag);
    // tie-break by client name so equal values stay alphabetical
    return rows.slice().sort((a, b) => { const x = get(a), y = get(b); return ((x > y ? 1 : x < y ? -1 : 0) * s.dir) || a.contact.localeCompare(b.contact) || a.project.localeCompare(b.project); });
  }
  const COL = {
    job: { h: "Client / job", sort: "client", v: jobCell },
    owner: { h: "With", sort: "owner", v: r => r.parked ? `<span class="b b-gray">${esc(name(r.parked))}</span>` : r.shelf ? `<span class="b b-urgent">Shelf · ${esc(PARTNERS[r.shelf] || r.shelf)}</span>` : r.owner ? who(r.owner) : `<span class="b b-urgent">No staff</span>` },
    status: { h: "Status", sort: "status", v: r => statusBadge(r) },
    since: { h: "Since", sort: "since", v: r => `<span class="nowrap">${fmtD(r.status_date || r.received)}</span>` },
    stag: { h: "With staff", sort: "stag", n: true, v: daysHtml },
    due: { h: "In office", sort: "age", n: true, v: ageHtml },
    type: { h: "Type", sort: "type", v: r => typeBadge(r) + " " + flagBadge(r) },
  };

  function empty(title, msg) { return `<div class="empty"><strong>${esc(title)}</strong>${esc(msg)}</div>`; }

  // ---------- views ----------
  function ctx() {
    const cur = ENR[state.idx];
    const prev = state.idx > 0 ? ENR[state.idx - 1] : null;
    const rows = cur.rows;
    const open = rows.filter(r => !r.done && !r.payroll && !r.parked);
    return {
      cur, prev, rows, open, parked: rows.filter(r => r.parked && !r.done),
      flagged: open.filter(r => r.flagged),
      urgent: rows.filter(r => !r.done && r.urgent),
      shelf: open.filter(r => r.shelf),
      handoffs: rows.filter(r => !r.done && r.handoff),
      nopm: rows.filter(r => r.nopm),
      review: open.filter(r => r.review),
      mine: open.filter(r => r.mine),
      recurring: open.filter(r => r.recurring),
      done: rows.filter(r => r.done),
      payroll: rows.filter(r => r.payroll && !r.done),
      d: diffAt(state.idx),
      billedLog: billedLog(state.idx),
      toBill: rows.filter(isToBill),
    };
  }

  function renderKpis(c) {
    const moves = c.d ? c.d.handoff.length + c.d.billed.length + c.d.toBill.length + c.d.toMe.length + c.d.moved.length + c.d.added.length + c.d.gone.length : null;
    const k = [
      { tab: "shelf", cls: c.urgent.length ? "red" : "", dot: c.urgent.length ? "d-red" : "d-gray", l: "Needs assignment", v: c.urgent.length, n: c.urgent.length ? `${c.handoffs.length ? c.handoffs.length + " missed handoff · " : ""}${c.shelf.length} on shelf · ${c.urgent.length - c.shelf.length - c.handoffs.length} other` : "Nothing waiting" },
      { tab: "all", cls: "", dot: "d-gray", l: "Open jobs", v: c.open.length, n: `${c.recurring.length} recurring · ${c.open.length - c.recurring.length} non-recurring` },
      { tab: "stalled", cls: "red", dot: "d-red", l: `Stalled ${TH}+ days`, v: c.flagged.length, n: `${c.flagged.filter(r => r.stag >= 30).length} idle 30+ days` },
      { tab: "review", cls: "blue", dot: "d-blue", l: VIEW === "ALL" ? "Waiting on partners" : "Waiting on you", v: c.mine.length, n: `${c.review.length} in review status` },
      { tab: "rundown", cls: "", dot: "d-orange", l: c.prev ? `Moved since ${fmtD(c.prev.date)}` : "Moved since last", v: moves == null ? "—" : moves, n: c.prev ? (moves ? "status, owner or new" : "No movement") : "Baseline report" },
      { tab: "billed", cls: "green", dot: "d-green", l: `Billed · last ${BILLED_KEEP} days`, v: c.billedLog.length, n: `${c.toBill.length} to be billed · ${((window.GWG_BILLING || {}).ready || []).length} clients ready${c.d ? ` · ${c.d.billed.length} new` : ""}` },
    ];
    $("#kpis").innerHTML = k.map(x => `<button class="kpi ${x.cls}" data-goto="${x.tab}"><div class="kpi-lbl"><span class="dot ${x.dot}"></span>${esc(x.l)}</div><div class="kpi-val">${x.v}</div><div class="kpi-note">${esc(x.n)}</div></button>`).join("");
  }

  function feedItem(kind, p, q, dropped) {
    const label = { billed: ["b-green", "Billed"], toBill: ["b-blue", "To billing"], handoff: ["b-urgent", "Handoff missed"], toMe: ["b-blue", "To you"], moved: ["b-gray", "Moved"], added: ["b-accent", "New job"], gone: ["b-orange", "Left report"] }[kind];
    let what = "";
    if (kind === "added" && p.nopm) what = `No partner as project manager (${esc(p.mgr ? name(p.mgr) : "blank")}) · `; else what = "";
    if (kind === "added") what += p.parked ? `Parked on ${esc(name(p.parked))}` : p.shelf ? `Landed on ${esc(PARTNERS[p.shelf] || p.shelf)}'s work shelf` : `Opened with ${esc(first(p.owner))} · ${esc(p.status || "no status")}`;
    else if (kind === "billed") what = `Project closed and off the report${p.done ? "" : ` · skipped the Complete step, was ${esc(p.status || "no status")} with ${esc(first(p.owner))}`}`;
    else if (kind === "handoff" && p.handoff.payroll) what = `${esc(name(p.handoff.by))}: ${esc(p.handoff.status)} · month ended ${fmtD(p.handoff.last)} and the assignment is unchanged`;
    else if (kind === "handoff") what = `${esc(name(p.handoff.by))} finished “${esc(p.handoff.status)}” and did not assign the next task · now no current assignment`;
    else if (kind === "toBill") what = `Assignment marked Complete${q ? ` · ${esc(first(q.owner))}<span class="arrow">→</span>${esc(first(p.owner))}` : ""} · waiting to be billed`;
    else if (kind === "gone") what = `Was with ${esc(first(p.owner))} · ${esc(p.status || "no status")}`;
    else {
      const parts = [];
      const ol = x => x.parked ? name(x.parked) : x.shelf ? `${PARTNERS[x.shelf] || x.shelf}'s shelf` : first(x.owner);
      if (q.owner !== p.owner || q.shelf !== p.shelf) parts.push(`${esc(ol(q))}<span class="arrow">→</span>${esc(ol(p))}`);
      if (q.status !== p.status) parts.push(`${esc(q.status || "no status")}<span class="arrow">→</span>${esc(p.status || "no status")}`);
      if (JSON.stringify(q.notes || []) !== JSON.stringify(p.notes || []) && (p.notes || []).length) parts.push(`New note: “${esc(noteTxt(p.notes[p.notes.length - 1]))}”`);
      if (!parts.length) parts.push(`Status re-dated ${fmtD(q.status_date)}<span class="arrow">→</span>${fmtD(p.status_date)}`);
      what = parts.join(" · ");
    }
    return `<li data-key="${esc(p.key)}"><div><span class="b ${label[0]}">${label[1]}</span></div><div><div class="job">${esc(p.contact)} <span class="job-sub">· ${esc(p.project)}</span></div><div class="what">${what}</div></div></li>`;
  }

  function viewRundown(c) {
    let changes;
    if (!c.d) changes = empty("Baseline report", "Upload tomorrow's report to see what moved.");
    else {
      const d = c.d;
      const items = [
        ...d.handoff.map(x => feedItem("handoff", x.p, x.q)),
        ...d.billed.map(x => feedItem("billed", x.p, x.q, x.dropped)),
        ...d.toBill.map(x => feedItem("toBill", x.p, x.q)),
        ...d.toMe.map(x => feedItem("toMe", x.p, x.q)),
        ...d.moved.map(x => feedItem("moved", x.p, x.q)),
        ...d.added.map(x => feedItem("added", x.p)),
        ...d.gone.map(x => feedItem("gone", x.p)),
      ];
      const chips = `<div class="chips">${d.handoff.length ? `<span class="chip chip-urgent"><span class="dot d-white"></span><b>${d.handoff.length}</b> handoff missed</span>` : ""}
        <span class="chip"><span class="dot d-green"></span><b>${d.billed.length}</b> billed</span>
        <span class="chip"><span class="dot d-blue"></span><b>${d.toBill.length}</b> to billing</span>
        <span class="chip"><span class="dot d-blue"></span><b>${d.toMe.length}</b> came to you</span>
        <span class="chip"><span class="dot d-gray"></span><b>${d.moved.length}</b> moved</span>
        <span class="chip"><span class="dot d-orange"></span><b>${d.added.length}</b> new · <b>${d.gone.length}</b> left report</span></div>`;
      changes = chips + (items.length ? `<ul class="feed">${items.join("")}</ul>` : empty("No movement", `Every job matches the ${fmtD(c.prev.date)} report.`));
    }
    const topStalled = sortRows(c.flagged, { sort: "stag", dir: -1 }).slice(0, 8);
    const gap = c.prev ? Math.max(1, dayDiff(c.prev.date, c.cur.date)) : 1;
    const newly = c.flagged.filter(r => r.stag < TH + gap);
    const staffRows = staffSummary(c);
    const trendHtml = trend();
    const wk = weeklyFlow(state.idx, 8);
    const flowPanel = wk.length ? `<section class="panel"><div class="panel-h"><h2>In vs out</h2><span class="meta">Non-payroll jobs · weeks ending on report dates${dayDiff(wk[0].from, wk[0].end) < 7 ? ` · this week based on reports since ${fmtD(wk[0].from)}` : ""}</span></div>
      <div class="flow-now"><div><div class="l">Came in</div><div class="v">${wk[0].in}</div></div><div><div class="l">Went out</div><div class="v">${wk[0].out}</div></div><div><div class="l">Net</div><div class="v ${wk[0].in - wk[0].out > 0 ? "red" : "green"}">${signed(wk[0].in - wk[0].out)}</div></div><div><div class="l">Open now</div><div class="v">${wk[0].open}</div></div></div>
      ${wk.length > 1 ? `<div class="tbl-wrap"><table><thead><tr><th>Week ending</th><th class="n">In</th><th class="n">Out</th><th class="n">Net</th><th class="n">Open</th></tr></thead><tbody>${wk.map(x => `<tr><td>${fmtD(x.end)}</td><td class="n">${x.in}</td><td class="n">${x.out}</td><td class="n"><span class="days ${x.in - x.out > 0 ? "red" : "calm"}">${signed(x.in - x.out)}</span></td><td class="n">${x.open}</td></tr>`).join("")}</tbody></table></div>` : ""}
      <p class="job-sub" style="margin:8px 16px 12px">In = new jobs on the report. Out = marked Complete for Reagan or closed. A positive net means the pile is growing.</p></section>` : "";
    const pmNote = c.nopm.length ? `<section class="panel notice-pm" data-goto="shelf"><div class="panel-h"><h2><span class="dot d-orange"></span>${c.nopm.length} job${c.nopm.length > 1 ? "s" : ""} without you or Roy as project manager</h2><span class="meta">Fix the Proj Mgr in Office Tools · see Work shelf</span></div></section>` : "";
    return pmNote + `
      <div class="grid2">
        <div>
          <section class="panel"><div class="panel-h"><h2>What changed${c.prev ? ` since ${fmtD(c.prev.date)}` : ""}</h2><span class="meta">${longD(c.cur.date)}</span></div>${changes}</section>
          <section class="panel"><div class="panel-h"><h2>Newly stalled</h2><span class="meta">Hit ${TH} days with no movement ${c.prev ? `since ${fmtD(c.prev.date)}` : "today"}</span></div>
            ${newly.length ? table(newly, [COL.job, COL.owner, COL.status, COL.since, COL.stag, COL.due], "newly") : empty("Nothing newly stalled", `No non-recurring job crossed ${TH} days since the last report.`)}
          </section>
          <section class="panel"><div class="panel-h"><h2>Longest stalled</h2><span class="meta">Non-recurring, idle ${TH}+ days</span></div>
            ${topStalled.length ? table(topStalled, [COL.job, COL.owner, COL.status, COL.stag, COL.due], "top") : empty("Nothing stalled", "All non-recurring jobs moved recently.")}
            ${c.flagged.length > 8 ? `<button class="more" data-goto="stalled">View all ${c.flagged.length} stalled</button>` : ""}
          </section>
        </div>
        <div>
          ${parkedPanel(c)}
          ${flowPanel}
          <section class="panel"><div class="panel-h"><h2>Staff at a glance</h2><span class="meta">${VIEW === "ALL" ? "All partners" : PARTNERS[VIEW] + "'s jobs only"} · <a href="#" data-goto="load" class="lnk">firm-wide load</a></span></div>
            ${table(staffRows, [
              { h: "Staff", v: s => who(s.code) },
              { h: "Open", n: true, v: s => `<span class="num">${s.open}</span>` },
              ...BANDS.map(([b]) => ({ h: `${b}d`, n: true, v: s => s.bands[b] ? `<span class="days ${b === "30+" ? "red" : b === "14–29" ? "orange" : ""}">${s.bands[b]}</span>` : `<span class="days calm">0</span>` })),
              { h: "Missed", n: true, v: s => s.missed ? `<span class="b b-urgent">${s.missed}</span>` : `<span class="days calm">0</span>` },
              { h: "Recurring", n: true, v: s => `<span class="num">${s.rec}</span>` },
              { h: "Moved", n: true, v: s => s.moved == null ? "—" : `<span class="num">${s.moved}</span>` },
            ]).replace(/<tr data-key="([^"]*)"/g, (m, k) => `<tr data-staff="${k}"`)}
          </section>
          <section class="panel"><div class="panel-h"><h2>Waiting on ${meName()}</h2><span class="meta">${c.review.length} review · ${c.mine.length - c.review.length} own work</span></div>
            ${c.review.length ? table(c.review, [COL.job, COL.status, COL.stag, COL.due], "rd-review") : empty("No reviews waiting", "Nothing staff has sent you for review.")}
            <button class="more" data-goto="review">Open queue</button>
          </section>
          ${trendHtml}
        </div>
      </div>`;
  }

  function staffSummary(c) {
    const m = new Map();
    const get = code => { if (!m.has(code)) m.set(code, { key: code, code, open: 0, missed: 0, flagged: 0, rec: 0, oldest: 0, moved: c.d ? 0 : null, handed: 0, rows: [], bands: {} }); return m.get(code); };
    for (const r of c.open) { if (r.shelf) continue; const s = get(r.owner); s.open++; s.rows.push(r); if (r.flagged) { s.flagged++; s.bands[bandOf(r)] = (s.bands[bandOf(r)] || 0) + 1; } if (r.recurring) s.rec++; if (!r.recurring) s.oldest = Math.max(s.oldest, r.stag); }
    for (const r of c.handoffs) get(r.handoff.by).missed++;
    if (c.d) {
      for (const x of [...c.d.moved, ...c.d.toMe, ...c.d.toBill.filter(y => y.q)]) {
        if (x.q) { const s = get(x.q.owner); s.moved++; if (x.q.owner !== x.p.owner) s.handed++; }
      }
    }
    const order = Object.keys(NAMES);
    return [...m.values()].filter(s => s.open || s.moved || s.missed).sort((a, b) => b.open - a.open || order.indexOf(a.code) - order.indexOf(b.code));
  }

  function trend() {
    const pts = ENR.slice(Math.max(0, state.idx - 13), state.idx + 1).map(e => ({ d: e.date, v: e.rows.filter(r => r.flagged).length }));
    if (pts.length < 2) return "";
    const max = Math.max(1, ...pts.map(p => p.v));
    return `<section class="panel"><div class="panel-h"><h2>Stalled count by day</h2><span class="meta">Last ${pts.length} reports</span></div>
      <div class="trend">${pts.map(p => `<div class="bar" style="height:${Math.max(4, p.v / max * 100)}%" title="${fmtD(p.d)}: ${p.v}"></div>`).join("")}</div>
      <div class="trend-lbl">${pts.map(p => `<span>${p.v}</span>`).join("")}</div>
      <div class="trend-lbl" style="margin-top:-8px">${pts.map(p => `<span>${fmtD(p.d).slice(0, -3)}</span>`).join("")}</div></section>`;
  }

  function viewStalled(c) {
    const rows = c.flagged;
    const bands = [["30+ days", rows.filter(r => r.stag >= 30).length, "d-red"], ["14–29 days", rows.filter(r => r.stag >= 14 && r.stag < 30).length, "d-orange"], [`${TH}–13 days`, rows.filter(r => r.stag < 14).length, "d-gray"]];
    const unassigned = c.open.filter(r => !r.recurring && r.noStatus);
    return `<section class="panel"><div class="panel-h"><h2>Stalled non-recurring jobs</h2><span class="meta">No status change in ${TH}+ days · recurring work excluded</span></div>
      <div class="chips">${bands.map(b => `<span class="chip"><span class="dot ${b[2]}"></span><b>${b[1]}</b> ${b[0]}</span>`).join("")}${unassigned.length ? `<span class="chip"><span class="dot d-orange"></span><b>${unassigned.length}</b> with no status or staff</span>` : ""}</div>
      ${rows.length ? table(rows, [COL.job, COL.owner, COL.status, COL.since, COL.stag, { h: "Age band", sort: "stag", n: false, v: bandBadge }, COL.due, { h: "Type", sort: "type", v: typeBadge }], "stalled") : empty("Nothing stalled", "All non-recurring jobs moved recently.")}
    </section>` + stalledByStaff(rows);
  }
  // ---------- parked (fake "Stalled jobs" staff) ----------
  const resumeIn = (r, today) => r.park && r.park.resume ? dayDiff(today, r.park.resume) : null;
  function resumeBadge(r, today) {
    const d = resumeIn(r, today);
    if (d == null) return `<span class="b b-amber">No date in note</span>`;
    if (d < 0) return `<span class="b b-red">${-d}d overdue</span>`;
    if (d === 0) return `<span class="b b-red">Today</span>`;
    return `<span class="b ${d <= 7 ? "b-orange" : "b-gray"}">in ${d}d</span>`;
  }
  function parkCols(today) {
    return [COL.job,
      { h: "Parked", sort: "since", v: r => `<span class="nowrap">${fmtD((r.park && r.park.parked_on) || r.status_date)}</span>` },
      { h: "Resume", sort: "resume", sv: r => (r.park && r.park.resume) || "9999", v: r => `<span class="nowrap">${fmtD(r.park && r.park.resume)}</span> ${resumeBadge(r, today)}` },
      { h: "From", sort: "src", sv: r => (r.park && r.park.timeline) || "", v: r => r.park && r.park.timeline ? `<span class="job-sub">${esc(r.park.timeline)}${r.park.source ? " · " + esc(r.park.source) : ""}</span>` : `<span class="job-sub">Add a resume date to the Office Tools note</span>` },
      { h: "Calendar", sort: "cal", sv: r => r.park && r.park.calendar ? "1" : "0", v: r => r.park && r.park.calendar ? `<span class="b b-green">Reminder set</span>` : `<span class="b b-gray">Not yet</span>` },
      COL.status];
  }
  function parkedPanel(c) {
    if (!c.parked.length) return "";
    const soon = c.parked.filter(r => { const d = resumeIn(r, c.cur.date); return d != null && d <= 7; });
    return `<section class="panel${soon.length ? " panel-alarm" : ""}" data-goto="parked"><div class="panel-h"><h2>${soon.length ? `<span class="dot d-red"></span>${soon.length} parked job${soon.length > 1 ? "s" : ""} to resume this week` : "Parked jobs"}</h2><span class="meta">${c.parked.length} parked · <a href="#" data-goto="parked" class="lnk">see all</a></span></div>
      ${table(sortRows(soon.length ? soon : c.parked, { sort: "resume", dir: 1 }, r => (r.park && r.park.resume) || "9999").slice(0, 5), [COL.job, parkCols(c.cur.date)[2]], "parked-mini")}</section>`;
  }
  function viewParked(c) {
    return `<section class="panel"><div class="panel-h"><h2>Parked jobs</h2><span class="meta">Moved to "${esc(Object.keys(PARKC).map(name).join(", "))}" in Office Tools · not counted as stalled · resume date read from the job note</span></div>
      ${c.parked.length ? table(c.parked, parkCols(c.cur.date), "parked", { sort: "resume", dir: 1 }) : empty("Nothing parked", "No jobs are on a Stalled jobs staff.")}
      <p class="job-sub" style="margin:8px 16px 12px">Put the resume date or timeline in the Office Tools note (e.g. "resume 1/15", "January", "after tax season"). An Outlook reminder is added on the resume date and the job shows here a week ahead.</p></section>`;
  }

  function stalledByStaff(rows) {
    if (!rows.length) return "";
    const m = new Map();
    for (const r of rows) { const k = r.owner || ""; if (!m.has(k)) m.set(k, { code: k, t: 0 }); const x = m.get(k); x.t++; x[bandOf(r)] = (x[bandOf(r)] || 0) + 1; }
    const L = [...m.values()].sort((a, b) => (b["30+"] || 0) - (a["30+"] || 0) || b.t - a.t);
    return `<section class="panel"><div class="panel-h"><h2>Stalled by staff and age</h2><span class="meta">${TH}–13 days: watch · 14–29: talk to staff · 30+: decide (reassign, call client, extend)</span></div>
      <div class="tbl-wrap"><table><thead><tr><th>Staff</th>${BANDS.map(([b]) => `<th class="n">${b} days</th>`).join("")}<th class="n">Total</th></tr></thead><tbody>
      ${L.map(x => `<tr data-staff="${esc(x.code)}"><td>${who(x.code)}</td>${BANDS.map(([b]) => `<td class="n"><span class="days ${b === "30+" && x[b] ? "red" : b === "14–29" && x[b] ? "orange" : "calm"}">${x[b] || 0}</span></td>`).join("")}<td class="n"><b>${x.t}</b></td></tr>`).join("")}</tbody></table></div></section>`;
  }

  function viewStaff(c) {
    const ss = staffSummary(c);
    return `<div class="staff-grid">${ss.map(s => {
      const rows = s.rows.slice().sort((a, b) => (b.flagged - a.flagged) || (a.recurring - b.recurring) || b.stag - a.stag);
      const exp = state.expanded[s.code];
      const shown = exp ? rows : rows.slice(0, 6);
      return `<section class="panel" id="staff-${esc(s.code)}">
        <div class="sc-head"><span class="av">${esc(initials(s.code))}</span><div><div class="sc-name">${esc(name(s.code))}</div><div class="job-sub">${s.code ? esc(s.code) : "No staff on job"}</div></div></div>
        <div class="sc-stats">
          <div class="sc-stat"><div class="v num">${s.open}</div><div class="l">Open</div></div>
          <div class="sc-stat red"><div class="v num">${s.flagged}</div><div class="l">Stalled</div></div>
          ${s.missed ? `<div class="sc-stat urgent"><div class="v num">${s.missed}</div><div class="l">Missed handoff</div></div>` : ""}
          <div class="sc-stat"><div class="v num">${s.rec}</div><div class="l">Recurring</div></div>
          <div class="sc-stat blue"><div class="v num">${s.moved == null ? "—" : s.moved}</div><div class="l">Moved</div></div>
        </div>
        <ul class="mini-list">${shown.map(r => `<li data-key="${esc(r.key)}"><div class="l"><div class="job">${esc(r.contact)}</div><div class="job-sub">${esc(r.project)} · ${esc(r.status || "No status")}</div></div><div class="r">${daysHtml(r)}<div>${r.flagged ? flagBadge(r) : `<span class="job-sub">${esc(r.cat)}</span>`}</div></div></li>`).join("")}</ul>
        ${rows.length > 6 ? `<button class="more" data-expand="${esc(s.code)}">${exp ? "Show less" : `Show all ${rows.length}`}</button>` : ""}
      </section>`;
    }).join("")}</div>`;
  }

  function viewReview(c) {
    const toMe = c.d ? c.d.toMe.map(x => x.p) : [];
    const own = c.mine.filter(r => !r.review);
    const cols = [COL.job, COL.status, COL.since, COL.stag, COL.due, COL.type];
    return `
      <section class="panel"><div class="panel-h"><h2>Came to you this report</h2><span class="meta">${c.prev ? `New to you since ${fmtD(c.prev.date)}` : "Baseline report"}</span></div>
        ${toMe.length ? table(toMe, cols, "q-new") : empty("Nothing new", c.prev ? "No jobs were handed to you since the last report." : "Upload tomorrow's report to see hand-offs.")}</section>
      <section class="panel"><div class="panel-h"><h2>In review</h2><span class="meta">${c.review.length} jobs in a review status</span></div>
        ${c.review.length ? table(c.review, cols, "q-review") : empty("No reviews waiting", "Nothing in a review status.")}</section>
      <section class="panel"><div class="panel-h"><h2>Your own work</h2><span class="meta">${own.length} jobs assigned to you</span></div>
        ${own.length ? table(own, cols, "q-own") : empty("Clear", "No other jobs assigned to you.")}</section>`;
  }

  function viewRecurring(c) {
    const cats = {};
    for (const r of c.recurring) (cats[r.cat] = cats[r.cat] || []).push(r);
    const order = ["Sales Tax", "Bookkeeping", "Payroll", "Payroll Tax"];
    const keys = Object.keys(cats).sort((a, b) => order.indexOf(a) - order.indexOf(b));
    return `<p class="job-sub" style="margin:0 0 12px">Recurring work is tracked but never flagged as stalled. Payroll processing has its own tab.</p>` + keys.map(k => `<section class="panel"><div class="panel-h"><h2>${esc(k)}</h2><span class="meta">${cats[k].length} open</span></div>
      ${table(cats[k], [COL.job, COL.owner, COL.status, COL.since, COL.stag, COL.due], "rec-" + k)}</section>`).join("") || empty("No recurring work", "Nothing open.");
  }

  function viewPayroll(c) {
    const by = {};
    for (const r of c.payroll) (by[r.owner || ""] = by[r.owner || ""] || []).push(r);
    const order = Object.keys(NAMES);
    const keys = Object.keys(by).sort((a, b) => by[b].length - by[a].length || order.indexOf(a) - order.indexOf(b));
    const cols = [COL.job,
      { h: "Payroll queue", sort: "queue", sv: r => r.staff, v: r => `<span class="b b-gray">${esc(queueLabel(r.staff) || "—")}</span>` },
      COL.status, COL.since, { h: "With staff", sort: "stag", n: true, v: r => `<span class="days ${r.handoff ? "red" : "calm"}">${r.stag}d</span>` },
      { h: "", v: r => r.handoff ? `<span class="b b-urgent">Missed handoff</span>` : "" }];
    return `<p class="job-sub" style="margin:0 0 12px">Payroll processing is billed monthly and stays open while staff key time to it, so it is never flagged as stalled. It is flagged as a missed handoff only if the month has ended and the assignment is unchanged (not marked Complete and sent to Reagan). It is kept out of the Recurring tab and open-job counts. When the last payroll of the month is done, staff mark the assignment Complete and assign it to Reagan, and it moves to the Billed tab. ${c.payroll.length} open payroll jobs.</p>` +
      (keys.map(k => `<section class="panel"><div class="panel-h"><h2>${esc(name(k))}</h2><span class="meta">${by[k].length} payroll client${by[k].length > 1 ? "s" : ""}</span></div>${table(by[k], cols, "pay-" + k, { sort: "client", dir: 1 })}</section>`).join("") || empty("No payroll processing", "Nothing open."));
  }

  function viewNonRec(c) {
    const open = c.open.filter(r => !r.recurring);
    const cats = {};
    for (const r of open) (cats[r.cat] = cats[r.cat] || []).push(r);
    const order = ["Special project", "Tax return", "Property tax", "Other"];
    const keys = Object.keys(cats).sort((a, b) => order.indexOf(a) - order.indexOf(b));
    const st = open.filter(r => r.flagged).length;
    return `<p class="job-sub" style="margin:0 0 12px">Everything except sales tax, bookkeeping, payroll and payroll tax. ${open.length} open · ${st} stalled ${TH}+ days. Jobs on the work shelf or with no staff are included and marked.</p>` + keys.map(k => `<section class="panel"><div class="panel-h"><h2>${esc(k)}</h2><span class="meta">${cats[k].length} open · ${cats[k].filter(r => r.flagged).length} stalled</span></div>
      ${table(cats[k], [COL.job, COL.owner, COL.status, COL.since, COL.stag, COL.due, { h: "", v: flagBadge }], "nr-" + k)}</section>`).join("") || empty("No non-recurring work", "Nothing open.");
  }

  function viewBilled(c) {
    const log = c.billedLog;
    const newKeys = new Set(c.d ? c.d.billed.map(x => x.p.key) : []);
    const tb = c.toBill;
    const B = window.GWG_BILLING || { ready: [], waiting: [] };
    const cp = {}; ENR[ENR.length - 1].allRows.forEach(r => { if (r.partner) cp[r.contact] = r.partner; });
    const gView = g => VIEW === "ALL" || !cp[g.client] || cp[g.client] === VIEW || cp[g.client] === "?";
    const rdy = B.ready.filter(gView), part = B.waiting.filter(gView);
    const itemList = g => g.items.map(i => `<span class="nowrap">${esc(i.label)} <span class="b ${i.state === "Open" || i.state === "Not started" || /not with/i.test(i.state) ? "b-amber" : i.state === "Closed" ? "b-gray" : "b-green"}">${esc(i.state === "Complete - with Reagan" ? "Complete" : i.state)}</span></span>`).join("<br>");
    const readyPanel = `<section class="panel"><div class="panel-h"><h2>Clients ready to bill</h2><span class="meta">Every recurring project for the month is Complete · bill together on one invoice</span></div>
      ${rdy.length ? table(rdy.map(g => Object.assign({ key: g.client + g.period, contact: g.client }, g)), [
        { h: "Client", sort: "client", sv: g => g.client.toLowerCase(), v: g => `<b>${esc(g.client)}</b>` },
        { h: "Month", sort: "period", sv: g => g.period, v: g => `<span class="nowrap">${esc(g.period_label)}</span>` },
        { h: "Projects", v: itemList },
        { h: "Ready since", sort: "since", sv: g => g.ready_since, v: g => `<span class="nowrap">${fmtD(g.ready_since)}</span>` },
        { h: "", v: g => g.new ? `<span class="b b-green">New</span>` : "" }], "ready", { sort: "since", dir: 1 }) : empty("No clients ready to bill", "A client shows here when all of its recurring projects for a month are marked Complete.")}</section>`;
    const partPanel = part.length ? `<section class="panel"><div class="panel-h"><h2>Partly done · not ready yet</h2><span class="meta">Some of the month is Complete; still waiting on the rest</span></div>
      ${table(part.map(g => Object.assign({ key: g.client + g.period, contact: g.client }, g)), [
        { h: "Client", sort: "client", sv: g => g.client.toLowerCase(), v: g => `<b>${esc(g.client)}</b>` },
        { h: "Month", sort: "period", sv: g => g.period, v: g => `<span class="nowrap">${esc(g.period_label)}</span>` },
        { h: "Projects", v: itemList }], "partly", { sort: "client", dir: 1 })}</section>` : "";
    return readyPanel + partPanel + `<section class="panel"><div class="panel-h"><h2>To be billed</h2><span class="meta">Assignment marked Complete and sent to Reagan · project not closed yet</span></div>
      ${tb.length ? table(tb, [COL.job,
        { h: "Status", sort: "status", v: r => statusBadge(r) },
        { h: "With", sort: "owner", v: r => isAwaiting(r) ? `<span class="b b-green">Awaiting billing · Reagan</span>` : r.owner ? who(r.owner) + (r.owner !== (CFG.biller_code || "RBK") ? ` <span class="b b-amber" title="Complete assignments should be with Reagan">Not with Reagan</span>` : "") : "—" },
        { h: "Sent", sort: "since", v: r => `<span class="nowrap">${fmtD(r.status_date)}</span>` },
        { h: "Waiting", sort: "stag", n: true, v: r => `<span class="days ${r.stag >= TH ? "amber" : "calm"}">${r.stag}d</span>` },
        COL.due, COL.type], "tobill") : empty("Nothing waiting on billing", "Jobs show here when the assignment is marked \u201cComplete\u201d and sent to Reagan.")}</section>
      <section class="panel"><div class="panel-h"><h2>Billed · last ${BILLED_KEEP} days</h2><span class="meta">Reagan closed the project, so it dropped off the report. Removed automatically after ${BILLED_KEEP} days.</span></div>
      ${log.length ? table(log.map(x => Object.assign({}, x.r, { billedOn: x.on, how: x.how, left: x.left })), [
        COL.job,
        { h: "Billed", sort: "billed", sv: r => r.billedOn, v: r => `<span class="nowrap">${fmtD(r.billedOn)}</span>` },
        { h: "How we know", sort: "how", sv: r => r.how, v: r => `<span class="job-sub">${esc(r.how)}</span>` },
        { h: "Last with", sort: "owner", v: r => r.owner ? who(r.owner) : "—" },
        { h: "Type", sort: "type", v: typeBadge },
        { h: "Drops off", sort: "left", n: true, sv: r => r.left, v: r => `<span class="days calm">${r.left <= 0 ? "today" : r.left + "d"}</span>` },
        { h: "", v: r => newKeys.has(r.key) ? `<span class="b b-green">New</span>` : "" },
      ], "billed", { sort: "billed", dir: -1 }) : empty("Nothing billed in the last " + BILLED_KEEP + " days", "Jobs show here when they drop off the report.")}</section>`;
  }

  function viewAll(c) {
    const f = state.all;
    let rows = c.rows.filter(r => {
      if (f.type === "open" && (r.done || r.payroll)) return false;
      if (f.type === "payroll" && (!r.payroll || r.done)) return false;
      if (f.type === "stalled" && !r.flagged) return false;
      if (f.type === "nonrec" && (r.recurring || r.done)) return false;
      if (f.type === "rec" && (!r.recurring || r.payroll || r.done)) return false;
      if (f.staff && (r.owner || "_") !== f.staff) return false;
      if (f.q) { const s = (r.contact + " " + r.project + " " + r.status + " " + name(r.owner)).toLowerCase(); if (!s.includes(f.q.toLowerCase())) return false; }
      return true;
    });
    const staffOpts = [...new Set(c.rows.map(r => r.owner))].sort((a, b) => first(a).localeCompare(first(b)));
    const seg = [["open", "Open"], ["stalled", "Stalled"], ["nonrec", "Non-recurring"], ["rec", "Recurring"], ["payroll", "Payroll"], ["all", "All"]];
    return `<section class="panel"><div class="panel-h"><h2>All jobs</h2><span class="meta">${rows.length} shown</span></div>
      <div class="filters">
        <input type="search" id="q" placeholder="Search client, job, status" value="${esc(f.q)}" aria-label="Search jobs">
        <div class="seg" role="group" aria-label="Filter">${seg.map(s => `<button data-type="${s[0]}" aria-pressed="${f.type === s[0]}">${s[1]}</button>`).join("")}</div>
        <select id="staffSel" aria-label="Staff"><option value="">All staff</option>${staffOpts.map(s => `<option value="${esc(s || "_")}"${f.staff === (s || "_") ? " selected" : ""}>${esc(name(s))}</option>`).join("")}</select>
      </div>
      ${rows.length ? table(rows, [COL.job, COL.owner, COL.status, COL.since, COL.stag, COL.due, COL.type], "all") : empty("No matches", "Try a different filter.")}
    </section>`;
  }

  function assignments(k, r) {
    const segs = []; let last = null;
    for (let i = 0; i <= state.idx; i++) {
      const x = ENR[i].allRows.find(y => y.key === k);
      if (!x) continue;
      const who = x.shelf ? `Shelf · ${PARTNERS[x.shelf] || x.shelf}` : (x.owner ? name(x.owner) : "No staff");
      const sig = who + "|" + x.status;
      if (sig !== last) { segs.push({ who, status: x.status || "No status", from: x.status_date || ENR[i].date }); last = sig; }
    }
    const today = ENR[state.idx].date;
    segs.forEach((g, i) => { g.to = i < segs.length - 1 ? segs[i + 1].from : today; g.now = i === segs.length - 1; g.days = Math.max(0, dayDiff(g.from, g.to)); });
    if (segs.length && r.start && r.start < segs[0].from) segs.unshift({ who: "Before tracking began", status: "Earlier assignments not on file", from: r.start, to: segs[0].from, days: dayDiff(r.start, segs[0].from) });
    return segs.reverse();
  }
  function openDrawer(k) {
    const r = ENR[state.idx].rows.find(x => x.key === k) || (ctx().d ? ctx().d.gone.map(x => x.p).find(x => x.key === k) : null);
    if (!r) return;
    $("#drBody").innerHTML = `
      <p class="dr-title" id="drTitle">${esc(r.contact)}</p>
      <p class="dr-sub">${esc(r.project)}</p>
      <div>${statusBadge(r)} ${typeBadge(r)} ${flagBadge(r)}</div>
      <dl class="kv">
        <dt>With</dt><dd>${esc(name(r.owner))}${/^P[A-Z]$/.test(r.staff) ? ` <span class="job-sub">(payroll queue ${esc(r.staff)})</span>` : ""}</dd>
        ${r.handoff && r.handoff.payroll ? `<dt>Missed handoff</dt><dd><span class="b b-urgent">${esc(name(r.handoff.by))}</span> ${esc(r.handoff.status)}. The month ended ${fmtD(r.handoff.last)} and the assignment is unchanged.</dd>` : r.handoff ? `<dt>Missed handoff</dt><dd><span class="b b-urgent">${esc(name(r.handoff.by))}</span> finished “${esc(r.handoff.status)}” (last seen ${fmtD(r.handoff.last)}) and did not create the next assignment.</dd>` : ""}
        <dt>Project manager</dt><dd>${esc(name(r.mgr))}</dd>
        <dt>In office</dt><dd><b>${r.age} days</b> <span class="job-sub">since ${fmtD(r.start)} (whole project)</span></dd>
        <dt>With staff</dt><dd><b>${r.done ? "—" : r.stag + " days"}</b> <span class="job-sub">on this assignment since ${fmtD(r.status_date)}</span>${r.recurring ? ' <span class="job-sub">· recurring, not flagged</span>' : ""}</dd>
        ${(r.notes || []).length ? `<dt>Notes</dt><dd>${r.notes.map(n => `<div class="note-full">${esc(n.text || "(no note text on report)")}<div class="job-sub">${esc([fmtD(n.date) === "—" ? "" : fmtD(n.date), n.by].filter(Boolean).join(" · "))}</div></div>`).join("")}</dd>` : ""}
      </dl>
      <h3 class="sec">Assignments</h3>
      <ul class="hist">${assignments(k, r).map(a => `<li><div class="hd">${esc(a.who)} · ${a.days}d${a.now ? " (current)" : ""}</div>${esc(a.status)} <span class="job-sub">${fmtD(a.from)} – ${a.now ? "now" : fmtD(a.to)}</span></li>`).join("")}</ul>`;
    $("#drawer").setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
  }
  function closeDrawer() { $("#drawer").setAttribute("aria-hidden", "true"); document.body.style.overflow = ""; }

  // ---------- main render ----------
  const TABS = [["rundown", "Rundown"], ["shelf", "Work shelf"], ["stalled", "Stalled"], ["parked", "Parked"], ["staff", "By staff"], ["load", "Staff load"], ["review", "Your queue"], ["nonrec", "Non-recurring"], ["recurring", "Recurring"], ["payroll", "Payroll"], ["billed", "Billed"], ["all", "All jobs"], ["alloc", "Allocation sheet"]];
  function urgentBanner(c) {
    if (!c.urgent.length) return "";
    const list = sortRows(c.urgent, { sort: "stag", dir: -1 });
    return `<section class="alarm" role="alert">
      <div class="alarm-h"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 3 2 21h20L12 3z"/><path d="M12 10v5M12 18h.01"/></svg>
        <div><div class="alarm-t">${c.urgent.length} job${c.urgent.length > 1 ? "s" : ""} need${c.urgent.length > 1 ? "" : "s"} assignment now</div>
        <div class="alarm-s">${c.handoffs.length ? `${c.handoffs.length} missed handoff${c.handoffs.length > 1 ? "s" : ""} · ` : ""}${c.shelf.length} on the work shelf · ${c.urgent.length - c.shelf.length - c.handoffs.length} other with no staff, no status or unprocessed</div></div>
        <button class="alarm-btn" data-goto="shelf">Hand out work</button></div>
      <ul class="alarm-list">${list.slice(0, 6).map(r => `<li data-key="${esc(r.key)}"><span class="job">${esc(r.contact)}${ptag(r)}</span><span class="job-sub">${esc(r.project)}</span><span class="alarm-why">${esc(r.reasons.join(" · "))} · ${r.stag}d waiting · ${r.age}d in office</span></li>`).join("")}${list.length > 6 ? `<li data-goto="shelf" class="alarm-more">+ ${list.length - 6} more</li>` : ""}</ul>
    </section>`;
  }

  function viewShelf(c) {
    const groups = {};
    for (const r of c.shelf) (groups[r.shelf] = groups[r.shelf] || []).push(r);
    const other = c.urgent.filter(r => !r.shelf && !r.handoff);
    const hcols = [COL.job,
      { h: "Last with", sort: "by", sv: r => name(r.handoff.by).toLowerCase(), v: r => who(r.handoff.by) },
      { h: "What was missed", sort: "task", sv: r => r.handoff.status.toLowerCase(), v: r => `<span class="b b-gray">${esc(r.handoff.status)}</span>` },
      { h: "Last seen / month end", sort: "since", sv: r => r.handoff.last, v: r => `<span class="nowrap">${fmtD(r.handoff.last)}</span>` },
      { h: "No assignment", sort: "stag", n: true, v: r => `<span class="days red">${r.stag}d</span>` }, COL.due, { h: "Type", sort: "type", v: typeBadge }];
    const hand = `<section class="panel panel-alarm"><div class="panel-h"><h2>Missed handoffs</h2><span class="meta">Staff finished a task without creating the next assignment, or payroll was not sent to Reagan after month end</span></div>
      ${c.handoffs.length ? table(c.handoffs, hcols, "handoffs") : empty("No missed handoffs", "Every finished task was passed to the next person.")}</section>`;
    const cols = [COL.job, { h: "Why", sort: "status", sv: r => r.reasons.join(" "), v: r => `<span class="b b-urgent">${esc(r.reasons.join(" · "))}</span>` }, { h: "Since", sort: "since", v: r => `<span class="nowrap">${fmtD(r.status_date || r.start)}</span>` }, { h: "Waiting", sort: "stag", n: true, v: r => `<span class="days red">${r.stag}d</span>` }, COL.due, { h: "Type", sort: "type", v: typeBadge }];
    const shelves = (VIEW === "ALL" ? PCODES : [VIEW]).map(pc => {
      const rows = groups[pc] || [];
      return `<section class="panel"><div class="panel-h"><h2>Unassigned - ${esc(pc)} shelf</h2><span class="meta">${esc(PARTNERS[pc])}'s new work to hand out</span></div>
        ${rows.length ? table(rows, cols, "shelf-" + pc) : empty("Shelf is empty", "Every new job has been handed out.")}</section>`;
    }).join("");
    const unk = groups["?"] ? `<section class="panel"><div class="panel-h"><h2>Shelf · partner unknown</h2></div>${table(groups["?"], cols, "shelf-x")}</section>` : "";
    const pmcols = [COL.job, { h: "Project manager", sort: "mgr", sv: r => (r.mgr || "").toLowerCase(), v: r => `<span class="b b-orange">${esc(r.mgr ? name(r.mgr) : "None")}</span>` },
      { h: "Client list", sort: "partner", sv: r => r.partner, v: r => esc(PARTNERS[r.partner] || "Not on either list") }, COL.owner, COL.status, { h: "In office", sort: "age", n: true, v: r => `${r.age}d` }];
    const pm = `<section class="panel"><div class="panel-h"><h2>Project manager is not Lance or Roy</h2><span class="meta">Non-payroll jobs only. Partner shown from your client lists</span></div>
      ${c.nopm.length ? table(c.nopm, pmcols, "nopm") : empty("All set", "Every non-payroll job has Lance or Roy as project manager.")}</section>`;
    return hand + pm + shelves + unk + `<section class="panel"><div class="panel-h"><h2>No staff, no status or unprocessed</h2><span class="meta">Created but never routed</span></div>
      ${other.length ? table(other, cols, "shelf-other") : empty("All clear", "Every job has staff and a status.")}</section>
      ${loadTable(firmLoad(), "Who has room", "Firm-wide open jobs, for picking who gets new work")}`;
  }

  function firmLoad() {
    const cur = ENR[state.idx];
    const m = new Map();
    for (const r of cur.allRows) {
      if (r.done || r.shelf || !r.owner) continue;
      if (!m.has(r.owner)) m.set(r.owner, { code: r.owner, open: 0, by: {}, one: 0, rec: 0, pay: 0, stalled: 0, oldest: 0 });
      const x = m.get(r.owner);
      if (r.payroll) { x.pay++; continue; } x.open++; x.by[r.partner] = (x.by[r.partner] || 0) + 1;
      if (r.recurring) x.rec++; else { x.one++; x.oldest = Math.max(x.oldest, r.stag); }
      if (r.flagged) x.stalled++;
    }
    return [...m.values()].filter(x => x.open || x.pay).sort((a, b) => b.open - a.open || b.pay - a.pay);
  }
  function loadTable(rows, title, meta) {
    const max = Math.max(1, ...rows.map(r => r.open));
    const keys = [...PCODES, "?"];
    const fl = state.idx > 0 ? flowWindow(state.idx, 7, true) : null;
    const fio = code => { const x = (fl && fl.staff[code]) || { in: 0, out: 0 }; const n = x.in - x.out; return `<td class="n">${x.in}</td><td class="n">${x.out}</td><td class="n"><span class="days ${n > 0 ? "red" : n < 0 ? "" : "calm"}">${signed(n)}</span></td>`; };
    const legend = keys.map(k => `<span class="chip"><span class="sw p-${k === "?" ? "x" : k}"></span>${esc(PARTNERS[k] || "Unattributed")}</span>`).join("");
    return `<section class="panel"><div class="panel-h"><h2>${esc(title)}</h2><span class="meta">${esc(meta)}</span></div>
      <div class="chips">${legend}</div>
      <div class="tbl-wrap"><table><thead><tr><th>Staff</th><th style="width:38%">Load by partner</th>${keys.map(k => `<th class="n">${esc(PARTNERS[k] || "Unattr.")}</th>`).join("")}<th class="n">Total</th><th class="n">Non-rec.</th><th class="n">Recurring</th><th class="n">Payroll</th><th class="n">Stalled</th><th class="n">Oldest non-rec.</th>${fl ? `<th class="n" title="Jobs that landed on their desk in the last 7 days">In 7d</th><th class="n" title="Jobs that left their desk (handed on, Complete or closed)">Out 7d</th><th class="n">Net</th>` : ""}</tr></thead><tbody>
      ${rows.map(r => `<tr data-staff="${esc(r.code)}"><td>${who(r.code)}</td>
        <td><div class="stack" style="width:${r.open / max * 100}%">${keys.map(k => r.by[k] ? `<span class="p-${k === "?" ? "x" : k}" style="flex:${r.by[k]}" title="${esc(PARTNERS[k] || "Unattributed")}: ${r.by[k]}"></span>` : "").join("")}</div></td>
        ${keys.map(k => `<td class="n">${r.by[k] || 0}</td>`).join("")}
        <td class="n"><b>${r.open}</b></td><td class="n">${r.one}</td><td class="n">${r.rec}</td><td class="n">${r.pay}</td>
        <td class="n">${r.stalled ? `<span class="days red">${r.stalled}</span>` : "0"}</td><td class="n">${r.one ? `<span class="days ${r.oldest >= 30 ? "red" : r.oldest >= 14 ? "orange" : r.oldest >= TH ? "amber" : "calm"}">${r.oldest}d</span>` : "—"}</td>${fl ? fio(r.code) : ""}</tr>`).join("")}
      </tbody></table></div></section>`;
  }
  function viewLoad() {
    return `<p class="job-sub" style="margin:0 0 12px">Firm-wide view. Shows every partner's jobs on each staff member, regardless of the partner filter.</p>` + loadTable(firmLoad(), "Staff workload", "Open jobs by staff and partner");
  }

  // ---------- Wednesday allocation sheet (print) ----------
  function viewAlloc(c) {
    const cur = ENR[state.idx];
    const pcol = VIEW === "ALL";
    const box = `<span class="al-box"></span>`;
    // 1) unassigned work: shelf, no staff/status, unprocessed, missed handoffs
    const unas = c.rows.filter(r => !r.done && (r.urgent || r.handoff));
    unas.sort((a, b) => (a.shelf ? 0 : 1) - (b.shelf ? 0 : 1) || b.age - a.age || a.contact.localeCompare(b.contact));
    const uwhy = r => r.handoff ? (r.handoff.payroll ? `${name(r.handoff.by)} did not send payroll to Reagan` : `Missed handoff · ${first(r.handoff.by)} finished “${r.handoff.status}”`)
      : r.shelf ? `On ${PARTNERS[r.shelf] || ""} work shelf` : r.reasons.join(" · ");
    // 2) jobs to discuss: stalled or PM not a partner (already assigned)
    const disc = c.rows.filter(r => !r.done && !r.urgent && !r.handoff && (r.nopm || r.flagged));
    const ownerKey = r => r.owner ? name(r.owner) : "~No staff";
    disc.sort((a, b) => ownerKey(a).localeCompare(ownerKey(b)) || b.stag - a.stag || a.contact.localeCompare(b.contact));
    const dwhy = r => [r.nopm ? "PM not Lance/Roy" : "", r.flagged ? `Stalled ${r.stag}d · ${bandOf(r) === "30+" ? "decide" : bandOf(r) === "14–29" ? "talk to staff" : "watch"}` : ""].filter(Boolean);
    // staff load for this view
    const load = new Map();
    for (const r of c.rows) {
      if (r.done || r.shelf || !r.owner) continue;
      if (!load.has(r.owner)) load.set(r.owner, { code: r.owner, open: 0, one: 0, rec: 0, pay: 0, stalled: 0, oldest: 0 });
      const x = load.get(r.owner);
      if (r.payroll) { x.pay++; continue; }
      x.open++; if (r.recurring) x.rec++; else { x.one++; x.oldest = Math.max(x.oldest, r.stag); }
      if (r.flagged) { x.stalled++; x[bandOf(r)] = (x[bandOf(r)] || 0) + 1; }
    }
    const L = [...load.values()].sort((a, b) => b.open - a.open);
    const fw = state.idx > 0 ? flowWindow(state.idx, 7, false) : null;
    const fs = code => (fw && fw.staff[code]) || { in: 0, out: 0 };
    const tot = { open: 0, one: 0, rec: 0, pay: 0 }; for (const x of L) for (const k in tot) tot[k] += x[k];
    const bt = b => L.reduce((a, x) => a + (x[b] || 0), 0);
    const noteLine = r => { const n = (r.notes || []).map(noteTxt).join(" / "); return n ? `<div class="al-note">Note: ${esc(n)}</div>` : ""; };
    const jobTd = r => `<td><b>${esc(r.contact)}</b> <span class="al-sub">· ${esc(r.project)}</span>${noteLine(r)}</td>`;
    const unasHtml = unas.map(r => `<tr><td class="al-c">${box}</td>${jobTd(r)}${pcol ? `<td>${esc(PARTNERS[r.partner] || "?")}</td>` : ""}<td>${esc(r.cat)}</td><td>${esc(uwhy(r))}</td><td class="n">${r.age}d</td><td class="al-w"></td><td class="al-w"></td></tr>`).join("");
    let lastOwner = null;
    const discHtml = disc.map(r => {
      const k = ownerKey(r); let head = "";
      if (k !== lastOwner) { lastOwner = k; head = `<tr class="al-grp"><td colspan="${pcol ? 9 : 8}">${esc(k.replace(/^~/, ""))}</td></tr>`; }
      return head + `<tr><td class="al-c">${box}</td>${jobTd(r)}${pcol ? `<td>${esc(PARTNERS[r.partner] || "?")}</td>` : ""}<td>${esc(r.status || "No status")}</td><td class="n">${r.stag}d</td><td class="n">${r.age}d</td><td>${dwhy(r).map(x => `<span class="al-why">${esc(x)}</span>`).join(" ")}</td><td class="al-w"></td><td class="al-w"></td></tr>`;
    }).join("");
    const title = `${VIEW === "ALL" ? "Lance + Roy" : PARTNERS[VIEW]} · Wednesday allocation sheet`;
    return `<div class="al-bar no-print"><div><b>Allocation sheet</b><span class="job-sub"> · Print for the Wednesday meeting, write who gets each job, hand to Lynn.</span></div><button class="alarm-btn" onclick="window.print()">Print sheet</button></div>
    <article class="al-sheet">
      <header class="al-h"><div><h2>${esc(title)}</h2><div class="al-sub">Report ${longD(cur.date)} · stalled = ${TH}+ days no movement</div></div>
        <div class="al-sign">Meeting date ________ &nbsp; Given to Lynn ________ &nbsp; Entered in OT ________</div></header>
      <h3>Staff load <span class="al-sub">${fw ? `· last 7 days: <b>${fw.in}</b> jobs came in, <b>${fw.out}</b> went out (Complete or closed), net <b>${signed(fw.in - fw.out)}</b>${dayDiff(fw.from, cur.date) < 7 ? ` (reports since ${fmtD(fw.from)})` : ""}` : ""}</span></h3>
      <table class="al-t al-load"><thead><tr><th>Staff</th><th class="n">Open</th><th class="n">Non-rec.</th><th class="n">Recurring</th><th class="n">Payroll</th>${fw ? `<th class="n">In 7d</th><th class="n">Out 7d</th><th class="n">Net</th>` : ""}${BANDS.map(([b]) => `<th class="n">Stalled ${b}</th>`).join("")}<th class="n">Oldest non-rec.</th><th style="width:22%">Notes</th></tr></thead>
      <tbody>${L.map(x => `<tr><td>${esc(name(x.code))}</td><td class="n"><b>${x.open}</b></td><td class="n">${x.one}</td><td class="n">${x.rec}</td><td class="n">${x.pay}</td>${fw ? `<td class="n">${fs(x.code).in}</td><td class="n">${fs(x.code).out}</td><td class="n"><b>${signed(fs(x.code).in - fs(x.code).out)}</b></td>` : ""}${BANDS.map(([b]) => `<td class="n">${x[b] ? (b === "30+" ? `<b>${x[b]}</b>` : x[b]) : ""}</td>`).join("")}<td class="n">${x.oldest ? x.oldest + "d" : ""}</td><td class="al-w"></td></tr>`).join("")}
      <tr class="al-tot"><td>Total</td><td class="n"><b>${tot.open}</b></td><td class="n">${tot.one}</td><td class="n">${tot.rec}</td><td class="n">${tot.pay}</td>${fw ? `<td class="n">${fw.in}</td><td class="n">${fw.out}</td><td class="n"><b>${signed(fw.in - fw.out)}</b></td>` : ""}${BANDS.map(([b]) => `<td class="n">${bt(b) || ""}</td>`).join("")}<td></td><td></td></tr></tbody></table>
      <h3>Unassigned work · who is getting it <span class="al-sub">(${unas.length}) · work shelf, no staff or status, and missed handoffs</span></h3>
      ${unas.length ? `<table class="al-t al-jobs"><colgroup><col style="width:3%"><col style="width:${pcol ? 29 : 34}%">${pcol ? '<col style="width:6%">' : ""}<col style="width:10%"><col style="width:17%"><col style="width:6%"><col style="width:14%"><col style="width:15%"></colgroup>
        <thead><tr><th class="al-c">✓</th><th>Client / job</th>${pcol ? "<th>Partner</th>" : ""}<th>Type</th><th>Why unassigned</th><th class="n">In office</th><th>Assign to</th><th>First task / note</th></tr></thead><tbody>${unasHtml}</tbody></table>` : `<p class="al-sub">Nothing unassigned. The work shelves are empty.</p>`}
      <h3>Jobs to discuss <span class="al-sub">(${disc.length}) · stalled or project manager not Lance/Roy, grouped by who has it now</span></h3>
      ${disc.length ? `<table class="al-t al-jobs"><colgroup><col style="width:3%"><col style="width:${pcol ? 27 : 32}%">${pcol ? '<col style="width:6%">' : ""}<col style="width:12%"><col style="width:6%"><col style="width:6%"><col style="width:12%"><col style="width:13%"><col style="width:${pcol ? 15 : 16}%"></colgroup><thead><tr><th class="al-c">✓</th><th>Client / job</th>${pcol ? "<th>Partner</th>" : ""}<th>Current task</th><th class="n">Days w/<br>staff</th><th class="n">In office</th><th>Why</th><th class="al-wh">Move to</th><th class="al-wh">New task / note</th></tr></thead><tbody>${discHtml}</tbody></table>` : `<p class="al-sub">Nothing stalled.</p>`}
      <h3>Other changes for Lynn</h3>
      <table class="al-t al-blank"><thead><tr><th>Client / job</th><th>Move to</th><th>New task / note</th></tr></thead><tbody>${"<tr><td></td><td></td><td></td></tr>".repeat(5)}</tbody></table>
    </article>`;
  }

  function render() {
    if (!ENR.length) { $("#view").innerHTML = empty("No reports loaded", "Add a report to get started."); return; }
    const c = ctx();
    $("#subline").textContent = `${VIEW === "ALL" ? "Lance + Roy" : PARTNERS[VIEW] + "'s jobs"} · ${longD(c.cur.date)} · ${c.rows.length} jobs${c.prev ? ` · compared with ${fmtD(c.prev.date)}` : ""}`;
    const counts = { shelf: c.urgent.length, stalled: c.flagged.length, parked: c.parked.length, review: c.mine.length, billed: c.billedLog.length };
    $("#tabs").innerHTML = TABS.map(([id, l]) => `<button class="tab" role="tab" data-tab="${id}" aria-selected="${state.tab === id}">${id === "review" && VIEW === "ALL" ? "Partner queue" : l}${counts[id] != null ? `<span class="ct${(id === "stalled" || id === "shelf") && counts[id] ? (id === "shelf" ? " urgent" : " hot") : ""}">${counts[id]}</span>` : ""}</button>`).join("");
    $("#pview").innerHTML = [...PCODES, "ALL"].map(k => `<button data-view="${k}" aria-pressed="${VIEW === k}">${k === "ALL" ? "Both" : esc(PARTNERS[k])}</button>`).join("");
    $("#urgent").innerHTML = urgentBanner(c);
    renderKpis(c);
    const v = { rundown: viewRundown, shelf: viewShelf, stalled: viewStalled, parked: viewParked, staff: viewStaff, load: viewLoad, review: viewReview, nonrec: viewNonRec, recurring: viewRecurring, payroll: viewPayroll, billed: viewBilled, all: viewAll, alloc: viewAlloc }[state.tab];
    document.body.classList.toggle("on-alloc", state.tab === "alloc");
    $("#view").innerHTML = v(c);
    const src = (c.cur.snap.sources || []).map(x => `${x.report} (${x.count}, printed ${x.printed})`).join("; ");
    $("#foot").textContent = `Reports: ${src || "—"}. Partner = Proj Mgr; staff-run jobs (e.g. payroll) use the report's partner or the client's other jobs. "With staff" = days on the current assignment (from report). "In office" = days since the project first appeared, kept across reports. Stalled = non-recurring job ${TH}+ days with the same staff/status. Recurring = sales tax, bookkeeping, payroll tax. Payroll processing has its own tab and is never flagged. Needs assignment = work shelf, no staff, no status or unprocessed. "Complete" assignment = with Reagan to be billed. Billed = project closed (dropped off the report); kept on the Billed tab ${BILLED_KEEP} days.`;
  }

  // ---------- events ----------
  const sel = $("#snapSel");
  sel.innerHTML = ENR.map((e, i) => `<option value="${i}">${fmtD(e.date)}</option>`).reverse().join("");
  sel.value = String(state.idx);
  sel.addEventListener("change", () => { state.idx = +sel.value; render(); });

  document.addEventListener("click", e => {
    const vb = e.target.closest("[data-view]");
    if (vb) { VIEW = vb.dataset.view; try { history.replaceState(null, "", "#" + VIEW.toLowerCase()); } catch (er) {} state.expanded = {}; rebuild(); return render(); }
    const t = e.target.closest("[data-tab],[data-goto],[data-key],[data-staff],[data-sort],[data-type],[data-expand],[data-close]");
    if (!t) return;
    if (t.dataset.close !== undefined) return closeDrawer();
    if (t.dataset.tab || t.dataset.goto) { state.tab = t.dataset.tab || t.dataset.goto; render(); window.scrollTo({ top: 0 }); return; }
    if (t.dataset.sort) {
      const st = state.sorts[t.dataset.sk] = state.sorts[t.dataset.sk] || {};
      if (st.sort === t.dataset.sort) st.dir *= -1; else { st.sort = t.dataset.sort; st.dir = t.dataset.num ? -1 : 1; }
      return render();
    }
    if (t.dataset.type) { state.all.type = t.dataset.type; return render(); }
    if (t.dataset.expand) { state.expanded[t.dataset.expand] = !state.expanded[t.dataset.expand]; return render(); }
    if (t.dataset.staff !== undefined) { state.tab = "staff"; render(); const el = document.getElementById("staff-" + t.dataset.staff); if (el) el.scrollIntoView({ block: "start" }); return; }
    if (t.dataset.key) return openDrawer(t.dataset.key);
  });
  document.addEventListener("input", e => {
    if (e.target.id === "q") { state.all.q = e.target.value; const pos = e.target.selectionStart; render(); const q = $("#q"); q.focus(); q.setSelectionRange(pos, pos); }
  });
  document.addEventListener("change", e => { if (e.target.id === "staffSel") { state.all.staff = e.target.value; render(); } });
  document.addEventListener("keydown", e => { if (e.key === "Escape") closeDrawer(); });

  const root = document.documentElement;
  root.dataset.theme = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  $("#themeBtn").addEventListener("click", () => { root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark"; });

  render();
})();
