'use strict';
/* Simple Memo — 단일 파일 PWA. 데이터: IndexedDB(로컬) + GitHub 비공개 저장소(동기화, 선택). */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
const dayKey = t => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const fmtFull = t => { const d = new Date(t); return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const fmtDay = k => { const [y, m, d] = k.split('-').map(Number); const w = '일월화수목금토'[new Date(y, m - 1, d).getDay()]; return `${y}년 ${m}월 ${d}일 (${w})`; };

/* ---------- base64 (UTF-8 안전) ---------- */
const bytesToB64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
const b64ToBytes = b => Uint8Array.from(atob(b.replace(/\s/g, '')), c => c.charCodeAt(0));
const b64enc = str => bytesToB64(new TextEncoder().encode(str));
const b64dec = b => new TextDecoder().decode(b64ToBytes(b));

/* ---------- IndexedDB ---------- */
const DB = (() => {
  let p;
  const open = () => p ||= new Promise((res, rej) => {
    const r = indexedDB.open('simplememo', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('memos', { keyPath: 'id' }); r.result.createObjectStore('kv'); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  const tx = async (store, mode, fn) => {
    const d = await open();
    return new Promise((res, rej) => {
      const t = d.transaction(store, mode); const req = fn(t.objectStore(store));
      t.oncomplete = () => res(req?.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
    });
  };
  return {
    all: () => tx('memos', 'readonly', s => s.getAll()),
    put: m => tx('memos', 'readwrite', s => { s.put(m); }),
    putMany: arr => tx('memos', 'readwrite', s => { arr.forEach(m => s.put(m)); }),
    get: k => tx('kv', 'readonly', s => s.get(k)),
    set: (k, v) => tx('kv', 'readwrite', s => { s.put(v, k); }),
    del: k => tx('kv', 'readwrite', s => { s.delete(k); }),
  };
})();

/* ---------- 암호화 비밀값 (API 키·GitHub 토큰) ----------
   암호문은 localStorage, 복호화 키는 추출 불가(non-extractable) CryptoKey로 IndexedDB에 보관. 외부 전송 없음. */
const Secrets = {
  async kek() {
    let k = await DB.get('kek');
    if (!k) { k = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']); await DB.set('kek', k); }
    return k;
  },
  async set(name, val) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await this.kek(), new TextEncoder().encode(val));
    localStorage.setItem('sm.secret.' + name, JSON.stringify({ iv: bytesToB64(iv), ct: bytesToB64(new Uint8Array(ct)) }));
  },
  async get(name) {
    const raw = localStorage.getItem('sm.secret.' + name); if (!raw) return null;
    try {
      const { iv, ct } = JSON.parse(raw);
      return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64ToBytes(iv) }, await this.kek(), b64ToBytes(ct)));
    } catch { return null; }
  },
  async del(name) {
    localStorage.removeItem('sm.secret.' + name);
    if (!Object.keys(localStorage).some(k => k.startsWith('sm.secret.'))) await DB.del('kek'); // 남은 비밀값이 없으면 키도 파기
  },
  has: name => !!localStorage.getItem('sm.secret.' + name),
};

/* ---------- 설정 ---------- */
const FONTS = {
  pretendard: "'Pretendard Variable',Pretendard,-apple-system,'Apple SD Gothic Neo','Malgun Gothic',system-ui,sans-serif",
  system: "-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Malgun Gothic','Noto Sans KR',system-ui,sans-serif",
  serif: "'AppleMyungjo','Nanum Myeongjo','Batang','Noto Serif KR',serif",
  mono: "ui-monospace,'D2Coding','SF Mono',Consolas,monospace",
};
const DEF = {
  userName: '나', autoAuthorTag: true, startMode: 'text', layout: 'list', desktopWidth: 'wide',
  sort: 'created', sortDir: 'asc',
  ts: { y: true, m: true, d: true, h: true, min: true }, hour12: false,
  fmt: { font: 'pretendard', size: 16, lh: 1.6, ls: 0, px: 14, py: 10 },
  presets: [
    { id: 'p1', label: '식사량', type: 'choice', options: '안 먹음,조금,보통,많이', unit: '', tag: '식사' },
    { id: 'p2', label: '수분섭취', type: 'number', options: '', unit: 'ml', tag: '수분' },
    { id: 'p3', label: '복약', type: 'check', options: '', unit: '', tag: '복약' },
    { id: 'p4', label: '오늘 할 일', type: 'checklist', options: '', unit: '', tag: '할일' },
  ],
  groups: [{ id: 'me', name: '나만의 메모', shared: false, repo: '' }],
  currentGroup: 'me', metaUpdatedAt: 0,
  sync: { enabled: false, repo: '', branch: 'main', mode: 'manual', debounce: 60, times: '08:00,20:00' },
  ai: { provider: 'claude', model: { claude: 'claude-sonnet-5-5', gemini: 'gemini-flash-latest' }, prompt: '' },
};
let S, SS = {}, memos = [];
const st = { tab: 'memo', selecting: false, sel: new Set(), editingId: null, images: [], dirty: false, q: '', from: '', to: '', calMonth: new Date(), calDay: null, scrollBottom: true, syncing: false };

const deepMerge = (a, b) => { for (const k in b) { if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object') deepMerge(a[k], b[k]); else a[k] = b[k]; } return a; };
const saveSettings = () => DB.set('settings', S);
const saveSS = () => DB.set('syncState', SS);
const curGroup = () => S.groups.find(g => g.id === S.currentGroup) || S.groups[0];
const groupOf = id => S.groups.find(g => g.id === id) || { id, name: id, shared: false, repo: '' };
const touchMeta = () => { S.metaUpdatedAt = Date.now(); };

/* ---------- 본문 정화·텍스트 ---------- */
const ALLOW = new Set(['P', 'DIV', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'MARK', 'H3', 'SPAN', 'TIME', 'UL', 'OL', 'LI']);
const DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'MATH', 'TEMPLATE', 'NOSCRIPT', 'IMG', 'VIDEO', 'AUDIO', 'LINK', 'META', 'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT']);
const CLS = new Set(['big', 'seg', 'segp', 'chk', 'on']);
function cleanNode(node) {
  for (const c of [...node.childNodes]) {
    if (c.nodeType === 3) continue;
    if (c.nodeType !== 1) { c.remove(); continue; }
    if (DROP.has(c.tagName)) { c.remove(); continue; }
    cleanNode(c);
    if (!ALLOW.has(c.tagName)) { c.replaceWith(...c.childNodes); continue; }
    const cls = [...c.classList].filter(x => CLS.has(x));
    for (const a of [...c.attributes]) c.removeAttribute(a.name);
    if (cls.length) c.className = cls.join(' ');
  }
}
const parseInert = html => new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html').body; // 스크립트 비활성 문서
function sanitize(html) { const b = parseInert(String(html ?? '')); cleanNode(b); return b.innerHTML; }
function textOf(html) {
  return parseInert(String(html).replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|h3|li)>/gi, '\n$&').replace(/<\/time>/gi, ' $&')).textContent.replace(/\n{3,}/g, '\n\n').trim();
}
const tcache = new Map();
function mtext(m) { const c = tcache.get(m.id); if (c && c.b === m.body) return c.t; const t = textOf(m.body); tcache.set(m.id, { b: m.body, t }); return t; }
const tagsOf = txt => [...new Set((txt.match(/#[\p{L}\p{N}_]+/gu) || []).map(x => x.slice(1)))];
const titleOf = m => (mtext(m).split('\n').find(l => l.trim()) || (m.images?.length ? '(사진)' : '(빈 메모)')).trim().slice(0, 80);
const previewOf = m => { const ls = mtext(m).split('\n').filter(l => l.trim()); return ls.slice(1).join(' ').slice(0, 140); };
const textToHtml = txt => esc(txt); // 본문은 white-space:pre-wrap 이라 줄바꿈 그대로 유지

function fmtTs(ms) {
  const d = new Date(ms), t = S.ts;
  const date = [t.y && d.getFullYear(), t.m && pad(d.getMonth() + 1), t.d && pad(d.getDate())].filter(Boolean).join('.');
  let time = '';
  if (t.h) {
    let H = d.getHours(), ap = '';
    if (S.hour12) { ap = H < 12 ? 'AM ' : 'PM '; H = H % 12 || 12; }
    time = ap + pad(H) + (t.min ? ':' + pad(d.getMinutes()) : '시');
  } else if (t.min) time = pad(d.getMinutes()) + '분';
  return [date, time].filter(Boolean).join(' ');
}

/* ---------- 메모 모델 ---------- */
function finalizeTags(m) {
  const g = groupOf(m.groupId), tags = tagsOf(mtext(m));
  const at = (m.author || '').trim().replace(/\s+/g, '_');
  if (g.shared && S.autoAuthorTag && at && !tags.includes(at)) tags.push(at);
  m.tags = [...new Set([...tags, ...(m.extraTags || [])])];
}
function newMemo(body, extra = {}) {
  const now = Date.now();
  const m = { id: uid(), groupId: S.currentGroup, body: sanitize(body), createdAt: now, updatedAt: now, author: S.userName, images: [], eventDate: null, deleted: false, ...extra };
  finalizeTags(m); return m;
}
const IMG_RE = /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/;
function ingest(x) { // 외부(동기화·가져오기) 데이터 검증 — 신뢰 경계
  if (!x || typeof x !== 'object' || typeof x.id !== 'string' || !x.id || typeof x.groupId !== 'string') return null;
  const num = v => (Number.isFinite(+v) ? +v : Date.now());
  const m = {
    id: x.id.slice(0, 80), groupId: x.groupId.slice(0, 80), body: sanitize(typeof x.body === 'string' ? x.body : ''),
    createdAt: num(x.createdAt), updatedAt: num(x.updatedAt), author: typeof x.author === 'string' ? x.author.slice(0, 40) : '',
    images: Array.isArray(x.images) ? x.images.filter(s => typeof s === 'string' && IMG_RE.test(s)) : [],
    eventDate: typeof x.eventDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x.eventDate) ? x.eventDate : null,
    deleted: !!x.deleted,
    extraTags: Array.isArray(x.extraTags) ? x.extraTags.filter(t => typeof t === 'string').map(t => t.slice(0, 40)) : undefined,
  };
  if (!m.extraTags) delete m.extraTags;
  finalizeTags(m); return m;
}
/** 항목별 최종수정(updatedAt) 우선 병합. 반환: merged(전체), pulled(원격이 더 새로운 것) */
function mergeLists(local, remote) {
  const map = new Map(local.map(m => [m.id, m])), pulled = [];
  for (const r of remote) { const l = map.get(r.id); if (!l || r.updatedAt > l.updatedAt) { map.set(r.id, r); pulled.push(r); } }
  return { merged: [...map.values()], pulled };
}
function mergeBody(list, mode, shared) {
  const sorted = [...list].sort((a, b) => a.createdAt - b.createdAt);
  const body = sorted.map(m => {
    const t = `<time>${esc(fmtTs(m.createdAt))}${shared && m.author ? ' · ' + esc(m.author) : ''}</time>`;
    if (mode === 'column') return `<div class="seg">${t}<div>${m.body}</div></div>`;
    if (mode === 'prefix') return `<div class="segp">${t}${m.body}</div>`;
    return `<div>${m.body}</div>`;
  }).join('');
  return {
    body, createdAt: sorted[0].createdAt, images: sorted.flatMap(m => m.images || []),
    eventDate: sorted.find(m => m.eventDate)?.eventDate || null, extraTags: [...new Set(sorted.flatMap(m => m.tags || []))],
  };
}
function replaceLocal(m) { const i = memos.findIndex(x => x.id === m.id); i < 0 ? memos.push(m) : (memos[i] = m); }
async function upsert(m, touch = true) {
  if (touch) m.updatedAt = Date.now();
  replaceLocal(m); await DB.put(m); onLocalChange();
}
async function upsertMany(arr) { const now = Date.now(); arr.forEach(m => { m.updatedAt = now; replaceLocal(m); }); await DB.putMany(arr); onLocalChange(); }
const tombstone = m => Object.assign(m, { deleted: true, body: '', images: [], tags: [], extraTags: [] }); // shortcut: 삭제 기록은 영구 보관(동기화용), 수만 건 이상 쌓이면 오래된 삭제기록 정리 기능 추가

/* ---------- 목록 필터·정렬 ---------- */
function filtered(list) {
  let arr = list.filter(m => !m.deleted && m.groupId === S.currentGroup);
  const q = st.q.trim().toLowerCase();
  if (q) {
    const terms = q.split(/\s+/);
    arr = arr.filter(m => {
      const txt = mtext(m).toLowerCase();
      return terms.every(t => t.startsWith('#') && t.length > 1 ? m.tags.some(x => x.toLowerCase() === t.slice(1)) : txt.includes(t));
    });
  }
  if (st.from) arr = arr.filter(m => dayKey(m.createdAt) >= st.from);
  if (st.to) arr = arr.filter(m => dayKey(m.createdAt) <= st.to);
  return sortMemos(arr);
}
function sortMemos(arr) {
  const dir = S.sortDir === 'asc' ? 1 : -1;
  const key = { created: m => m.createdAt, updated: m => m.updatedAt, event: m => m.eventDate || '', title: m => titleOf(m) }[S.sort] || (m => m.createdAt);
  return arr.sort((a, b) => { const x = key(a), y = key(b); return ((x < y ? -1 : x > y ? 1 : 0) * dir) || (a.createdAt - b.createdAt); });
}

/* ---------- 렌더링 ---------- */
function memoHTML(m, g) {
  const sel = st.sel.has(m.id);
  return `<div class="memo${sel ? ' sel' : ''}${st.editingId === m.id ? ' cur' : ''}" data-id="${esc(m.id)}">
${st.selecting ? `<input type="checkbox" class="chk-box" ${sel ? 'checked' : ''} tabindex="-1" aria-label="선택">` : ''}
<div class="body"><div class="content full clamp">${m.body}</div><div class="content sum clamp"><span class="ttl">${esc(titleOf(m))}</span><span class="pv">${esc(previewOf(m))}</span></div>
${m.images?.length ? `<div class="thumbs">${m.images.map(src => `<img src="${src}" alt="첨부 사진" loading="lazy">`).join('')}</div>` : ''}</div>
${m.tags?.length ? `<div class="tags">${m.tags.map(t => `<button class="chip tagc" data-tag="${esc(t)}">#${esc(t)}</button>`).join('')}</div>` : ''}
<div class="meta">${g.shared && m.author ? `<span class="author">${esc(m.author)}</span>` : ''}${m.eventDate ? `<span class="ev">📅 ${m.eventDate}</span>` : ''}<span>${esc(fmtTs(m.createdAt))}</span></div></div>`;
}
function renderList() {
  const pane = $('#listPane'), list = $('#memoList'), g = curGroup(), arr = filtered(memos);
  pane.classList.toggle('cards', S.layout === 'card');
  pane.classList.toggle('selecting', st.selecting);
  if (!arr.length) { list.innerHTML = `<div class="empty">${st.q || st.from || st.to ? '조건에 맞는 메모가 없습니다' : '첫 메모를 입력해 보세요'}</div>`; return; }
  const sep = S.sort === 'created' || S.sort === 'updated';
  let html = '', last = '';
  for (const m of arr) {
    const dk = dayKey(S.sort === 'updated' ? m.updatedAt : m.createdAt);
    if (sep && dk !== last) { html += `<div class="daysep">${fmtDay(dk)}</div>`; last = dk; }
    html += memoHTML(m, g);
  }
  list.innerHTML = html;
  if (st.scrollBottom) { pane.scrollTop = S.sortDir === 'asc' ? pane.scrollHeight : 0; st.scrollBottom = false; }
}
function renderTagChips() {
  const cnt = {};
  memos.forEach(m => { if (!m.deleted && m.groupId === S.currentGroup) m.tags.forEach(t => cnt[t] = (cnt[t] || 0) + 1); });
  const q = st.q.trim();
  $('#tagChips').innerHTML = Object.entries(cnt).sort((a, b) => b[1] - a[1]).slice(0, 40)
    .map(([t, n]) => `<button class="chip${q === '#' + t ? ' on' : ''}" data-tag="${esc(t)}">#${esc(t)} ${n}</button>`).join('');
}
function renderCal() {
  const y = st.calMonth.getFullYear(), mo = st.calMonth.getMonth(), g = curGroup();
  $('#calTitle').textContent = `${y}년 ${mo + 1}월`;
  const by = {}, mine = memos.filter(m => !m.deleted && m.groupId === S.currentGroup);
  for (const m of mine) {
    (by[dayKey(m.createdAt)] ||= { n: 0, ev: [] }).n++;
    if (m.eventDate) (by[m.eventDate] ||= { n: 0, ev: [] }).ev.push(titleOf(m));
  }
  const first = new Date(y, mo, 1).getDay(), today = dayKey(Date.now());
  let html = [...'일월화수목금토'].map(d => `<div class="dow">${d}</div>`).join('');
  for (let i = 0; i < 42; i++) {
    const d = new Date(y, mo, 1 - first + i), k = dayKey(d), b = by[k];
    html += `<button class="day${d.getMonth() !== mo ? ' out' : ''}${k === today ? ' today' : ''}${k === st.calDay ? ' on' : ''}" data-k="${k}" aria-label="${fmtDay(k)} 메모 ${b?.n || 0}개"><span>${d.getDate()}</span>${b?.n ? `<span class="n">${b.n}</span>` : ''}${(b?.ev || []).slice(0, 2).map(t => `<span class="e">📅 ${esc(t)}</span>`).join('')}</button>`;
  }
  $('#calGrid').innerHTML = html;
  const box = $('#calDay');
  if (!st.calDay) { box.innerHTML = '<div class="empty">날짜를 누르면 그날의 메모와 일정이 보입니다</div>'; return; }
  const arr = sortMemos(mine.filter(m => dayKey(m.createdAt) === st.calDay || m.eventDate === st.calDay));
  box.innerHTML = `<div class="daysep">${fmtDay(st.calDay)}</div>` + (arr.map(m => memoHTML(m, g)).join('') || '<div class="empty">메모 없음</div>');
}
function updateActionBar() {
  const range = !!(st.from || st.to), n = st.sel.size;
  $('#actionBar').classList.toggle('hidden', !(st.selecting || range));
  document.querySelectorAll('.sel-only').forEach(b => b.classList.toggle('hidden', !st.selecting));
  $('#selInfo').textContent = st.selecting ? `${n}개 선택` : `기간 내 ${filtered(memos).length}개`;
  $('#actAI').disabled = st.selecting ? n === 0 : !range;
  $('#actAI').style.opacity = $('#actAI').disabled ? .5 : 1;
  $('#btnSelect').classList.toggle('on', st.selecting);
}
function render() {
  if (st.tab === 'memo') renderList(); else renderCal();
  if (!$('#filterBar').classList.contains('hidden')) renderTagChips();
  updateActionBar(); updateSyncDot();
}
function renderGroupSel() {
  $('#groupSel').innerHTML = S.groups.map(g => `<option value="${esc(g.id)}"${g.id === S.currentGroup ? ' selected' : ''}>${g.shared ? '👥 ' : ''}${esc(g.name)}</option>`).join('');
  $('#editor').dataset.ph = matchMedia('(min-width:900px)').matches ? `${curGroup().name}에 바로 입력하세요  #태그  (Ctrl+Enter 저장)` : '메모 입력…  #태그';
}
function renderPresets() {
  $('#presetBar').innerHTML = S.presets.map(p => `<button class="chip" data-p="${esc(p.id)}">${p.type === 'check' ? '✅ ' : p.type === 'checklist' ? '☑ ' : ''}${esc(p.label)}</button>`).join('');
  $('#presetBar').classList.toggle('hidden', !S.presets.length);
}
function applySettings() {
  const r = document.documentElement.style, f = S.fmt;
  r.setProperty('--f-font', FONTS[f.font] || FONTS.pretendard); r.setProperty('--f-size', f.size + 'px'); r.setProperty('--f-lh', f.lh);
  r.setProperty('--f-ls', f.ls + 'px'); r.setProperty('--f-px', f.px + 'px'); r.setProperty('--f-py', f.py + 'px');
  $('#composer').className = $('#composer').className.replace(/\bw-\w+/g, '').trim() + ' w-' + S.desktopWidth;
  $('#sortSel').value = S.sort;
  $('#sortDir').textContent = S.sortDir === 'asc' ? '↑ 오래된→최신' : '↓ 최신→오래된';
  $('#btnView').textContent = S.layout === 'card' ? '☰' : '▦';
  $('#btnSync').classList.toggle('hidden', !S.sync.enabled);
  renderGroupSel(); renderPresets();
}

/* ---------- 공용 UI ---------- */
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2200); }
function sheet(title, bodyHTML, cls = '') {
  const wrap = document.createElement('div'); wrap.className = 'modal ' + cls;
  wrap.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}">${title ? `<h2>${esc(title)}</h2>` : ''}${bodyHTML}</div>`;
  $('#modalRoot').append(wrap);
  const onKey = e => { if (e.key === 'Escape') close(); };
  const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey); };
  wrap.addEventListener('click', e => { if (e.target === wrap || e.target.closest('[data-x]')) close(); });
  document.addEventListener('keydown', onKey);
  return { el: wrap.querySelector('.sheet'), close };
}
const confirmSheet = (msg, ok = '확인') => new Promise(res => {
  const s = sheet('', `<p>${esc(msg)}</p><div class="row"><button class="btn" data-x>취소</button><button class="btn pri" id="cOk">${esc(ok)}</button></div>`);
  s.el.querySelector('#cOk').onclick = () => { s.close(); res(true); };
  const obs = new MutationObserver(() => { if (!s.el.isConnected) { obs.disconnect(); res(false); } }); obs.observe($('#modalRoot'), { childList: true });
});
function viewImage(src) { const s = sheet('', `<img src="${src}" alt="사진 크게 보기">`, 'viewer'); s.el.style.background = 'none'; s.el.onclick = s.close; }
function download(name, text, type = 'application/json') {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
async function shareText(text) {
  if (navigator.share) { try { await navigator.share({ text }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(text); toast('클립보드에 복사됨'); } catch { toast('복사 실패'); }
}
const memoPlain = m => `[${fmtTs(m.createdAt)}]${curGroup().shared && m.author ? ' ' + m.author : ''}\n${mtext(m)}`;

/* ---------- 작성기 ---------- */
const editor = $('#editor');
function insertText(text) {
  editor.focus();
  const s = getSelection();
  if (s.rangeCount && editor.contains(s.anchorNode)) document.execCommand('insertText', false, text);
  else editor.append(document.createTextNode(text));
  onEditorInput();
}
function onEditorInput() {
  st.dirty = true;
  if (!st.editingId) localStorage.setItem('sm.draft', editor.innerHTML);
}
function renderAttach() {
  $('#attachBox').innerHTML = st.images.map((src, i) => `<div class="a"><img src="${src}" alt="첨부 ${i + 1}"><button class="x" data-i="${i}" aria-label="첨부 삭제">✕</button><button class="ocr" data-i="${i}">OCR</button></div>`).join('');
}
function resetComposer() {
  st.editingId = null; st.images = []; st.dirty = false;
  editor.innerHTML = ''; $('#evDate').value = ''; localStorage.removeItem('sm.draft');
  $('#editLabel').textContent = '새 메모';
  $('#btnDelOne').classList.add('hidden'); $('#btnShareOne').classList.add('hidden');
  $('#composer').classList.remove('expanded');
  renderAttach();
}
async function persistEditing() { // 편집 중인 메모를 닫지 않고 저장
  const m = memos.find(x => x.id === st.editingId); if (!m) return;
  m.body = sanitize(editor.innerHTML); m.images = st.images; m.eventDate = $('#evDate').value || null; finalizeTags(m);
  await upsert(m); st.dirty = false;
}
async function saveComposer() {
  const html = sanitize(editor.innerHTML);
  if (!textOf(html) && !st.images.length) { if (st.editingId) resetComposer(); render(); return; }
  if (st.editingId) { await persistEditing(); toast('저장됨'); }
  else { await upsert(newMemo(html, { images: st.images, eventDate: $('#evDate').value || null }), false); st.scrollBottom = S.sortDir === 'asc'; }
  resetComposer(); render(); editor.focus({ preventScroll: true });
}
async function openMemo(id) {
  if (st.tab !== 'memo') setTab('memo');
  if (st.dirty && st.editingId && st.editingId !== id) await persistEditing();
  const m = memos.find(x => x.id === id); if (!m) return;
  st.editingId = id; st.images = [...(m.images || [])]; st.dirty = false;
  editor.innerHTML = m.body; $('#evDate').value = m.eventDate || '';
  $('#editLabel').textContent = `${fmtTs(m.createdAt)} 작성${curGroup().shared && m.author ? ' · ' + m.author : ''} · 편집 중`;
  $('#btnDelOne').classList.remove('hidden'); $('#btnShareOne').classList.remove('hidden');
  if (!matchMedia('(min-width:900px)').matches) $('#composer').classList.add('expanded');
  renderAttach(); render();
  editor.focus({ preventScroll: true });
  const r = document.createRange(); r.selectNodeContents(editor); r.collapse(false); getSelection().removeAllRanges(); getSelection().addRange(r);
}
async function deleteMemos(ids) {
  const arr = ids.map(id => memos.find(m => m.id === id)).filter(Boolean);
  if (!await confirmSheet(`${arr.length}개 메모를 삭제할까요?`, '삭제')) return false;
  arr.forEach(tombstone); await upsertMany(arr); return true;
}

/* 이미지·OCR */
function resizeImage(file, max = 1600, q = 0.75) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      res(c.toDataURL('image/jpeg', q));
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('이미지를 읽을 수 없습니다')); };
    img.src = url;
  });
}
async function addImages(files) {
  for (const f of files) { if (!f.type.startsWith('image/')) continue; try { st.images.push(await resizeImage(f)); } catch (e) { toast(e.message); } }
  st.dirty = true; renderAttach();
}
let tessP;
const loadTess = () => tessP ||= new Promise((res, rej) => {
  const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
  s.onload = () => res(window.Tesseract); s.onerror = () => { tessP = null; rej(new Error('OCR 엔진을 불러오지 못했습니다 (첫 사용 시 인터넷 필요)')); };
  document.head.append(s);
});
async function runOCR(i, btn) {
  btn.textContent = '인식 중…'; btn.disabled = true;
  try {
    const T = await loadTess();
    const { data } = await T.recognize(st.images[i], 'kor+eng');
    const text = data.text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    if (text) insertText((mtext({ id: '_', body: editor.innerHTML }) ? '\n' : '') + text); else toast('인식된 글자가 없습니다');
  } catch (e) { toast(e.message || 'OCR 실패'); }
  btn.textContent = 'OCR'; btn.disabled = false;
}

/* 음성 입력 (Web Speech API) */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null;
function vstatus(msg, isErr) { const v = $('#vstatus'); v.textContent = msg || ''; v.classList.toggle('hidden', !msg); v.dataset.err = isErr ? '1' : ''; }
function toggleMic() {
  if (rec) { rec.stop(); return; }
  if (!SR) { vstatus('이 브라우저는 음성 인식을 지원하지 않습니다 (Chrome·Safari 권장)', true); return; }
  rec = new SR(); rec.lang = 'ko-KR'; rec.continuous = true; rec.interimResults = true;
  rec.onresult = e => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) insertText(r[0].transcript.trim() + ' '); else interim += r[0].transcript;
    }
    vstatus('🎙 ' + (interim || '듣는 중…'));
  };
  rec.onerror = e => vstatus(e.error === 'not-allowed' || e.error === 'service-not-allowed' ? '마이크 권한이 필요합니다. 🎤 버튼을 눌러 다시 시도하세요' : e.error === 'no-speech' ? '음성이 감지되지 않았습니다' : '음성 인식 오류: ' + e.error, true);
  rec.onend = () => { rec = null; $('#btnMic').classList.remove('rec'); if (!$('#vstatus').dataset.err) vstatus(''); };
  try { rec.start(); $('#btnMic').classList.add('rec'); vstatus('🎙 듣는 중…'); } catch (e) { rec = null; vstatus('음성 인식을 시작할 수 없습니다: ' + e.message, true); }
}

/* 서식 툴바 (선택 후 우클릭/길게 누르기) */
const fmtbar = $('#fmtbar'); let savedRange = null;
const coarse = matchMedia('(pointer:coarse)');
function showFmt(x, y) {
  fmtbar.classList.remove('hidden');
  const w = fmtbar.offsetWidth, h = fmtbar.offsetHeight;
  fmtbar.style.left = Math.max(6, Math.min(innerWidth - w - 6, x - w / 2)) + 'px';
  fmtbar.style.top = Math.max(6, Math.min(innerHeight - h - 6, y)) + 'px';
}
const hideFmt = () => fmtbar.classList.add('hidden');
function selInEditor() { const s = getSelection(); return s.rangeCount && !s.isCollapsed && editor.contains(s.anchorNode) ? s.getRangeAt(0) : null; }
document.addEventListener('selectionchange', () => {
  const r = selInEditor();
  if (!r) { if (!fmtbar.contains(document.activeElement)) hideFmt(); return; }
  savedRange = r.cloneRange();
  if (coarse.matches) { const b = r.getBoundingClientRect(); showFmt(b.left + b.width / 2, b.bottom + 34); } // 모바일: 기본 메뉴 아래에 표시
});
editor.addEventListener('contextmenu', e => {
  const r = selInEditor(); if (!r) return;
  e.preventDefault(); savedRange = r.cloneRange(); showFmt(e.clientX, e.clientY + 8);
});
fmtbar.addEventListener('pointerdown', e => e.preventDefault()); // 선택 영역 유지
fmtbar.addEventListener('click', e => {
  const f = e.target.closest('button')?.dataset.f; if (!f || !savedRange) return;
  const s = getSelection(); s.removeAllRanges(); s.addRange(savedRange);
  const box = document.createElement('div'); box.append(savedRange.cloneContents());
  const inner = sanitize(box.innerHTML);
  if (f === 'bold') document.execCommand('bold');
  else if (f === 'h3') document.execCommand('formatBlock', false, s.anchorNode.parentElement?.closest('h3') ? '<div>' : '<h3>');
  else if (f === 'mark') document.execCommand('insertHTML', false, `<mark>${inner}</mark>`);
  else if (f === 'big') document.execCommand('insertHTML', false, `<span class="big">${inner}</span>`);
  else if (f === 'clear') document.execCommand('insertHTML', false, esc(box.textContent));
  else if (f === 'move') { hideFmt(); moveSelection(inner, savedRange); return; }
  hideFmt(); onEditorInput();
});
function memoPicker(excludeId) {
  return filtered(memos).filter(m => m.id !== excludeId).reverse().slice(0, 200)
    .map(m => `<button data-id="${esc(m.id)}"><b>${esc(titleOf(m))}</b><small>${esc(fmtTs(m.createdAt))} · ${esc(previewOf(m).slice(0, 60))}</small></button>`).join('');
}
function moveSelection(inner, range) {
  const s = sheet('선택한 내용 보내기', `
<label class="opt"><input type="radio" name="mv" value="move" checked> 잘라서 이동</label>
<label class="opt"><input type="radio" name="mv" value="copy"> 복사</label>
<label class="opt"><input type="checkbox" id="mvTs" checked> 붙일 때 현재 시각 표시</label>
<div class="row" style="justify-content:flex-start"><button class="btn pri" id="mvNew">＋ 새 메모로 분리</button></div>
<p class="note">또는 합칠 메모 선택</p><div class="pick">${memoPicker(st.editingId) || '<div class="empty">다른 메모가 없습니다</div>'}</div>
<div class="row"><button class="btn" data-x>취소</button></div>`);
  const done = async target => {
    const move = s.el.querySelector('[name=mv]:checked').value === 'move';
    const piece = s.el.querySelector('#mvTs').checked ? `<div class="segp"><time>${esc(fmtTs(Date.now()))}</time>${inner}</div>` : `<div>${inner}</div>`;
    if (target) { target.body = sanitize(target.body + piece); finalizeTags(target); await upsert(target); }
    else await upsert(newMemo(inner), false);
    if (move) {
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range); document.execCommand('delete');
      onEditorInput(); if (st.editingId) await persistEditing();
    }
    s.close(); render(); toast(target ? '메모에 합쳤습니다' : '새 메모로 분리했습니다');
  };
  s.el.querySelector('#mvNew').onclick = () => done(null);
  s.el.querySelector('.pick').onclick = e => { const b = e.target.closest('[data-id]'); if (b) done(memos.find(m => m.id === b.dataset.id)); };
}

/* 프리셋 퀵버튼 */
async function quickMemo(text, p) {
  await upsert(newMemo(esc(text) + (p.tag ? ` #${esc(p.tag)}` : '')), false);
  st.scrollBottom = S.sortDir === 'asc'; render(); toast(`${text} — 기록됨`);
}
function handlePreset(p) {
  const opts = String(p.options || '').split(',').map(x => x.trim()).filter(Boolean);
  if (p.type === 'check') return quickMemo(`✅ ${p.label} 완료`, p);
  if (p.type === 'checklist') {
    const items = opts.length ? opts : ['', ''];
    editor.focus();
    document.execCommand('insertHTML', false, `<h3>${esc(p.label)}</h3>` + items.map(o => `<div class="chk">${esc(o) || '<br>'}</div>`).join('') + (p.tag ? `<div>#${esc(p.tag)}</div>` : ''));
    return onEditorInput();
  }
  if (p.type === 'choice') {
    const s = sheet(p.label, `<div class="pick">${opts.map((o, i) => `<button data-i="${i}">${esc(o)}</button>`).join('')}</div><div class="row"><button class="btn" data-x>취소</button></div>`);
    s.el.querySelector('.pick').onclick = e => { const b = e.target.closest('[data-i]'); if (b) { s.close(); quickMemo(`${p.label}: ${opts[b.dataset.i]}`, p); } };
    return;
  }
  const s = sheet(p.label, `<div class="f" style="border:0"><span>값</span><span class="inl"><input type="number" inputmode="decimal" id="pv" autofocus> ${esc(p.unit || '')}</span></div><div class="row"><button class="btn" data-x>취소</button><button class="btn pri" id="pOk">기록</button></div>`);
  const inp = s.el.querySelector('#pv'); setTimeout(() => inp.focus(), 50);
  const ok = () => { if (inp.value === '') return; s.close(); quickMemo(`${p.label}: ${inp.value}${p.unit || ''}`, p); };
  s.el.querySelector('#pOk').onclick = ok; inp.onkeydown = e => { if (e.key === 'Enter') ok(); };
}

/* ---------- 선택·병합 ---------- */
function setSelecting(on) { st.selecting = on; if (!on) st.sel.clear(); render(); }
function toggleSel(id) { st.sel.has(id) ? st.sel.delete(id) : st.sel.add(id); render(); }
function openMerge() {
  const list = [...st.sel].map(id => memos.find(m => m.id === id)).filter(Boolean);
  if (list.length < 2) return toast('2개 이상 선택하세요');
  const s = sheet('메모 병합', `<p class="note">${list.length}개 메모를 작성시간 순서로 하나로 합칩니다.</p>
<label class="opt"><input type="radio" name="mts" value="prefix" checked> 작성시간을 각 내용 맨 앞에 표시</label>
<label class="opt"><input type="radio" name="mts" value="column"> 작성시간을 왼쪽 열에 정렬해 표시</label>
<label class="opt"><input type="radio" name="mts" value="none"> 작성시간 표시 안 함</label>
<label class="opt"><input type="checkbox" id="mDel" checked> 병합 후 원본 메모 삭제</label>
<div class="row"><button class="btn" data-x>취소</button><button class="btn pri" id="mOk">병합</button></div>`);
  s.el.querySelector('#mOk').onclick = async () => {
    const mb = mergeBody(list, s.el.querySelector('[name=mts]:checked').value, curGroup().shared);
    const m = newMemo(mb.body, mb);
    const del = s.el.querySelector('#mDel').checked;
    if (del) list.forEach(tombstone);
    await upsertMany(del ? [m, ...list] : [m]);
    s.close(); setSelecting(false); toast('병합했습니다');
  };
}

/* ---------- AI 요약 (BYOK, 브라우저 → 제공자 직접 호출) ---------- */
const AI_INFO = {
  claude: { name: 'Claude', keyUrl: 'https://console.anthropic.com/settings/keys', ph: 'sk-ant-...' },
  gemini: { name: 'Gemini', keyUrl: 'https://aistudio.google.com/app/apikey', ph: 'AIza...' },
};
const AI_PROMPTS = {
  general: '아래 메모들을 시간순으로 취합해 한국어로 요약하세요. 핵심 내용, 결정·할 일, 반복되는 주제를 구분해 간결한 글머리표로 정리하세요. 메모에 없는 내용은 추측하지 마세요.',
  care: '아래는 간병·건강 관련 기록입니다. 날짜별로 식사량·수분섭취·복약·특이사항을 정리하고, 기간 전체의 추세와 주의가 필요한 변화를 별도로 요약하세요. 기록에 없는 수치는 만들지 말고 "기록 없음"으로 표시하세요. 의학적 판단은 하지 마세요.',
  todo: '아래 메모들에서 할 일, 약속, 마감일을 모두 추출해 체크리스트로 정리하세요. 완료 표시가 있는 항목은 따로 모으세요.',
};
class AIError extends Error {}
async function aiHttpError(r, p) {
  let msg = ''; try { const j = await r.json(); msg = j.error?.message || ''; } catch { /* 본문 없음 */ }
  const s = r.status;
  if (s === 401 || s === 403 || (s === 400 && /api.?key/i.test(msg))) return new AIError('API 키가 올바르지 않거나 권한이 없습니다. 설정 › AI 요약에서 키를 확인하세요.');
  if (s === 429) return new AIError('할당량 또는 요청 한도를 초과했습니다. 잠시 후 다시 시도하거나 계정의 사용 한도·결제 상태를 확인하세요.');
  if (s === 404) return new AIError(`모델(${S.ai.model[p]})을 찾을 수 없습니다. 설정 › AI 요약에서 '연결 테스트'로 모델 목록을 불러와 선택하세요.`);
  if (s === 529 || s === 503) return new AIError('제공자 서버가 혼잡합니다. 잠시 후 다시 시도하세요.');
  return new AIError(`요청 실패 (${s}) ${msg}`);
}
async function* sse(body) {
  const rd = body.pipeThrough(new TextDecoderStream()).getReader(); let buf = '';
  for (;;) {
    const { value, done } = await rd.read(); if (done) break;
    buf += value; let m;
    while ((m = /\r?\n\r?\n/.exec(buf))) {
      const chunk = buf.slice(0, m.index); buf = buf.slice(m.index + m[0].length);
      const data = chunk.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5).trimStart()).join('\n');
      if (data && data !== '[DONE]') yield data;
    }
  }
}
async function* streamAI(prompt, system, signal) {
  const p = S.ai.provider, key = await Secrets.get(p), model = S.ai.model[p];
  if (!key) throw new AIError(`${AI_INFO[p].name} API 키가 없습니다. 설정 › AI 요약에서 키를 등록하세요.`);
  let r;
  try {
    r = p === 'claude'
      ? await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', signal, headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' }, body: JSON.stringify({ model, max_tokens: 4096, stream: true, system, messages: [{ role: 'user', content: prompt }] }) })
      : await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, { method: 'POST', signal, headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: prompt }] }] }) });
  } catch (e) { if (e.name === 'AbortError') throw e; throw new AIError('네트워크 오류입니다. 인터넷 연결을 확인하세요.'); }
  if (!r.ok) throw await aiHttpError(r, p);
  for await (const data of sse(r.body)) {
    let j; try { j = JSON.parse(data); } catch { continue; }
    if (p === 'claude') {
      if (j.type === 'content_block_delta' && j.delta?.type === 'text_delta') yield j.delta.text;
      else if (j.type === 'error') throw new AIError(j.error?.type === 'overloaded_error' ? '제공자 서버가 혼잡합니다. 잠시 후 다시 시도하세요.' : (j.error?.message || 'AI 오류'));
    } else {
      if (j.error) throw new AIError(j.error.message || 'AI 오류');
      const t = (j.candidates?.[0]?.content?.parts || []).filter(x => !x.thought).map(x => x.text || '').join('');
      if (t) yield t;
    }
  }
}
async function aiTest(p) {
  const key = await Secrets.get(p); if (!key) throw new AIError('저장된 키가 없습니다');
  const r = p === 'claude'
    ? await fetch('https://api.anthropic.com/v1/models?limit=100', { headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' } })
    : await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': key } });
  if (!r.ok) throw await aiHttpError(r, p);
  const j = await r.json();
  return p === 'claude' ? (j.data || []).map(m => m.id)
    : (j.models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent')).map(m => m.name.replace(/^models\//, ''));
}
function aiTargets() {
  const list = st.selecting && st.sel.size ? [...st.sel].map(id => memos.find(m => m.id === id)).filter(Boolean) : filtered(memos);
  return [...list].sort((a, b) => a.createdAt - b.createdAt);
}
function buildPrompt(list, instruction) {
  const shared = curGroup().shared;
  const items = list.map(m => {
    const lines = mtext(m).split('\n'); const title = titleOf(m);
    const rest = lines.slice(lines.findIndex(l => l.trim()) + 1).join('\n').trim();
    return `[작성일] ${fmtFull(m.createdAt)}${shared && m.author ? ` (작성자: ${m.author})` : ''}${m.eventDate ? ` [일정일] ${m.eventDate}` : ''}\n[제목] ${title}\n[본문]\n${rest || '(제목만 있음)'}${m.tags.length ? `\n[태그] ${m.tags.map(t => '#' + t).join(' ')}` : ''}`;
  }).join('\n\n---\n\n');
  const period = list.length ? `${fmtFull(list[0].createdAt)} ~ ${fmtFull(list[list.length - 1].createdAt)}` : '';
  return `${instruction}\n\n<memos count="${list.length}" period="${period}">\n${items}\n</memos>`;
}
function openAI() {
  const list = aiTargets(); if (!list.length) return toast('요약할 메모가 없습니다');
  const p = S.ai.provider;
  const s = sheet('AI로 취합 요약', `
<p class="note">${list.length}개 메모 · ${fmtFull(list[0].createdAt)} ~ ${fmtFull(list[list.length - 1].createdAt)} · ${AI_INFO[p].name} (${esc(S.ai.model[p])})<br>
메모 본문은 이 기기에서 ${AI_INFO[p].name} API로 직접 전송됩니다.${Secrets.has(p) ? '' : ' <b style="color:var(--danger)">API 키 미등록</b>'}</p>
<div class="f" style="border:0"><span>요약 방식</span><select id="aiKind"><option value="general">일반 요약</option><option value="care">간병·건강 기록 리포트</option><option value="todo">할 일 추출</option><option value="custom">직접 입력</option></select></div>
<textarea id="aiInst" rows="3" style="width:100%;border:1px solid var(--line);background:var(--bg);border-radius:8px;padding:8px"></textarea>
<div class="row"><button class="btn" data-x>닫기</button><button class="btn pri" id="aiGo">요약 시작</button></div>
<div class="ai-out hidden" id="aiOut" aria-live="polite"></div><div class="ai-err hidden" id="aiErr"></div>
<div class="row hidden" id="aiDone"><button class="btn" id="aiCopy">클립보드 복사</button><button class="btn pri" id="aiSave">새 메모로 저장</button></div>`);
  const $s = q => s.el.querySelector(q), kind = $s('#aiKind'), inst = $s('#aiInst');
  kind.value = S.ai.prompt ? 'custom' : 'general';
  const setInst = () => { inst.value = kind.value === 'custom' ? (S.ai.prompt || AI_PROMPTS.general) : AI_PROMPTS[kind.value]; };
  setInst(); kind.onchange = setInst;
  let ctrl = null, text = '';
  $s('#aiGo').onclick = async () => {
    if (ctrl) { ctrl.abort(); return; }
    if (kind.value === 'custom') { S.ai.prompt = inst.value; saveSettings(); }
    const out = $s('#aiOut'), err = $s('#aiErr');
    out.classList.remove('hidden'); err.classList.add('hidden'); $s('#aiDone').classList.add('hidden');
    out.textContent = ''; text = ''; ctrl = new AbortController(); $s('#aiGo').textContent = '중지';
    try {
      for await (const t of streamAI(buildPrompt(list, inst.value), '당신은 개인 메모를 정리하는 비서입니다. 한국어로, 메모에 근거한 내용만 간결하게 작성합니다.', ctrl.signal)) {
        text += t; out.textContent = text; out.scrollTop = out.scrollHeight;
      }
      if (!text) throw new AIError('응답이 비어 있습니다. 모델 설정을 확인하세요.');
      $s('#aiDone').classList.remove('hidden');
    } catch (e) {
      if (e.name === 'AbortError') { if (text) $s('#aiDone').classList.remove('hidden'); }
      else { err.textContent = e.message; err.classList.remove('hidden'); }
    }
    ctrl = null; $s('#aiGo').textContent = '다시 요약';
  };
  $s('#aiCopy').onclick = async () => { try { await navigator.clipboard.writeText(text); toast('복사했습니다'); } catch { toast('복사 실패'); } };
  $s('#aiSave').onclick = async () => {
    const head = `AI 요약 (${fmtFull(list[0].createdAt)} ~ ${fmtFull(list[list.length - 1].createdAt)}, ${list.length}개)`;
    await upsert(newMemo(`<h3>${esc(head)}</h3>${textToHtml(text)}\n#AI요약`), false);
    st.scrollBottom = S.sortDir === 'asc'; s.close(); setSelecting(false); toast('새 메모로 저장했습니다');
  };
}

/* ---------- GitHub 동기화 ---------- */
class GhError extends Error { constructor(msg, status) { super(msg); this.status = status; } }
const REPO_RE = /^[\w.-]+\/[\w.-]+$/;
async function gh(method, url, { body, etag } = {}) {
  const token = await Secrets.get('github'); if (!token) throw new GhError('GitHub 토큰이 없습니다 (설정 › 동기화)');
  const r = await fetch('https://api.github.com' + url, {
    method, cache: 'no-store',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(etag ? { 'If-None-Match': etag } : {}) },
    body: body && JSON.stringify(body),
  }).catch(() => { throw new GhError('네트워크 오류 (오프라인?)'); });
  if (r.status === 304) return { notModified: true };
  if (r.status === 404 && method === 'GET') return null;
  if (!r.ok) {
    let msg = ''; try { msg = (await r.json()).message || ''; } catch { /* 없음 */ }
    const why = r.status === 401 ? '토큰이 올바르지 않거나 만료되었습니다' : r.status === 403 ? (/rate limit/i.test(msg) ? 'GitHub 요청 한도 초과' : '저장소 쓰기 권한이 없습니다') : r.status === 404 ? '저장소를 찾을 수 없거나 접근 권한이 없습니다' : msg;
    throw new GhError(`GitHub ${r.status}: ${why}`, r.status);
  }
  return { json: await r.json(), etag: r.headers.get('ETag') };
}
const contentsUrl = (repo, path) => `/repos/${repo}/contents/${path}`;
async function ghRead(repo, path, etag) {
  const r = await gh('GET', contentsUrl(repo, path) + `?ref=${encodeURIComponent(S.sync.branch || 'main')}`, { etag });
  if (!r) return { data: null, sha: null };
  if (r.notModified) return { notModified: true };
  const j = r.json;
  let txt;
  if (j.encoding === 'base64' && j.content) txt = b64dec(j.content);
  else txt = b64dec((await gh('GET', `/repos/${repo}/git/blobs/${j.sha}`)).json.content); // 1MB 초과 파일
  let data = null; try { data = JSON.parse(txt); } catch { throw new GhError(`${path} 파일 형식이 올바르지 않습니다`); }
  return { data, sha: j.sha, etag: r.etag };
}
/** build(remoteData | undefined(변경없음), sha, prev) → 쓸 데이터 또는 null */
async function syncFile(repo, path, key, build) {
  const prev = SS[key] || {};
  for (let i = 0; i < 3; i++) {
    const rd = await ghRead(repo, path, i === 0 ? prev.etag : null);
    const sha = rd.notModified ? prev.sha : rd.sha;
    const out = await build(rd.notModified ? undefined : rd.data, sha, prev);
    if (!out) { SS[key] = { ...prev, sha, etag: rd.notModified ? prev.etag : rd.etag }; return; }
    try {
      const w = await gh('PUT', contentsUrl(repo, path), { body: { message: `Simple Memo 동기화 ${new Date().toISOString()}`, content: b64enc(JSON.stringify(out)), branch: S.sync.branch || 'main', ...(sha ? { sha } : {}) } });
      SS[key] = { ...prev, sha: w.json.content.sha, etag: null }; return;
    } catch (e) { if (e.status === 409 || e.status === 422) { SS[key] = { ...prev, etag: null }; continue; } throw e; } // 다른 기기가 먼저 씀 → 다시 읽고 병합
  }
  throw new GhError('동기화 충돌이 반복됩니다. 잠시 후 다시 시도하세요');
}
function validGroups(arr) {
  const out = (Array.isArray(arr) ? arr : []).filter(g => g && typeof g.id === 'string' && /^[\w-]{1,80}$/.test(g.id) && typeof g.name === 'string')
    .map(g => ({ id: g.id, name: g.name.slice(0, 40), shared: !!g.shared, repo: typeof g.repo === 'string' && REPO_RE.test(g.repo) ? g.repo : '' }));
  if (!out.some(g => g.id === 'me')) out.unshift({ ...DEF.groups[0] });
  return out;
}
function validPresets(arr) {
  return (Array.isArray(arr) ? arr : []).filter(p => p && typeof p.label === 'string' && ['check', 'choice', 'number', 'checklist'].includes(p.type))
    .map(p => ({ id: typeof p.id === 'string' ? p.id : uid(), label: p.label.slice(0, 30), type: p.type, options: String(p.options || '').slice(0, 300), unit: String(p.unit || '').slice(0, 10), tag: String(p.tag || '').replace(/[^\p{L}\p{N}_]/gu, '').slice(0, 30) }));
}
const pendingList = () => memos.filter(m => m.updatedAt > (SS[m.groupId]?.at || 0));
async function syncNow(kind = 'auto') {
  if (!S.sync.enabled || st.syncing) return;
  if (!REPO_RE.test(S.sync.repo)) { if (kind === 'manual') toast('설정 › 동기화에서 저장소(owner/repo)를 입력하세요'); return; }
  if (!navigator.onLine) { SS._err = '오프라인 — 연결되면 다시 시도합니다'; updateSyncDot(); return; }
  st.syncing = true; updateSyncDot();
  const stat = { pulled: 0, pushed: 0 };
  try {
    const t0 = Date.now();
    await syncFile(S.sync.repo, 'simplememo/meta.json', '_meta', async (data, sha, prev) => {
      if (data && (data.updatedAt || 0) > (S.metaUpdatedAt || 0)) {
        S.groups = validGroups(data.groups); S.presets = validPresets(data.presets); S.metaUpdatedAt = data.updatedAt;
        if (!S.groups.some(g => g.id === S.currentGroup)) S.currentGroup = 'me';
        await saveSettings(); applySettings();
      }
      const localNewer = (S.metaUpdatedAt || 0) > (prev.at || 0) && !(data && (data.updatedAt || 0) >= S.metaUpdatedAt);
      return !sha || localNewer ? { app: 'simplememo', v: 1, updatedAt: S.metaUpdatedAt || Date.now(), groups: S.groups, presets: S.presets } : null;
    });
    SS._meta.at = t0;
    for (const g of S.groups) {
      const repo = g.repo || S.sync.repo, gt0 = Date.now();
      await syncFile(repo, `simplememo/${g.id}.json`, g.id, async (data, sha, prev) => {
        let unseen = 0; const pulledIds = new Set();
        if (data) {
          const remote = (Array.isArray(data.memos) ? data.memos : []).map(ingest).filter(m => m && m.groupId === g.id);
          const ids = new Set(remote.map(r => r.id));
          unseen = memos.filter(m => m.groupId === g.id && !ids.has(m.id)).length; // 원격에 없는 로컬 항목 → 올려야 함
          const { pulled } = mergeLists(memos.filter(m => m.groupId === g.id), remote);
          if (pulled.length) { await DB.putMany(pulled); pulled.forEach(m => { replaceLocal(m); pulledIds.add(m.id); }); stat.pulled += pulled.length; }
        }
        const changed = memos.filter(m => m.groupId === g.id && m.updatedAt > (prev.at || 0) && !pulledIds.has(m.id));
        if (sha && !changed.length && !unseen) return null;
        stat.pushed += changed.length;
        // shortcut: 사진을 메모 JSON에 data URL로 포함 — 사진이 수백 장 쌓여 파일이 수십 MB가 되면 사진을 별도 파일로 분리
        return { app: 'simplememo', v: 1, group: { id: g.id, name: g.name }, updatedAt: Date.now(), memos: memos.filter(m => m.groupId === g.id) };
      });
      SS[g.id].at = gt0;
    }
    SS._err = null; SS._last = Date.now(); await saveSS();
    if (stat.pulled) render();
    if (kind === 'manual' || stat.pulled) toast(`동기화 완료 · 받음 ${stat.pulled} · 보냄 ${stat.pushed}`);
  } catch (e) {
    SS._err = e.message; await saveSS(); if (kind === 'manual') toast('동기화 실패: ' + e.message);
  } finally { st.syncing = false; updateSyncDot(); }
}
async function checkRemote() { // 받지 않고 원격 변경 여부만 확인
  const res = [];
  for (const g of S.groups) {
    const r = await ghRead(g.repo || S.sync.repo, `simplememo/${g.id}.json`, SS[g.id]?.etag);
    res.push(`${g.name}: ${r.notModified || (r.sha && r.sha === SS[g.id]?.sha) ? '변경 없음' : r.sha ? '새 변경 있음' : '원격 파일 없음'}`);
  }
  return res;
}
function updateSyncDot() {
  const d = $('#syncDot'); if (!d) return;
  const n = pendingList().length;
  d.className = 'sync-dot ' + (st.syncing ? 'pending' : SS._err ? 'err' : n ? 'pending' : SS._last ? 'ok' : '');
  $('#btnSync').title = st.syncing ? '동기화 중…' : SS._err ? '동기화 오류: ' + SS._err : `동기화 대기 ${n}건`;
}
function syncStatusHTML() {
  const p = pendingList(), lastChange = p.length ? Math.max(...p.map(m => m.updatedAt)) : 0;
  return `<div class="note">마지막 동기화: <b>${SS._last ? fmtFull(SS._last) : '없음'}</b><br>
이후 변경: <b>${p.length}건</b>${lastChange ? ` (마지막 변경 ${fmtFull(lastChange)})` : ''}${(S.metaUpdatedAt || 0) > (SS._meta?.at || 0) ? ' · 그룹/프리셋 설정 변경 있음' : ''}
${SS._err ? `<br><span class="errmsg">오류: ${esc(SS._err)}</span>` : ''}</div>`;
}
function openSyncSheet() {
  const s = sheet('동기화', `${syncStatusHTML()}<div id="remoteRes" class="note"></div>
<div class="row"><button class="btn" data-x>닫기</button><button class="btn" id="sChk">원격 변경 확인</button><button class="btn pri" id="sGo">지금 동기화</button></div>`);
  s.el.querySelector('#sChk').onclick = async e => {
    e.target.disabled = true;
    try { s.el.querySelector('#remoteRes').innerHTML = (await checkRemote()).map(esc).join('<br>'); }
    catch (err) { s.el.querySelector('#remoteRes').innerHTML = `<span class="errmsg">${esc(err.message)}</span>`; }
    e.target.disabled = false;
  };
  s.el.querySelector('#sGo').onclick = async () => { s.close(); await syncNow('manual'); };
}
function onLocalChange() {
  updateSyncDot();
  if (S.sync.enabled && S.sync.mode === 'onchange') { clearTimeout(st.syncDeb); st.syncDeb = setTimeout(() => syncNow(), Math.max(5, +S.sync.debounce || 60) * 1000); }
}
function checkSchedule() {
  if (!S.sync.enabled || S.sync.mode !== 'schedule') return;
  const now = new Date(), last = SS._last || 0;
  for (const t of String(S.sync.times).split(',').map(x => x.trim())) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(t); if (!m) continue;
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), +m[1], +m[2]).getTime();
    if (now >= at && last < at) { syncNow(); return; }
  }
}

/* ---------- 가져오기 / 내보내기 ---------- */
const stamp = () => dayKey(Date.now()).replace(/-/g, '');
function exportJSON() {
  download(`simplememo-${stamp()}.json`, JSON.stringify({ app: 'simplememo', v: 1, exportedAt: Date.now(), groups: S.groups, presets: S.presets, memos: memos.filter(m => !m.deleted) }, null, 1));
}
function exportMD() {
  const g = curGroup(), arr = sortMemos(memos.filter(m => !m.deleted && m.groupId === g.id));
  download(`simplememo-${g.name}-${stamp()}.md`, `# ${g.name}\n\n` + arr.map(m => `## ${titleOf(m)}\n_${fmtFull(m.createdAt)}${m.author && g.shared ? ' · ' + m.author : ''}_${m.tags.length ? ' ' + m.tags.map(t => '#' + t).join(' ') : ''}\n\n${mtext(m)}\n`).join('\n'), 'text/markdown');
}
function exportSimplenote() {
  const arr = memos.filter(m => !m.deleted && m.groupId === S.currentGroup);
  download(`simplenote-import-${stamp()}.json`, JSON.stringify({ activeNotes: arr.map(m => ({ id: m.id, content: mtext(m), creationDate: new Date(m.createdAt).toISOString(), lastModified: new Date(m.updatedAt).toISOString(), tags: m.tags, markdown: false })), trashedNotes: [] }, null, 1));
}
async function importFiles(files) {
  const add = []; let skipped = 0;
  const mk = (text, createdAt, tags = []) => { const m = newMemo(textToHtml(text), { createdAt, updatedAt: Date.now(), extraTags: tags.map(String) }); finalizeTags(m); return m; };
  for (const f of files) {
    const txt = await f.text();
    if (/\.json$/i.test(f.name)) {
      let j; try { j = JSON.parse(txt); } catch { skipped++; continue; }
      if (j.app === 'simplememo' && Array.isArray(j.memos)) {
        for (const g of validGroups(j.groups)) if (!S.groups.some(x => x.id === g.id)) { S.groups.push(g); touchMeta(); }
        const { pulled } = mergeLists(memos, j.memos.map(ingest).filter(Boolean)); add.push(...pulled);
      } else if (Array.isArray(j.activeNotes)) { // Simplenote
        j.activeNotes.forEach(n => typeof n.content === 'string' && add.push(mk(n.content, Date.parse(n.creationDate) || Date.now(), Array.isArray(n.tags) ? n.tags : [])));
      } else if (typeof j.textContent === 'string' || Array.isArray(j.listContent)) { // Google Keep Takeout
        const body = [j.title, j.textContent, ...(j.listContent || []).map(i => `${i.isChecked ? '☑' : '☐'} ${i.text}`)].filter(Boolean).join('\n');
        add.push(mk(body, j.createdTimestampUsec ? Math.floor(j.createdTimestampUsec / 1000) : f.lastModified, (j.labels || []).map(l => l.name)));
      } else skipped++;
    } else if (/\.(txt|md|markdown)$/i.test(f.name) || f.type.startsWith('text/')) {
      if (txt.trim()) add.push(mk(txt.trim(), f.lastModified || Date.now()));
    } else skipped++;
  }
  if (add.length) { await DB.putMany(add); add.forEach(replaceLocal); }
  await saveSettings(); applySettings(); onLocalChange(); st.scrollBottom = true; render();
  toast(`${add.length}개 가져옴${skipped ? ` · ${skipped}개 파일 건너뜀` : ''}`);
}

/* ---------- 설정 화면 ---------- */
const getPath = (o, p) => p.split('.').reduce((a, k) => a?.[k], o);
const setPath = (o, p, v) => { const ks = p.split('.'), last = ks.pop(); ks.reduce((a, k) => a[k], o)[last] = v; };
const fSel = (l, p, opts) => `<label class="f"><span>${l}</span><select data-s="${p}">${opts.map(([v, t]) => `<option value="${v}"${String(getPath(S, p)) === String(v) ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`;
const fChk = (l, p) => `<label class="f"><span>${l}</span><span><input type="checkbox" data-s="${p}"${getPath(S, p) ? ' checked' : ''}></span></label>`;
const fTxt = (l, p, ph = '') => `<label class="f"><span>${l}</span><input type="text" data-s="${p}" value="${esc(getPath(S, p))}" placeholder="${esc(ph)}"></label>`;
const fRange = (l, p, min, max, step, unit) => `<label class="f"><span>${l} <b data-v="${p}">${getPath(S, p)}${unit}</b></span><input type="range" data-s="${p}" data-u="${unit}" min="${min}" max="${max}" step="${step}" value="${getPath(S, p)}"></label>`;
const secretRow = (name, ph, link, linkText) => `<div class="f"><span>${Secrets.has(name) ? '저장됨 (암호화)' : '미등록'}</span><span class="inl"><input type="password" id="sec-${name}" placeholder="${esc(ph)}" autocomplete="off"><button class="btn" data-sec-save="${name}">저장</button><button class="btn danger" data-sec-del="${name}">키 삭제</button><a href="${link}" target="_blank" rel="noopener">${linkText}</a></span></div>`;
function presetRows() {
  return S.presets.map((p, i) => `<tr data-i="${i}"><td><input data-pk="label" value="${esc(p.label)}" aria-label="이름"></td>
<td><select data-pk="type" aria-label="종류">${[['check', '완료체크'], ['choice', '선택'], ['number', '숫자'], ['checklist', '체크리스트']].map(([v, t]) => `<option value="${v}"${p.type === v ? ' selected' : ''}>${t}</option>`).join('')}</select></td>
<td><input data-pk="options" value="${esc(p.options)}" placeholder="쉼표로 구분" aria-label="선택지"></td><td><input data-pk="unit" value="${esc(p.unit)}" aria-label="단위"></td>
<td><input data-pk="tag" value="${esc(p.tag)}" aria-label="태그"></td><td><button class="btn danger" data-pdel="${i}" aria-label="삭제">✕</button></td></tr>`).join('');
}
function groupRows() {
  return S.groups.map((g, i) => `<tr data-i="${i}"><td><input data-gk="name" value="${esc(g.name)}" aria-label="그룹 이름"></td>
<td style="text-align:center"><input type="checkbox" data-gk="shared"${g.shared ? ' checked' : ''}${g.id === 'me' ? ' disabled' : ''} aria-label="공유"></td>
<td><input data-gk="repo" value="${esc(g.repo)}" placeholder="${g.id === 'me' ? '기본 저장소' : 'owner/shared-repo'}"${g.id === 'me' ? ' disabled' : ''} aria-label="저장소"></td>
<td>${g.id === 'me' ? '' : `<button class="btn" data-ginv="${i}">초대코드</button> <button class="btn danger" data-gdel="${i}" aria-label="숨기기">✕</button>`}</td></tr>`).join('');
}
function openSettings() {
  const base = location.href.split(/[?#]/)[0], p = S.ai.provider, info = AI_INFO[p];
  const el = $('#settings');
  el.innerHTML = `<div class="set-wrap"><div class="set-top"><h2>설정</h2><button class="btn pri" id="setClose">닫기</button></div>
<details class="sec" open><summary>기본</summary>
${fTxt('사용자 이름', 'userName', '공유 그룹에 표시')}${fChk('공유 그룹에서 작성자 자동 태그', 'autoAuthorTag')}
${fSel('앱 시작 시', 'startMode', [['text', '타이핑 메모'], ['voice', '음성 메모 바로 시작']])}
${fSel('레이아웃', 'layout', [['list', '리스트'], ['card', '카드']])}
${fSel('PC 입력창 폭', 'desktopWidth', [['narrow', '좁게'], ['wide', '넓게'], ['full', '전체화면(왼쪽정렬)']])}
${fSel('정렬 기준', 'sort', [['created', '작성시간'], ['updated', '최근 수정'], ['event', '일정일'], ['title', '제목']])}
${fSel('정렬 방향', 'sortDir', [['asc', '오래된→최신 (최신이 아래)'], ['desc', '최신→오래된 (최신이 위)']])}</details>
<details class="sec"><summary>시간 표시</summary>
<div class="f"><span>표시 항목</span><span class="inl">${[['y', '연'], ['m', '월'], ['d', '일'], ['h', '시'], ['min', '분']].map(([k, t]) => `<label><input type="checkbox" data-s="ts.${k}"${S.ts[k] ? ' checked' : ''}> ${t}</label>`).join(' ')}</span></div>
${fChk('12시간제 (AM/PM)', 'hour12')}<div class="note">예시: <b id="tsPrev">${esc(fmtTs(Date.now()))}</b></div></details>
<details class="sec"><summary>서식</summary>
${fSel('글꼴', 'fmt.font', [['pretendard', 'Pretendard'], ['system', '시스템 기본'], ['serif', '명조'], ['mono', '고정폭']])}
${fRange('글자 크기', 'fmt.size', 12, 26, 1, 'px')}${fRange('줄 간격', 'fmt.lh', 1.1, 2.4, 0.1, '')}${fRange('글자 간격', 'fmt.ls', -1, 3, 0.1, 'px')}
${fRange('좌우 여백', 'fmt.px', 4, 40, 1, 'px')}${fRange('위아래 여백', 'fmt.py', 2, 30, 1, 'px')}
<div class="preview memo" style="max-width:100%;align-items:stretch"><div class="body"><div class="content"><h3>미리보기 제목</h3>오늘 점심 <mark>복약 완료</mark>, 수분 <span class="big">500ml</span>\n#간병</div></div></div></details>
<details class="sec"><summary>프리셋 퀵버튼</summary>
<div class="note">완료체크: 누르면 바로 "✅ 복약 완료" 기록 · 선택: 선택지 중 하나 기록 · 숫자: 값 입력 후 기록 · 체크리스트: 입력창에 체크리스트 삽입. 태그는 자동으로 붙습니다.</div>
<table class="ptable"><colgroup><col style="width:20%"><col style="width:19%"><col><col style="width:11%"><col style="width:14%"><col style="width:42px"></colgroup>
<thead><tr><th>이름</th><th>종류</th><th>선택지/항목</th><th>단위</th><th>태그</th><th></th></tr></thead><tbody id="pBody">${presetRows()}</tbody></table>
<button class="btn" id="pAdd">＋ 프리셋 추가</button><div style="height:12px"></div></details>
<details class="sec"><summary>메모 그룹 · 공유</summary>
<div class="note">공유 그룹(예: 병간호 기록)은 <b>별도 비공개 저장소</b>를 지정하고 함께 쓸 사람을 그 저장소의 Collaborator로 초대하세요. 기본 저장소를 공유하면 나만의 메모까지 보입니다. 초대코드를 받은 사람은 아래 '참여'로 그룹을 추가합니다.</div>
<table class="ptable"><colgroup><col style="width:30%"><col style="width:46px"><col><col style="width:130px"></colgroup>
<thead><tr><th>이름</th><th>공유</th><th>저장소</th><th></th></tr></thead><tbody id="gBody">${groupRows()}</tbody></table>
<div class="f"><span><button class="btn" id="gAdd">＋ 그룹 추가</button></span><span class="inl"><input type="text" id="gCode" placeholder="초대코드 붙여넣기"><button class="btn" id="gJoin">참여</button></span></div></details>
<details class="sec"><summary>동기화 (GitHub)</summary>
${fChk('동기화 사용', 'sync.enabled')}
${secretRow('github', 'github_pat_...', 'https://github.com/settings/personal-access-tokens/new', '토큰 발급')}
${fTxt('기본 저장소', 'sync.repo', 'owner/simplememo-data')}${fTxt('브랜치', 'sync.branch', 'main')}
${fSel('동기화 시점', 'sync.mode', [['manual', '수동 (버튼으로만)'], ['onchange', '변경 후 자동 (지연)'], ['open', '앱 열 때·닫을 때'], ['schedule', '지정 시각']])}
<label class="f"><span>변경 후 대기(초)</span><input type="number" data-s="sync.debounce" min="5" value="${S.sync.debounce}"></label>
${fTxt('지정 시각', 'sync.times', '08:00,20:00')}
${syncStatusHTML()}
<div class="note">토큰: Fine-grained token → Repository access에서 데이터 저장소만 선택 → Permissions › Contents: <b>Read and write</b>. 토큰·키는 이 기기에 암호화 저장되며 GitHub 외에는 전송되지 않습니다.</div>
<div class="row" style="justify-content:flex-start;margin:0 0 14px"><button class="btn pri" id="sNow">지금 동기화</button></div></details>
<details class="sec"><summary>AI 요약 (내 API 키)</summary>
${fSel('제공자', 'ai.provider', [['claude', 'Claude (Anthropic)'], ['gemini', 'Gemini (Google)']])}
${secretRow(p, info.ph, info.keyUrl, '키 발급 방법')}
<label class="f"><span>모델</span><span class="inl"><input type="text" data-s="ai.model.${p}" value="${esc(S.ai.model[p])}" list="modelList"><button class="btn" id="aiTest">연결 테스트</button></span></label>
<datalist id="modelList"></datalist><div class="note" id="aiTestRes">API 키는 이 브라우저에만 AES-GCM으로 암호화 저장되고, 요약 시 ${info.name} API로만 직접 전송됩니다.</div></details>
<details class="sec"><summary>가져오기 · 내보내기</summary>
<div class="row" style="justify-content:flex-start"><button class="btn" id="exJson">전체 백업 (JSON)</button><button class="btn" id="exMd">현재 그룹 Markdown</button><button class="btn" id="exSn">Simplenote용 JSON</button><button class="btn pri" id="imBtn">가져오기</button></div>
<input type="file" id="imFile" accept=".json,.txt,.md,.markdown,text/*" multiple hidden>
<div class="note">가져오기 지원: Simple Memo 백업 JSON, Simplenote 내보내기 JSON, Google Keep(Takeout) JSON, TXT/MD 파일(파일 1개 = 메모 1개).<br>아이폰 메모·삼성노트 → 메모를 '공유 › 파일에 저장(텍스트)' 후 가져오기, 또는 공유 메뉴에서 Simple Memo로 보내기(안드로이드). 메모 상세의 '공유' 버튼으로 다른 메모 앱에 보낼 수 있습니다.</div></details>
<details class="sec"><summary>빠른 실행 (단축어 · 홈 화면)</summary>
<div class="note"><b>설치</b>: 아이폰 Safari › 공유 › 홈 화면에 추가 / 안드로이드 Chrome › 메뉴 › 앱 설치.<br>
<b>아이폰 단축어</b>: 단축어 앱 › 새 단축어 › 'URL 열기'에 아래 주소 → 잠금화면 위젯, 뒷면 탭(설정 › 손쉬운 사용 › 터치 › 뒷면 탭), 동작 버튼에 지정.<br>
· 바로 입력: <code>${esc(base)}</code><br>· 음성 메모 바로 시작: <code>${esc(base)}?voice=1</code><br>
· 앱을 거치지 않고 저장: '텍스트 입력 요청' → 'URL 열기' <code>${esc(base)}?add=</code> 뒤에 입력값 연결<br>
<b>안드로이드</b>: 설치한 앱 아이콘을 길게 눌러 '새 메모'·'음성 메모' 바로가기를 홈 화면에 고정. 다른 앱의 공유 메뉴에서 Simple Memo 선택 시 내용이 입력창에 들어옵니다.</div>
<div class="row" style="justify-content:flex-start;margin:0 0 14px"><button class="btn" data-copy="${esc(base)}">주소 복사</button><button class="btn" data-copy="${esc(base)}?voice=1">음성 주소 복사</button></div></details>
</div>`;
  el.classList.remove('hidden');
}
function bindSettings() {
  const el = $('#settings');
  el.addEventListener('input', e => {
    const t = e.target;
    if (t.dataset.s) {
      const v = t.type === 'checkbox' ? t.checked : (t.type === 'range' || t.type === 'number') ? Number(t.value) : t.value;
      setPath(S, t.dataset.s, v);
      if (t.dataset.u !== undefined) el.querySelector(`[data-v="${t.dataset.s}"]`).textContent = v + t.dataset.u;
      if (t.dataset.s === 'sync.repo' && v && !REPO_RE.test(v)) t.style.borderColor = 'var(--danger)'; else t.style.borderColor = '';
      saveSettings(); applySettings(); st.scrollBottom = true; render();
      const prev = el.querySelector('#tsPrev'); if (prev) prev.textContent = fmtTs(Date.now());
      if (t.dataset.s === 'ai.provider') openSettingsKeep('AI 요약');
      return;
    }
    const pr = t.closest('#pBody tr'); if (pr && t.dataset.pk) { S.presets[pr.dataset.i][t.dataset.pk] = t.dataset.pk === 'tag' ? t.value.replace(/[^\p{L}\p{N}_]/gu, '') : t.value; touchMeta(); saveSettings(); renderPresets(); onLocalChange(); return; }
    const gr = t.closest('#gBody tr'); if (gr && t.dataset.gk) {
      const g = S.groups[gr.dataset.i];
      g[t.dataset.gk] = t.type === 'checkbox' ? t.checked : t.value.trim();
      if (t.dataset.gk === 'repo') t.style.borderColor = g.repo && !REPO_RE.test(g.repo) ? 'var(--danger)' : '';
      touchMeta(); saveSettings(); renderGroupSel(); render();
    }
  });
  el.addEventListener('click', async e => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.id === 'setClose') { el.classList.add('hidden'); el.innerHTML = ''; setupSync(); return; }
    if (t.dataset.secSave) {
      const n = t.dataset.secSave, v = el.querySelector('#sec-' + n).value.trim();
      if (!v) return toast('키를 입력하세요');
      await Secrets.set(n, v); toast('암호화해 저장했습니다'); return openSettingsKeep(n === 'github' ? '동기화 (GitHub)' : 'AI 요약');
    }
    if (t.dataset.secDel) { await Secrets.del(t.dataset.secDel); toast('키를 삭제했습니다'); return openSettingsKeep(t.dataset.secDel === 'github' ? '동기화 (GitHub)' : 'AI 요약'); }
    if (t.id === 'aiTest') {
      const res = el.querySelector('#aiTestRes'); res.textContent = '확인 중…';
      try {
        const ids = await aiTest(S.ai.provider);
        el.querySelector('#modelList').innerHTML = ids.map(i => `<option value="${esc(i)}">`).join('');
        const ok = ids.includes(S.ai.model[S.ai.provider]);
        res.innerHTML = `<span class="okmsg">연결 성공 · 사용 가능 모델 ${ids.length}개</span>${ok ? '' : `<br><span class="errmsg">현재 모델이 목록에 없습니다. 모델 칸을 눌러 선택하세요.</span>`}`;
      } catch (err) { res.innerHTML = `<span class="errmsg">${esc(err.message)}</span>`; }
      return;
    }
    if (t.id === 'pAdd') { S.presets.push({ id: uid(), label: '새 항목', type: 'check', options: '', unit: '', tag: '' }); }
    else if (t.dataset.pdel) { S.presets.splice(+t.dataset.pdel, 1); }
    else if (t.id === 'gAdd') { const id = 'g' + uid().replace(/-/g, '').slice(0, 12); S.groups.push({ id, name: '새 그룹', shared: true, repo: '' }); }
    else if (t.dataset.gdel) {
      const g = S.groups[+t.dataset.gdel];
      if (!await confirmSheet(`'${g.name}' 그룹을 목록에서 숨길까요? 메모 데이터는 지워지지 않으며 초대코드로 다시 추가할 수 있습니다.`, '숨기기')) return;
      S.groups.splice(+t.dataset.gdel, 1); if (S.currentGroup === g.id) S.currentGroup = 'me';
    } else if (t.dataset.ginv) {
      const g = S.groups[+t.dataset.ginv];
      if (!REPO_RE.test(g.repo)) return toast('공유 그룹은 먼저 별도 저장소(owner/repo)를 입력하세요');
      const code = 'SM1.' + b64enc(JSON.stringify({ id: g.id, name: g.name, repo: g.repo }));
      try { await navigator.clipboard.writeText(code); toast('초대코드를 복사했습니다'); } catch { sheet('초대코드', `<textarea style="width:100%" rows="4" readonly>${esc(code)}</textarea><div class="row"><button class="btn" data-x>닫기</button></div>`); }
      return;
    } else if (t.id === 'gJoin') {
      try {
        const j = JSON.parse(b64dec(el.querySelector('#gCode').value.trim().replace(/^SM1\./, '')));
        const [g] = validGroups([{ ...j, shared: true }]).filter(x => x.id === j.id);
        if (!g || !g.repo) throw 0;
        if (S.groups.some(x => x.id === g.id)) return toast('이미 참여한 그룹입니다');
        S.groups.push(g); toast(`'${g.name}' 그룹에 참여했습니다`);
      } catch { return toast('초대코드가 올바르지 않습니다'); }
    } else if (t.id === 'sNow') { await syncNow('manual'); return openSettingsKeep('동기화 (GitHub)'); }
    else if (t.id === 'exJson') return exportJSON();
    else if (t.id === 'exMd') return exportMD();
    else if (t.id === 'exSn') return exportSimplenote();
    else if (t.id === 'imBtn') return el.querySelector('#imFile').click();
    else if (t.dataset.copy) { try { await navigator.clipboard.writeText(t.dataset.copy); toast('복사했습니다'); } catch { toast(t.dataset.copy); } return; }
    else return;
    touchMeta(); await saveSettings(); applySettings(); render(); onLocalChange();
    openSettingsKeep(t.id === 'pAdd' || t.dataset.pdel ? '프리셋 퀵버튼' : '메모 그룹 · 공유');
  });
  el.addEventListener('change', e => { if (e.target.id === 'imFile' && e.target.files.length) importFiles([...e.target.files]); });
}
function openSettingsKeep(secTitle) { // 다시 그려도 보던 섹션 유지
  const scroll = $('#settings').scrollTop; openSettings(); $('#settings').scrollTop = scroll;
  $('#settings').querySelectorAll('details.sec').forEach(d => { d.open = d.querySelector('summary').textContent === secTitle; });
}
function setupSync() {
  clearInterval(st.schedTimer);
  if (S.sync.enabled && S.sync.mode === 'schedule') st.schedTimer = setInterval(checkSchedule, 30000);
  updateSyncDot();
}

/* ---------- 탭·이벤트 바인딩 ---------- */
function setTab(t) {
  st.tab = t;
  $('#tabMemo').classList.toggle('on', t === 'memo'); $('#tabCal').classList.toggle('on', t === 'cal');
  $('#listPane').classList.toggle('hidden', t !== 'memo'); $('#calView').classList.toggle('hidden', t !== 'cal');
  $('#app').classList.toggle('cal', t === 'cal');
  if (t === 'memo') st.scrollBottom = true;
  render();
}
function setQuery(q) {
  st.q = st.q.trim() === q ? '' : q; $('#q').value = st.q;
  $('#filterBar').classList.remove('hidden'); if (st.tab !== 'memo') setTab('memo'); else render();
}
function bindMemoEvents(box) {
  let timer, sx, sy, longFired = false;
  box.addEventListener('pointerdown', e => {
    const el = e.target.closest('.memo'); if (!el || e.button > 0) return;
    longFired = false; sx = e.clientX; sy = e.clientY;
    timer = setTimeout(() => { longFired = true; if (!st.selecting) st.selecting = true; toggleSel(el.dataset.id); navigator.vibrate?.(15); }, 480);
  });
  const cancel = e => { if (e.type === 'pointermove' && Math.hypot(e.clientX - sx, e.clientY - sy) < 8) return; clearTimeout(timer); };
  ['pointermove', 'pointerup', 'pointercancel', 'pointerleave'].forEach(ev => box.addEventListener(ev, cancel));
  box.addEventListener('contextmenu', e => { if (e.target.closest('.memo') && coarse.matches) e.preventDefault(); });
  box.addEventListener('click', async e => {
    if (longFired) { longFired = false; return; }
    const el = e.target.closest('.memo'); if (!el) return;
    const id = el.dataset.id, tag = e.target.closest('.tagc');
    if (st.selecting) { toggleSel(id); return; }
    if (tag) { setQuery('#' + tag.dataset.tag); return; }
    const img = e.target.closest('.thumbs img'); if (img) { viewImage(img.src); return; }
    const chk = e.target.closest('.full .chk');
    if (chk) {
      const m = memos.find(x => x.id === id), idx = [...el.querySelectorAll('.full .chk')].indexOf(chk);
      const t = document.createElement('template'); t.innerHTML = m.body; t.content.querySelectorAll('.chk')[idx]?.classList.toggle('on');
      m.body = sanitize(t.innerHTML); await upsert(m); render(); return;
    }
    openMemo(id);
  });
}
function bind() {
  bindMemoEvents($('#memoList')); bindMemoEvents($('#calDay')); bindSettings();
  $('#tabMemo').onclick = () => setTab('memo'); $('#tabCal').onclick = () => setTab('cal');
  $('#btnFilter').onclick = () => { $('#filterBar').classList.toggle('hidden'); $('#btnFilter').classList.toggle('on'); render(); if (!$('#filterBar').classList.contains('hidden')) $('#q').focus(); };
  $('#btnView').onclick = () => { S.layout = S.layout === 'card' ? 'list' : 'card'; saveSettings(); applySettings(); st.scrollBottom = true; render(); };
  $('#btnSelect').onclick = () => setSelecting(!st.selecting);
  $('#btnSync').onclick = openSyncSheet;
  $('#btnSettings').onclick = openSettings;
  $('#groupSel').onchange = async e => { if (st.dirty && st.editingId) await persistEditing(); resetComposer(); S.currentGroup = e.target.value; st.sel.clear(); saveSettings(); applySettings(); st.scrollBottom = true; render(); };
  $('#q').oninput = e => { st.q = e.target.value; render(); };
  $('#sortSel').onchange = e => { S.sort = e.target.value; saveSettings(); st.scrollBottom = true; render(); };
  $('#sortDir').onclick = () => { S.sortDir = S.sortDir === 'asc' ? 'desc' : 'asc'; saveSettings(); applySettings(); st.scrollBottom = true; render(); };
  $('#dFrom').onchange = e => { st.from = e.target.value; render(); };
  $('#dTo').onchange = e => { st.to = e.target.value; render(); };
  $('#clearFilter').onclick = () => { st.q = st.from = st.to = ''; $('#q').value = $('#dFrom').value = $('#dTo').value = ''; st.scrollBottom = true; render(); };
  $('#tagChips').onclick = e => { const b = e.target.closest('[data-tag]'); if (b) setQuery('#' + b.dataset.tag); };
  $('#actCancel').onclick = () => { if (st.selecting) setSelecting(false); else $('#clearFilter').click(); };
  $('#actMerge').onclick = openMerge;
  $('#actAI').onclick = openAI;
  $('#actDel').onclick = async () => { if (st.sel.size && await deleteMemos([...st.sel])) setSelecting(false); };
  $('#actShare').onclick = () => { const arr = [...st.sel].map(id => memos.find(m => m.id === id)).filter(Boolean).sort((a, b) => a.createdAt - b.createdAt); if (arr.length) shareText(arr.map(memoPlain).join('\n\n')); };
  $('#calPrev').onclick = () => { st.calMonth = new Date(st.calMonth.getFullYear(), st.calMonth.getMonth() - 1, 1); renderCal(); };
  $('#calNext').onclick = () => { st.calMonth = new Date(st.calMonth.getFullYear(), st.calMonth.getMonth() + 1, 1); renderCal(); };
  $('#calGrid').onclick = e => { const d = e.target.closest('.day'); if (!d) return; st.calDay = d.dataset.k; const [y, m] = d.dataset.k.split('-').map(Number); st.calMonth = new Date(y, m - 1, 1); renderCal(); };
  // 작성기
  editor.addEventListener('input', onEditorInput);
  editor.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveComposer(); } });
  editor.addEventListener('paste', e => {
    const files = [...(e.clipboardData?.files || [])].filter(f => f.type.startsWith('image/'));
    e.preventDefault(); // 서식·스크립트 붙여넣기 차단 → 일반 텍스트만
    if (files.length) addImages(files);
    const text = e.clipboardData?.getData('text/plain'); if (text) document.execCommand('insertText', false, text);
  });
  editor.addEventListener('dragover', e => e.preventDefault());
  editor.addEventListener('drop', e => { const f = [...e.dataTransfer.files].filter(x => x.type.startsWith('image/')); if (f.length) { e.preventDefault(); addImages(f); } });
  $('#btnSend').onclick = saveComposer;
  $('#btnSend').addEventListener('pointerdown', e => e.preventDefault()); // 모바일 키보드 유지
  $('#btnMic').onclick = toggleMic;
  $('#btnPhoto').onclick = () => $('#fileImg').click();
  $('#fileImg').onchange = e => { addImages([...e.target.files]); e.target.value = ''; };
  $('#btnChk').onclick = () => { editor.focus(); document.execCommand('insertHTML', false, '<div class="chk"><br></div>'); onEditorInput(); };
  $('#btnExpand').onclick = () => { const c = $('#composer'); if (c.classList.contains('expanded') && st.editingId) { saveComposer(); return; } c.classList.toggle('expanded'); editor.focus(); };
  $('#btnNew').onclick = async () => { if (st.dirty && st.editingId) await persistEditing(); resetComposer(); render(); editor.focus(); };
  $('#btnDelOne').onclick = async () => { if (await deleteMemos([st.editingId])) { resetComposer(); render(); } };
  $('#btnShareOne').onclick = () => { const m = memos.find(x => x.id === st.editingId); if (m) shareText(memoPlain(m)); };
  $('#attachBox').onclick = e => {
    const x = e.target.closest('.x'), o = e.target.closest('.ocr');
    if (x) { st.images.splice(+x.dataset.i, 1); st.dirty = true; renderAttach(); }
    else if (o) runOCR(+o.dataset.i, o);
    else if (e.target.tagName === 'IMG') viewImage(e.target.src);
  };
  $('#presetBar').onclick = e => { const b = e.target.closest('[data-p]'); if (b) handlePreset(S.presets.find(p => p.id === b.dataset.p)); };
  // 동기화 트리거
  addEventListener('online', () => { if (S.sync.enabled && S.sync.mode !== 'manual' && pendingList().length) syncNow(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { if (st.dirty && st.editingId) persistEditing(); if (S.sync.enabled && S.sync.mode === 'open' && pendingList().length) syncNow(); }
    else { if (S.sync.enabled && S.sync.mode === 'open') syncNow(); checkSchedule(); }
  });
  // iOS 키보드가 올라올 때 화면 높이 맞춤
  const vv = window.visualViewport;
  if (vv) vv.addEventListener('resize', () => { document.documentElement.style.setProperty('--app-h', vv.height + 'px'); scrollTo(0, 0); });
}

/* ---------- 자체 점검 (?selftest=1) ---------- */
function selfTest() {
  const ok = [], fail = [], eq = (name, a, b) => (JSON.stringify(a) === JSON.stringify(b) ? ok : fail).push(name + (JSON.stringify(a) === JSON.stringify(b) ? '' : ` → ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`));
  eq('sanitize: script 제거', sanitize('a<script>x</script><img src=x onerror=alert(1)>b'), 'ab');
  eq('sanitize: 허용 태그·클래스 유지', sanitize('<mark style="x" onclick="y">h</mark><span class="big evil">B</span>'), '<mark>h</mark><span class="big">B</span>');
  eq('sanitize: 미허용 태그 풀기', sanitize('<font color=red><b>x</b></font><a href="javascript:1">y</a>'), '<b>x</b>y');
  eq('textOf 줄바꿈', textOf('<h3>제목</h3><div>본문1</div>본문2<br>끝'), '제목\n본문1\n본문2\n끝');
  eq('tagsOf', tagsOf('오늘 #복약 완료 #수분_섭취 #복약'), ['복약', '수분_섭취']);
  const sv = S.ts, sh = S.hour12, t0 = new Date(2026, 0, 5, 13, 7).getTime();
  S.ts = { y: true, m: true, d: true, h: true, min: true }; S.hour12 = false; eq('fmtTs 24h', fmtTs(t0), '2026.01.05 13:07');
  S.hour12 = true; eq('fmtTs 12h', fmtTs(t0), '2026.01.05 PM 01:07');
  S.ts = { y: false, m: true, d: true, h: true, min: false }; S.hour12 = false; eq('fmtTs 일부 항목', fmtTs(t0), '01.05 13시');
  S.ts = sv; S.hour12 = sh;
  const L = [{ id: 'a', updatedAt: 5 }, { id: 'b', updatedAt: 5 }], R = [{ id: 'a', updatedAt: 9 }, { id: 'b', updatedAt: 1 }, { id: 'c', updatedAt: 2 }];
  const mg = mergeLists(L, R);
  eq('mergeLists 최신 우선', mg.merged.map(m => m.id + m.updatedAt).sort(), ['a9', 'b5', 'c2']);
  eq('mergeLists pulled', mg.pulled.map(m => m.id).sort(), ['a', 'c']);
  const mb = mergeBody([{ createdAt: t0 + 60000, body: '둘', images: [], tags: ['y'] }, { createdAt: t0, body: '하나', images: [], tags: ['x'] }], 'column', false);
  eq('mergeBody 시간순·왼쪽열', textOf(mb.body).replace(/\s+/g, ' '), `${fmtTs(t0)} 하나 ${fmtTs(t0 + 60000)} 둘`);
  eq('mergeBody 생성시각=가장 이른 메모', mb.createdAt, t0);
  eq('mergeBody 태그 합침', mb.extraTags, ['x', 'y']);
  eq('ingest 잘못된 입력 거부', ingest({ id: 1 }), null);
  const ig = ingest({ id: 'z', groupId: 'me', body: '<img src=x onerror=1>hi #t', createdAt: 1, updatedAt: 2, images: ['javascript:1', 'data:image/png;base64,AAAA'] });
  eq('ingest 정화', [ig.body, ig.images, ig.tags], ['hi #t', ['data:image/png;base64,AAAA'], ['t']]);
  eq('b64 UTF-8 왕복', b64dec(b64enc('한글✓')), '한글✓');
  console.log('[selftest] OK', ok.length, 'FAIL', fail.length, fail);
  return { ok: ok.length, fail };
}

/* ---------- 시작 ---------- */
(async function init() {
  S = deepMerge(structuredClone(DEF), (await DB.get('settings')) || {});
  SS = (await DB.get('syncState')) || {};
  memos = (await DB.all()) || [];
  applySettings(); bind();
  const prm = new URLSearchParams(location.search);
  if (prm.has('selftest')) { window.__selftest = selfTest(); }
  const add = prm.get('add');
  if (add && add.trim()) { await upsert(newMemo(textToHtml(add.trim())), false); toast('메모를 저장했습니다'); }
  const shared = [prm.get('title'), prm.get('text'), prm.get('url')].filter(Boolean).join('\n');
  const draft = localStorage.getItem('sm.draft');
  if (shared) editor.innerHTML = textToHtml(shared); else if (draft) editor.innerHTML = sanitize(draft);
  if (prm.toString() && !prm.has('selftest')) history.replaceState(null, '', location.pathname);
  render(); setupSync();
  editor.focus({ preventScroll: true });
  if (prm.get('voice') === '1' || S.startMode === 'voice') toggleMic();
  if (S.sync.enabled && (S.sync.mode === 'open' || S.sync.mode === 'onchange')) syncNow(); else checkSchedule();
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
