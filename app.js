'use strict';
/* Simple Memo — 순수 HTML/JS PWA. 데이터: IndexedDB(로컬) + GitHub 비공개 저장소(동기화, 선택). */

/* ---------- 웹앱 설치 이벤트: 앱 최상단에서 먼저 잡아 두고 설정 화면에서 꺼내 씀 ---------- */
const Install = { prompt: null };
addEventListener('beforeinstallprompt', e => { e.preventDefault(); Install.prompt = e; });
addEventListener('appinstalled', () => { Install.prompt = null; toast('앱으로 설치했습니다'); });
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/* ---------- 앱 버전 (배포 시 sw.js VERSION도 같은 값으로, 변경 내역은 CHANGELOG.md) ---------- */
const APP_VERSION = '2.3.0';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ico = n => `<svg class="i"><use href="#i-${n}"/></svg>`;
const pad = n => String(n).padStart(2, '0');
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
const dayKey = t => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const fmtFull = t => { const d = new Date(t); return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const fmtHM = t => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const fmtDay = k => { const [y, m, d] = k.split('-').map(Number); const w = '일월화수목금토'[new Date(y, m - 1, d).getDay()]; return `${y}년 ${m}월 ${d}일 (${w})`; };
const isDesk = () => matchMedia('(min-width:900px)').matches;

/* ---------- base64 (UTF-8 안전) ---------- */
const bytesToB64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
const b64ToBytes = b => Uint8Array.from(atob(b.replace(/\s/g, '')), c => c.charCodeAt(0));
const b64enc = str => bytesToB64(new TextEncoder().encode(str));
const b64dec = b => new TextDecoder().decode(b64ToBytes(b));

/* ---------- IndexedDB ---------- */
const DB = (() => {
  let p;
  const open = () => p ||= new Promise((res, rej) => {
    const r = indexedDB.open('simplememo', 2);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('memos')) d.createObjectStore('memos', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
      if (!d.objectStoreNames.contains('revs')) d.createObjectStore('revs', { keyPath: 'id' }); // v2: 메모별 수정 이력
    };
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
    revGet: id => tx('revs', 'readonly', s => s.get(id)),
    revPut: rec => tx('revs', 'readwrite', s => { s.put(rec); }),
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

/* ---------- 수정 이력 (이 기기에만 보관, 동기화하지 않음) ---------- */
const REV_MAX = 50, REV_GAP = 10 * 60 * 1000; // 메모당 최대 50개, 오래 편집하면 10분마다 한 번 보관
const pushRev = (list, rev, max = REV_MAX) => (!rev.body || list.at(-1)?.body === rev.body ? list : [...list, rev].slice(-max));
const Revs = {
  async list(id) { return (await DB.revGet(id))?.list || []; },
  async add(m) {
    if (!m || m.deleted) return;
    const list = await this.list(m.id), next = pushRev(list, { t: m.updatedAt, body: m.body, by: m.author || '' });
    if (next !== list) await DB.revPut({ id: m.id, list: next });
  },
};

/* ---------- 설정 ---------- */
/* 글꼴: 기본 + 무료 글꼴 3종(Google Fonts, OFL) + 내 글꼴(u:파일이름) — Simple Viewer와 같은 구성 */
const BASE_FONT = '"Inter","Malgun Gothic","Apple SD Gothic Neo",system-ui,sans-serif';
const GFONTS = [
  { id: 'NotoSerifKR', name: '본명조', g: 'Noto+Serif+KR', w: '400;700', stack: '"Noto Serif KR","AppleMyungjo",serif' },
  { id: 'NanumMyeongjo', name: '나눔명조', g: 'Nanum+Myeongjo', w: '400;700', stack: '"Nanum Myeongjo",serif' },
  { id: 'NanumGothic', name: '나눔고딕', g: 'Nanum+Gothic', w: '400;700', stack: '"Nanum Gothic",sans-serif' },
];
const UF_RE = /^[^\\/:*?"<>|]{1,80}\.(ttf|otf|woff2?)$/i, UF_MAX = 20 * 1024 * 1024, UF_DIR = 'simplememo/fonts';
const ufFamily = name => 'UF-' + [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36);
const ufLabel = name => name.replace(/\.(ttf|otf|woff2?)$/i, '');
const fontOK = id => id === 'base' || GFONTS.some(f => f.id === id) || (String(id).startsWith('u:') && S.userFonts.some(f => f.name === id.slice(2)));
function fontStack(id) {
  if (String(id).startsWith('u:')) return `"${ufFamily(id.slice(2))}",${BASE_FONT}`;
  return (GFONTS.find(f => f.id === id)?.stack ? GFONTS.find(f => f.id === id).stack + ',' : '') + BASE_FONT;
}
function validFonts(arr) {
  const seen = new Set();
  return (Array.isArray(arr) ? arr : []).filter(f => f && typeof f.name === 'string' && UF_RE.test(f.name) && !seen.has(f.name) && seen.add(f.name))
    .slice(0, 20).map(f => ({ name: f.name, size: posNum(f.size) }));
}
const loadedUF = {};
async function loadUserFont(name) { // 이 기기(IndexedDB) → 없으면 동기화 저장소에서 받아 보관
  if (loadedUF[name]) return;
  let buf = await DB.get('font:' + name);
  if (!buf && S.sync.enabled && REPO_RE.test(S.sync.repo)) {
    const r = await gh('GET', contentsUrl(S.sync.repo, `${UF_DIR}/${encodeURIComponent(name)}`) + `?ref=${encodeURIComponent(S.sync.branch || 'main')}`);
    if (r?.json?.sha) { buf = b64ToBytes((await gh('GET', `/repos/${S.sync.repo}/git/blobs/${r.json.sha}`)).json.content).buffer; await DB.set('font:' + name, buf); }
  }
  if (!buf) throw new Error('글꼴 파일 없음');
  const ff = new FontFace(ufFamily(name), buf); await ff.load(); document.fonts.add(ff); loadedUF[name] = true;
}
async function ensureFont(id) {
  if (String(id).startsWith('u:')) { try { await loadUserFont(id.slice(2)); } catch { toast('내 글꼴을 불러오지 못했습니다. 기본 글꼴로 표시합니다.'); } return; }
  const f = GFONTS.find(x => x.id === id); if (!f || document.getElementById('font-' + f.id)) return;
  const l = document.createElement('link'); l.rel = 'stylesheet'; l.id = 'font-' + f.id;
  l.href = `https://fonts.googleapis.com/css2?family=${f.g}:wght@${f.w}&display=swap`; document.head.append(l);
}
async function addUserFont(file) {
  if (!UF_RE.test(file.name.replace(/[\\/:*?"<>|]/g, '_'))) return toast('TTF·OTF·WOFF·WOFF2 글꼴만 추가할 수 있습니다');
  if (file.size > UF_MAX) return toast('20MB 이하 글꼴만 추가할 수 있습니다');
  const name = file.name.replace(/[\\/:*?"<>|]/g, '_'), buf = await file.arrayBuffer();
  try { const t = new FontFace('UFcheck', buf.slice(0)); await t.load(); } catch { return toast('글꼴 파일을 읽을 수 없습니다'); }
  await DB.set('font:' + name, buf); delete loadedUF[name];
  S.userFonts = [...S.userFonts.filter(f => f.name !== name), { name, size: file.size }]; S.fmt.font = 'u:' + name;
  touchMeta(); await saveSettings(); applySettings(); onLocalChange();
  if (S.sync.enabled && REPO_RE.test(S.sync.repo)) { // 다른 기기에서도 쓰도록 동기화 저장소에 올림
    toast('글꼴을 저장소에 올리는 중…');
    try {
      const path = contentsUrl(S.sync.repo, `${UF_DIR}/${encodeURIComponent(name)}`), cur = await gh('GET', path + `?ref=${encodeURIComponent(S.sync.branch || 'main')}`);
      await gh('PUT', path, { body: { message: `글꼴 추가: ${name}`, content: bytesToB64(new Uint8Array(buf)), branch: S.sync.branch || 'main', ...(cur?.json?.sha ? { sha: cur.json.sha } : {}) } });
      toast('글꼴을 추가했습니다. 다른 기기에서도 쓸 수 있습니다');
    } catch (e) { toast('이 기기에 추가했습니다 (저장소 업로드 실패: ' + e.message + ')'); }
  } else toast('글꼴을 추가했습니다 (이 기기)');
}
async function delUserFont(name) {
  if (!await confirmSheet(`'${ufLabel(name)}' 글꼴을 삭제할까요?`, '삭제')) return false;
  S.userFonts = S.userFonts.filter(f => f.name !== name); if (S.fmt.font === 'u:' + name) S.fmt.font = 'base';
  await DB.del('font:' + name); touchMeta(); await saveSettings(); applySettings(); onLocalChange();
  if (S.sync.enabled && REPO_RE.test(S.sync.repo)) {
    try {
      const path = contentsUrl(S.sync.repo, `${UF_DIR}/${encodeURIComponent(name)}`), cur = await gh('GET', path + `?ref=${encodeURIComponent(S.sync.branch || 'main')}`);
      if (cur?.json?.sha) await gh('DELETE', path, { body: { message: `글꼴 삭제: ${name}`, sha: cur.json.sha, branch: S.sync.branch || 'main' } });
    } catch (e) { toast('저장소에서 지우지 못했습니다: ' + e.message); }
  }
  return true;
}
const DEF = {
  userName: '나', autoAuthorTag: true, startMode: 'text', startGroup: 'last', layout: 'list', postGrid: '2x3', desktopWidth: 'wide',
  rowSize: 'm', rowLines: 1, listW: 20, postW: 40, ocr: 'device', userFonts: [],
  theme: { bg: '#FFFFFF', fg: '#1F1F1F' }, dark: 'off', darkFrom: '19:00', darkTo: '07:00', eink: false, // 바탕·글자색 (Simple Viewer와 같은 규칙, 기기별)
  tsPos: 'head', sort: 'created', sortDir: 'asc',
  ts: { y: true, m: true, d: true, h: true, min: true }, hour12: false,
  fmt: { font: 'base', size: 16, tsize: 17, lh: 1.6, ls: 0, px: 16, py: 8 },
  cats: [], viewCat: '',
  presets: [
    { id: 'p1', label: '식사량', type: 'choice', options: '안 먹음,조금,보통,많이', unit: '', tag: '식사' },
    { id: 'p2', label: '수분섭취', type: 'number', options: '', unit: 'ml', tag: '수분' },
    { id: 'p3', label: '복약', type: 'check', options: '', unit: '', tag: '복약' },
    { id: 'p4', label: '오늘 할 일', type: 'checklist', options: '', unit: '', tag: '할일' },
  ],
  groups: [{ id: 'me', name: '나의 메모', shared: false, repo: '' }],
  currentGroup: 'me', metaUpdatedAt: 0,
  sync: { enabled: false, repo: '', branch: 'main', mode: 'onchange', debounce: 5, times: '08:00,20:00' },
  ai: { provider: 'claude', model: { claude: 'claude-sonnet-5-5', gemini: 'gemini-flash-latest' }, prompt: '' },
  autoUpdate: true, onboarded: false,
};
let S, SS = {}, memos = [];
const st = { tab: 'memo', trash: false, cats: [], selecting: false, sel: new Set(), editingId: null, images: [], dirty: false, createdNow: false, snapAt: 0, expanded: false, opening: false, searching: false, q: '', calMonth: new Date(), calDay: null, scrollBottom: true, syncing: false, keep: 0 };

const deepMerge = (a, b) => { for (const k in b) { if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object') deepMerge(a[k], b[k]); else a[k] = b[k]; } return a; };
const saveSettings = () => DB.set('settings', S);
const saveSS = () => DB.set('syncState', SS);
const curGroup = () => S.groups.find(g => g.id === S.currentGroup) || S.groups[0];
const groupOf = id => S.groups.find(g => g.id === id) || { id, name: id, shared: false, repo: '' };
/** 화면에 보일 메모방 이름: 개인 메모방 기본 이름은 "'사용자이름' 메모" */
const gName = g => (g.id === 'me' && (!g.name || g.name === DEF.groups[0].name) ? `${(S.userName || '나').trim() || '나'} 메모` : g.name);
const touchMeta = () => { S.metaUpdatedAt = Date.now(); };
const catOf = id => S.cats.find(c => c.id === id);
const TRASH_DAYS = 30;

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
const BLOCK_RE = /^(P|DIV|H3|LI|UL|OL)$/;
function textOf(html) { // 블록 앞뒤를 줄바꿈으로 ("제목<div>본문</div>" → "제목\n본문")
  let out = '';
  const walk = n => {
    for (const c of n.childNodes) {
      if (c.nodeType === 3) { out += c.data; continue; }
      if (c.nodeType !== 1) continue;
      if (c.tagName === 'BR') { out += '\n'; continue; }
      const blk = BLOCK_RE.test(c.tagName);
      if (blk && out && !out.endsWith('\n')) out += '\n';
      walk(c);
      if (c.tagName === 'TIME') out += ' ';
      if (blk && !out.endsWith('\n')) out += '\n';
    }
  };
  walk(parseInert(String(html)));
  return out.replace(/\n{3,}/g, '\n\n').trim();
}
const tcache = new Map();
function mtext(m) { const c = tcache.get(m.id); if (c && c.b === m.body) return c.t; const t = textOf(m.body); tcache.set(m.id, { b: m.body, t }); return t; }
const tagsOf = txt => [...new Set((txt.match(/#[\p{L}\p{N}_]+/gu) || []).map(x => x.slice(1)))];
const titleOf = m => (mtext(m).split('\n').find(l => l.trim()) || (m.images?.length ? '(사진)' : '(빈 메모)')).trim().slice(0, 80);
const previewOf = m => { const ls = mtext(m).split('\n').filter(l => l.trim()); return ls.slice(1).join(' ').slice(0, 140); };
const textToHtml = txt => esc(txt); // 본문은 white-space:pre-wrap 이라 줄바꿈 그대로 유지
const parseQuery = q => String(q).trim().toLowerCase().split(/\s+/).filter(Boolean);
function matchQuery(m, terms) {
  const txt = mtext(m).toLowerCase();
  return terms.every(t => (t.startsWith('#') && t.length > 1 ? (m.tags || []).some(x => x.toLowerCase() === t.slice(1)) : txt.includes(t)));
}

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
  const m = { id: uid(), groupId: S.currentGroup, body: sanitize(body), createdAt: now, updatedAt: now, author: S.userName, images: [], eventDate: null, deleted: false, cats: [], pinned: 0, trashedAt: 0, ...extra };
  finalizeTags(m); return m;
}
const IMG_RE = /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const CAT_ID = /^[\w-]{1,40}$/;
const posNum = v => (Number.isFinite(+v) && +v > 0 ? +v : 0);
function ingest(x) { // 외부(동기화·가져오기) 데이터 검증 — 신뢰 경계
  if (!x || typeof x !== 'object' || typeof x.id !== 'string' || !x.id || typeof x.groupId !== 'string') return null;
  const num = v => (Number.isFinite(+v) ? +v : Date.now());
  const m = {
    id: x.id.slice(0, 80), groupId: x.groupId.slice(0, 80), body: sanitize(typeof x.body === 'string' ? x.body : ''),
    createdAt: num(x.createdAt), updatedAt: num(x.updatedAt), author: typeof x.author === 'string' ? x.author.slice(0, 40) : '',
    images: Array.isArray(x.images) ? x.images.filter(s => typeof s === 'string' && IMG_RE.test(s)) : [],
    eventDate: typeof x.eventDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x.eventDate) ? x.eventDate : null,
    deleted: !!x.deleted,
    cats: Array.isArray(x.cats) ? [...new Set(x.cats.filter(c => typeof c === 'string' && CAT_ID.test(c)))].slice(0, 20) : [],
    pinned: posNum(x.pinned), trashedAt: posNum(x.trashedAt),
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
const tombstone = m => Object.assign(m, { deleted: true, body: '', images: [], tags: [], extraTags: [], cats: [], pinned: 0, trashedAt: 0 });
const alive = m => !m.deleted && !m.trashedAt;
const inView = m => alive(m) && m.groupId === S.currentGroup && (!S.viewCat || (m.cats || []).includes(S.viewCat));
const trashList = () => memos.filter(m => !m.deleted && m.trashedAt && m.groupId === S.currentGroup).sort((a, b) => b.trashedAt - a.trashedAt);
async function purgeTrash() { // 휴지통 30일 지난 메모는 완전히 삭제
  const lim = Date.now() - TRASH_DAYS * 864e5, old = memos.filter(m => !m.deleted && m.trashedAt && m.trashedAt < lim);
  if (old.length) { old.forEach(tombstone); await upsertMany(old); }
} // shortcut: 삭제 기록은 영구 보관(동기화용), 수만 건 이상 쌓이면 오래된 삭제기록 정리 기능 추가

/* ---------- 목록 정렬 ---------- */
const filtered = list => sortMemos(list.filter(inView));
function sortMemos(arr) {
  const dir = S.sortDir === 'asc' ? 1 : -1;
  const key = { created: m => m.createdAt, updated: m => m.updatedAt, event: m => m.eventDate || '', title: m => titleOf(m) }[S.sort] || (m => m.createdAt);
  return arr.sort((a, b) => { const x = key(a), y = key(b); return ((x < y ? -1 : x > y ? 1 : 0) * dir) || (a.createdAt - b.createdAt); });
}
const byPin = (a, b) => b.pinned - a.pinned;

/* ---------- 렌더링 ---------- */
const isPost = () => S.layout === 'post' && st.tab === 'memo' && !st.searching && !st.trash;
const authorOf = (m, g) => (g.shared && m.author && m.author !== S.userName ? m.author : '');
const PIN = '<svg class="i pin" aria-label="고정"><use href="#i-pin"/></svg>';
function previewLine(m) {
  const pv = previewOf(m);
  return [m.eventDate ? `일정 ${m.eventDate.slice(5).replace('-', '.')}` : '', pv || (m.images?.length ? `사진 ${m.images.length}장` : '')].filter(Boolean).join(' · ');
}
/** 목록 한 줄(제목 60% · 시간 40% / 내용 두 줄) 또는 포스트 한 장 */
function memoHTML(m, g, { inSearch = false, trash = false, grip = false } = {}) {
  const sel = st.sel.has(m.id), cur = st.editingId === m.id, a = authorOf(m, g);
  const ts = S.tsPos === 'none' ? '' : fmtTs(m.createdAt);
  const pin = m.pinned && !trash ? PIN : '';
  if (!inSearch && !trash && isPost()) {
    return `<div class="memo post${sel ? ' sel' : ''}${cur ? ' cur' : ''}" data-id="${esc(m.id)}"><div class="content">${m.body || esc(titleOf(m))}</div><div class="pft"><span>${pin}${esc([a, m.images?.length ? `사진 ${m.images.length}` : ''].filter(Boolean).join(' · '))}</span><span>${esc(ts)}</span></div></div>`;
  }
  const left = trash ? `${Math.max(0, Math.ceil((m.trashedAt + TRASH_DAYS * 864e5 - Date.now()) / 864e5))}일 후 삭제` : ts;
  const rw = [inSearch ? gName(g) : '', a].filter(Boolean).join(' · '); // 작성자·메모방은 따로 → 날짜는 항상 같은 오른쪽 열
  return `<div class="memo mrow${sel ? ' sel' : ''}${cur ? ' cur' : ''}${grip ? ' hasgrip' : ''}" data-id="${esc(m.id)}">${grip ? `<span class="grip" title="끌어서 순서 바꾸기" aria-label="끌어서 순서 바꾸기">${ico('grip')}</span>` : ''}${st.selecting ? `<input type="checkbox" class="chk-box"${sel ? ' checked' : ''} tabindex="-1" aria-hidden="true">` : ''}<div class="r1"><span class="ttl">${pin}${esc(titleOf(m))}</span>${rw ? `<span class="rw">${esc(rw)}</span>` : ''}${left ? `<span class="rt">${esc(left)}</span>` : ''}</div><div class="pv">${esc(previewLine(m))}</div></div>`;
}
function renderPins() {
  const box = $('#pinBox'), show = st.tab === 'memo' && !st.searching && !st.trash && !isPost();
  const pins = show ? filtered(memos).filter(m => m.pinned).sort(byPin) : [];
  box.classList.toggle('hidden', !pins.length); box.classList.toggle('selecting', st.selecting);
  const grip = pins.length > 1 && !st.selecting;
  box.innerHTML = pins.map(m => memoHTML(m, curGroup(), { grip })).join('');
}
/** 고정 메모 순서: 위에서부터 pinned 값을 큰 수 → 작은 수로 다시 매김 (동기화되는 값) */
function applyPinOrder(arr, base = Date.now()) { arr.forEach((m, i) => { m.pinned = base - i; }); return arr; }
async function reorderPins(ids) {
  const arr = ids.map(id => memos.find(m => m.id === id)).filter(m => m && m.pinned);
  if ([...arr].sort(byPin).map(m => m.id).join() === arr.map(m => m.id).join()) return;
  await upsertMany(applyPinOrder(arr)); render();
}
function bindPinDrag() { // 고정 메모 손잡이(⋮⋮)를 끌어서 순서 바꾸기
  const box = $('#pinBox'); let drag = null;
  box.addEventListener('pointerdown', e => {
    const g = e.target.closest('.grip'); if (!g) return;
    e.preventDefault(); const row = g.closest('.memo');
    box.setPointerCapture(e.pointerId);
    drag = { row, y: e.clientY, h: row.offsetHeight }; row.classList.add('dragging');
  });
  box.addEventListener('pointermove', e => {
    if (!drag) return;
    const r = box.getBoundingClientRect(); // 상자 끝에 가까우면 자동 스크롤
    if (e.clientY < r.top + 16) box.scrollTop -= 6; else if (e.clientY > r.bottom - 16) box.scrollTop += 6;
    const prev = drag.row.previousElementSibling, next = drag.row.nextElementSibling, dy = e.clientY - drag.y;
    if (dy > drag.h / 2 && next) { next.after(drag.row); drag.y += drag.h; }
    else if (dy < -drag.h / 2 && prev) { prev.before(drag.row); drag.y -= drag.h; }
    drag.row.style.transform = `translateY(${e.clientY - drag.y}px)`;
  });
  const end = () => {
    if (!drag) return;
    drag.row.style.transform = ''; drag.row.classList.remove('dragging'); drag = null;
    reorderPins([...box.querySelectorAll('.memo')].map(x => x.dataset.id));
  };
  box.addEventListener('pointerup', end); box.addEventListener('pointercancel', end);
}
function bindSplitter() { // PC: 목록·입력창 경계선을 끌어서 목록 폭 15~40%
  const sp = $('#splitter'); let on = false;
  const key = () => (S.layout === 'post' ? 'postW' : 'listW');
  sp.addEventListener('pointerdown', e => { e.preventDefault(); on = true; sp.setPointerCapture(e.pointerId); $('#app').classList.add('resizing'); });
  sp.addEventListener('pointermove', e => {
    if (!on) return;
    S[key()] = Math.round(Math.min(40, Math.max(15, e.clientX / innerWidth * 100)) * 10) / 10;
    document.documentElement.style.setProperty('--list-w', S[key()] + '%');
  });
  const end = () => { if (!on) return; on = false; $('#app').classList.remove('resizing'); saveSettings(); };
  sp.addEventListener('pointerup', end); sp.addEventListener('pointercancel', end);
  sp.addEventListener('dblclick', () => { S[key()] = DEF[key()]; saveSettings(); applySettings(); });
}
function renderList() {
  const pane = $('#listPane'), list = $('#memoList'), post = isPost();
  const atBottom = pane.scrollHeight - pane.scrollTop - pane.clientHeight < 48;
  pane.classList.toggle('post', post); $('#app').classList.toggle('postmode', post);
  if (post) { const [c, r] = String(S.postGrid).split('x').map(Number); pane.style.setProperty('--pc', c || 2); pane.style.setProperty('--pr', r || 3); }
  pane.classList.toggle('selecting', st.selecting); pane.classList.toggle('searching', st.searching); pane.classList.toggle('trash', st.trash);
  renderPins();
  if (st.searching) return renderSearch(list);
  if (st.trash) return renderTrash(list);
  const g = curGroup(), all = filtered(memos), cat = S.viewCat && catOf(S.viewCat);
  if (!all.length) { list.innerHTML = `<div class="empty">${cat ? `'${esc(cat.name)}' 카테고리에 메모가 없습니다<br>여기서 쓰면 이 카테고리로 저장됩니다` : '입력창에 바로 메모하세요'}</div>`; return; }
  const arr = post ? [...all.filter(m => m.pinned).sort(byPin), ...all.filter(m => !m.pinned)] : all.filter(m => !m.pinned);
  list.innerHTML = arr.map(m => memoHTML(m, g)).join('');
  if (st.scrollBottom || (atBottom && S.sortDir === 'asc')) { pane.scrollTop = S.sortDir === 'asc' ? pane.scrollHeight : 0; st.scrollBottom = false; }
}
function renderTrash(list) {
  const arr = trashList(), g = curGroup();
  list.innerHTML = `<div class="trashbar"><span class="grow">${TRASH_DAYS}일이 지나면 자동으로 완전히 삭제됩니다. 메모를 누르면 복원할 수 있습니다.</span>${arr.length ? '<button class="btn danger" id="trashEmpty">비우기</button>' : ''}</div>`
    + (arr.length ? arr.map(m => memoHTML(m, g, { trash: true })).join('') : '<div class="empty">휴지통이 비어 있습니다</div>');
  $('#listPane').scrollTop = 0;
}
function renderSearch(list) {
  const terms = parseQuery(st.q);
  if (!terms.length) {
    const cnt = {};
    memos.forEach(m => { if (alive(m)) (m.tags || []).forEach(t => cnt[t] = (cnt[t] || 0) + 1); });
    const tags = Object.entries(cnt).sort((a, b) => b[1] - a[1]).slice(0, 40);
    list.innerHTML = `<div class="empty">모든 메모방의 메모에서 찾습니다<br>#태그로 태그만 찾을 수 있습니다</div>${tags.length ? `<div class="tagcloud">${tags.map(([t, n]) => `<button class="chip" data-tag="${esc(t)}">#${esc(t)} ${n}</button>`).join('')}</div>` : ''}`;
    return;
  }
  const arr = memos.filter(m => alive(m) && matchQuery(m, terms)).sort((a, b) => b.updatedAt - a.updatedAt);
  list.innerHTML = arr.length ? `<div class="daysep">검색 결과 ${arr.length}개</div>` + arr.slice(0, 300).map(m => memoHTML(m, groupOf(m.groupId), { inSearch: true })).join('') : '<div class="empty">검색 결과가 없습니다</div>';
  $('#listPane').scrollTop = 0;
}
/** 날짜별 메모 수: 작성일 또는 일정일이 그날인 메모 (한 메모는 하루에 한 번만 셈 — 그날을 누르면 보이는 목록과 같은 수) */
function calCounts(arr) {
  const by = {};
  for (const m of arr) {
    const c = dayKey(m.createdAt); by[c] = (by[c] || 0) + 1;
    if (m.eventDate && m.eventDate !== c) by[m.eventDate] = (by[m.eventDate] || 0) + 1;
  }
  return by;
}
function renderCal() {
  const y = st.calMonth.getFullYear(), mo = st.calMonth.getMonth(), g = curGroup();
  $('#calTitle').textContent = `${y}년 ${mo + 1}월`;
  const mine = memos.filter(inView), by = calCounts(mine);
  const first = new Date(y, mo, 1).getDay(), today = dayKey(Date.now());
  let html = [...'일월화수목금토'].map(d => `<div class="dow">${d}</div>`).join('');
  for (let i = 0; i < 42; i++) { // 칸 크기 고정: 메모 있는 날 = 오른쪽 위 채워진 점 + 아래 개수(1개도 같은 표시)
    const d = new Date(y, mo, 1 - first + i), k = dayKey(d), n = by[k] || 0;
    html += `<button class="day${d.getMonth() !== mo ? ' out' : ''}${k === today ? ' today' : ''}${k === st.calDay ? ' on' : ''}" data-k="${k}" aria-label="${fmtDay(k)} 메모 ${n}개"><span>${d.getDate()}</span>${n ? `<span class="mdot"></span><span class="n">${n}</span>` : ''}</button>`;
  }
  $('#calGrid').innerHTML = html;
  const box = $('#calDay');
  if (!st.calDay) { box.innerHTML = '<div class="empty">날짜를 누르면 그날의 메모와 일정이 보입니다</div>'; return; }
  const arr = sortMemos(mine.filter(m => dayKey(m.createdAt) === st.calDay || m.eventDate === st.calDay));
  box.innerHTML = `<div class="daysep">${fmtDay(st.calDay)}</div>` + (arr.map(m => memoHTML(m, g)).join('') || '<div class="empty">메모 없음</div>');
}
function renderHeader() {
  const g = curGroup(), cat = S.viewCat && catOf(S.viewCat);
  const title = st.trash ? '휴지통' : cat ? cat.name : gName(g); // 한 줄 제목
  $('#gTitle').textContent = st.tab === 'cal' ? `${title} · 달력` : title;
  $('#hMain').classList.toggle('hidden', st.selecting || st.searching);
  $('#hSearch').classList.toggle('hidden', !st.searching || st.selecting);
  $('#hSel').classList.toggle('hidden', !st.selecting);
  $('#selInfo').textContent = `${st.sel.size}개`;
  ['actPin', 'actCat', 'actAI', 'actShare', 'actDel'].forEach(id => { $('#' + id).disabled = !st.sel.size; });
  $('#actMerge').disabled = st.sel.size < 2;
  $('#app').classList.toggle('trash', st.trash && st.tab === 'memo');
  editor.dataset.ph = isDesk() ? `${cat ? cat.name : gName(g)}에 바로 입력하세요 · 첫 줄은 제목 · #태그 · Ctrl+Enter 완료` : '메모 입력 · 첫 줄은 제목';
}
function updateEditHead() {
  const m = st.editingId && memos.find(x => x.id === st.editingId);
  $('#editLabel').textContent = m ? `${fmtTs(m.createdAt)} 작성${curGroup().shared && m.author ? ' · ' + m.author : ''}` : '새 메모';
  ['btnHist', 'btnShareOne', 'btnDelOne'].forEach(id => { $('#' + id).style.visibility = m ? '' : 'hidden'; });
}
function render() {
  if (st.tab === 'memo') renderList(); else renderCal();
  renderHeader(); updateEditHead(); updateSyncDot();
}
function applySettings() {
  const r = document.documentElement.style, f = S.fmt;
  if (!fontOK(f.font)) f.font = 'base';
  r.setProperty('--f-font', fontStack(f.font)); ensureFont(f.font); r.setProperty('--f-size', f.size + 'px'); r.setProperty('--f-tsize', (f.tsize || f.size) + 'px'); r.setProperty('--f-lh', f.lh);
  r.setProperty('--f-ls', f.ls + 'px'); r.setProperty('--f-px', f.px + 'px'); r.setProperty('--f-py', f.py + 'px');
  const lines = +S.rowLines || 0; // 목록 행 크기: 위아래 여백 · 내용 줄 수(0 = 제목만)
  r.setProperty('--row-pad', ({ s: 5, m: 8, l: 12 }[S.rowSize] || 8) + 'px'); r.setProperty('--row-lines', lines); r.setProperty('--row-gap', lines ? '2px' : '0px');
  document.documentElement.classList.toggle('rl0', !lines);
  r.setProperty('--list-w', (S.layout === 'post' ? S.postW : S.listW) + '%');
  const c = $('#composer'); c.classList.remove('w-narrow', 'w-wide', 'w-full'); c.classList.add('w-' + S.desktopWidth);
  applyTheme();
  renderHeader();
}
/* ---------- 테마 (Simple Viewer와 같은 4종 + 사용자 색 · 자동 다크모드 · 전자잉크) ---------- */
const THEMES = [
  { name: '라이트', bg: '#FFFFFF', fg: '#1F1F1F' },
  { name: '다크', bg: '#16191E', fg: '#B8BCB4' },
  { name: '세피아', bg: '#F4ECD8', fg: '#5B4636' },
  { name: '세이지그린', bg: '#DFE8D6', fg: '#2B3A28' },
];
const HEX_RE = /^#[0-9a-f]{6}$/i;
const hexToRgb = hex => { const n = parseInt(String(hex || '#000000').replace('#', ''), 16) || 0; return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
const rgbToHex = a => '#' + a.map(v => Math.max(0, Math.min(255, Math.round(+v || 0))).toString(16).padStart(2, '0')).join('').toUpperCase();
const themeState = () => ({ bg: S.theme.bg, fg: S.theme.fg, dark: S.dark, darkFrom: S.darkFrom, darkTo: S.darkTo, eink: !!S.eink });
let launchBg = null, reloading = false;
function applyTheme({ fromSettings = false } = {}) {
  if (!HEX_RE.test(S.theme.bg)) S.theme.bg = DEF.theme.bg;
  if (!HEX_RE.test(S.theme.fg)) S.theme.fg = DEF.theme.fg;
  const t = themeState(), c = smTheme.apply(t);
  try { localStorage.setItem('sm.theme', JSON.stringify(t)); } catch {} // 다음 실행 때 첫 화면부터 같은 색 (boot.js)
  launchBg ||= c.bg;
  // 아이폰 홈 화면 앱은 상단 상태바 색을 시작 때만 반영 → 설정에서 바탕색을 바꾸면 한 번 다시 열기 (Simple Viewer와 같음)
  if (fromSettings && !reloading && launchBg !== c.bg && IOS && isStandalone()) {
    reloading = true;
    Promise.all([flushEdit(), saveSettings()]).finally(() => { try { sessionStorage.setItem('sm.reopenSet', '글꼴 · 테마'); } catch {} location.reload(); });
  }
}
const THEME_KEYS = ['theme', 'dark', 'darkFrom', 'darkTo', 'eink'];
const IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function watchNight() { // 자동 다크모드: 시간 지정은 1분마다, 시스템 설정은 바뀔 때 다시 적용
  let was = smTheme.nightOn(themeState());
  const check = () => { const now = smTheme.nightOn(themeState()); if (now !== was) { was = now; applyTheme(); } };
  setInterval(check, 60000);
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', check);
}

/* ---------- 공용 UI ---------- */
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2200); }
function sheet(title, bodyHTML, cls = '') {
  closePop();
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
function viewImage(src) { const s = sheet('', `<img src="${src}" alt="사진 크게 보기">`, 'viewer'); s.el.onclick = s.close; }
function download(name, text, type = 'application/json') {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
async function shareText(text) {
  if (navigator.share) { try { await navigator.share({ text }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(text); toast('클립보드에 복사됨'); } catch { toast('복사 실패'); }
}
const memoPlain = m => `[${fmtTs(m.createdAt)}]${groupOf(m.groupId).shared && m.author ? ' ' + m.author : ''}\n${mtext(m)}`;

/* 팝오버 메뉴 (☰, 메모방, +) */
const mi = (act, icon, label, extra = '', cls = '') => `<button class="mi ${cls}" data-act="${esc(act)}" role="menuitem">${ico(icon)}<span>${label}</span>${extra}</button>`;
function pop(anchor, html, { align = 'start', keepFocus = false, onAct } = {}) {
  closePop();
  const bg = document.createElement('div'), p = document.createElement('div');
  bg.className = 'pop-bg'; p.className = 'pop'; p.setAttribute('role', 'menu'); p.innerHTML = html;
  $('#modalRoot').append(bg, p);
  const r = anchor.getBoundingClientRect(), w = p.offsetWidth;
  let left = align === 'center' ? r.left + r.width / 2 - w / 2 : align === 'end' ? r.right - w : r.left;
  p.style.left = Math.max(8, Math.min(innerWidth - w - 8, left)) + 'px';
  if (r.top < innerHeight / 2) p.style.top = r.bottom + 4 + 'px'; else p.style.bottom = innerHeight - r.top + 4 + 'px';
  if (keepFocus) [bg, p].forEach(x => x.addEventListener('pointerdown', e => { if (!e.target.closest('input,select,textarea')) e.preventDefault(); })); // 입력창 포커스(키보드) 유지
  bg.onclick = closePop;
  p.onclick = e => { const b = e.target.closest('[data-act]'); if (!b) return; closePop(); onAct?.(b.dataset.act); };
  anchor.classList.add('on');
  closePop.cur = { bg, p, anchor };
}
function closePop() { const c = closePop.cur; if (!c) return; c.bg.remove(); c.p.remove(); c.anchor.classList.remove('on'); closePop.cur = null; }

function openMainMenu() {
  const n = pendingList().length;
  const syncSub = !S.sync.enabled ? '꺼짐' : st.syncing ? '진행 중' : SS._err ? '오류' : n ? `대기 ${n}건` : SS._last ? fmtHM(SS._last) : '';
  pop($('#btnMenu'), [
    st.tab === 'cal' ? mi('memo', 'list', '메모 목록') : mi('cal', 'cal', '달력'),
    mi('select', 'checks', '여러 개 선택'),
    mi('ai', 'ai', 'AI 요약'),
    mi('sync', 'sync', '지금 동기화', `<small>${esc(syncSub)}</small>`),
    '<hr>',
    Upd.ready ? mi('update', 'dl', '새 버전으로 업데이트', '', 'acc') : '',
    mi('settings', 'set', '설정'),
  ].join(''), {
    onAct: async a => {
      if (a === 'cal' || a === 'memo') setTab(a);
      else if (a === 'select') { if (st.tab !== 'memo') setTab('memo'); setSelecting(true); }
      else if (a === 'ai') openAI();
      else if (a === 'sync') { if (!S.sync.enabled) { toast('동기화가 꺼져 있습니다'); openSettings('동기화 (GitHub)'); } else { await flushEdit(); syncNow('manual'); } }
      else if (a === 'update') applyUpdate();
      else if (a === 'settings') openSettings();
    },
  });
}
function openGroupMenu() {
  const g = curGroup(), base = memos.filter(m => alive(m) && m.groupId === g.id), tn = trashList().length;
  const row = (act, icon, name, sub, cur, cnt = '') => `<button class="mi${cur ? ' cur' : ''}" data-act="${esc(act)}" role="menuitem">${ico(icon)}${sub ? `<span class="two"><span>${esc(name)}</span><small>${esc(sub)}</small></span>` : `<span>${esc(name)}</span>`}<small>${cur ? ico('check') : cnt}</small></button>`;
  pop($('#groupBtn'), '<div class="cap">메모방</div>'
    + S.groups.map(x => row('g:' + x.id, x.shared ? 'users' : 'user', gName(x), x.shared ? `메모방 · ${S.userName}` : '개인 메모', x.id === g.id)).join('')
    + `<hr><div class="cap">${esc(gName(g))} · 카테고리</div>`
    + row('c:', 'list', '모든 메모', '', !st.trash && !S.viewCat, base.length)
    + S.cats.map(c => row('c:' + c.id, 'folder', c.name, '', !st.trash && S.viewCat === c.id, base.filter(m => (m.cats || []).includes(c.id)).length)).join('')
    + row('trash', 'trash', '휴지통', '', st.trash, tn || '')
    + '<hr>' + mi('cats', 'folder', '카테고리 관리') + mi('groups', 'set', '메모방 관리'), {
    align: 'center',
    onAct: a => {
      if (a === 'groups') openSettings('메모방 · 공유');
      else if (a === 'cats') openSettings('카테고리');
      else if (a === 'trash') setView(S.viewCat, true);
      else if (a.startsWith('c:')) setView(a.slice(2));
      else if (a.startsWith('g:')) switchGroup(a.slice(2));
    },
  });
}
async function setView(cat, trash = false) { // 카테고리 또는 휴지통 보기
  await finishMemo();
  st.trash = trash; if (!trash) { S.viewCat = cat; saveSettings(); }
  st.sel.clear(); st.selecting = false; st.scrollBottom = true;
  if (st.tab !== 'memo' && !trash) render(); else if (st.tab !== 'memo') await setTab('memo'); else render();
}
const composerCats = () => (st.catsSet ? st.cats : S.viewCat ? [S.viewCat] : []);
function openPlusMenu() {
  const qs = S.presets.map(p => `<button class="chip" data-act="p:${esc(p.id)}">${esc(p.label)}</button>`).join('');
  const ev = $('#evDate').value, m = st.editingId && memos.find(x => x.id === st.editingId);
  const cn = composerCats().map(id => catOf(id)?.name).filter(Boolean).join(', ');
  const fullLabel = isDesk() ? ($('#app').classList.contains('focus') ? '목록 다시 보기' : '전체화면으로 쓰기') : (st.expanded ? '작게 쓰기' : '전체화면으로 쓰기');
  pop($('#btnPlus'), [
    mi('new', 'new', '새 메모'),
    mi('full', 'full', fullLabel),
    mi('chk', 'checks', '체크리스트'),
    mi('tag', 'hash', '태그 넣기'),
    mi('cat', 'folder', '카테고리', cn ? `<small>${esc(cn)}</small>` : ''),
    mi('ev', 'cal', '일정일 지정', ev ? `<small>${ev}</small>` : ''),
    m ? '<hr>' + mi('pin', 'pin', m.pinned ? '고정 해제' : '상단 고정') + mi('hist', 'hist', '수정 이력') + mi('share', 'share', '공유') + mi('del', 'trash', '휴지통으로', '', 'danger') : '',
    '<hr><div class="cap">퀵슬롯</div>',
    qs ? `<div class="qs">${qs}</div>` : '',
    mi('qsEdit', 'zap', '퀵슬롯 등록·편집'),
  ].join(''), {
    keepFocus: true,
    onAct: async a => {
      if (a === 'new') finishMemo({ focus: true });
      else if (a === 'full') { if (isDesk()) $('#app').classList.toggle('focus'); else setExpanded(!st.expanded); editor.focus(); }
      else if (a === 'chk') { editor.focus(); document.execCommand('insertHTML', false, '<div class="chk"><br></div>'); onEditorInput(); }
      else if (a === 'tag') insertText('#');
      else if (a === 'cat') openCatSheet(null);
      else if (a === 'ev') pickEventDate();
      else if (a === 'pin') { await flushEdit(); togglePin([st.editingId]); }
      else if (a === 'hist') openHistory();
      else if (a === 'share') $('#btnShareOne').click();
      else if (a === 'del') $('#btnDelOne').click();
      else if (a === 'qsEdit') openSettings('퀵슬롯');
      else if (a.startsWith('p:')) { const p = S.presets.find(x => x.id === a.slice(2)); if (p) handlePreset(p); }
    },
  });
}
/** 카테고리 지정: ids가 있으면 선택한 메모들, 없으면 입력 중인 메모 */
function openCatSheet(ids) {
  const targets = () => (ids || []).map(id => memos.find(m => m.id === id)).filter(Boolean);
  const has = id => (ids ? targets().every(m => (m.cats || []).includes(id)) : composerCats().includes(id));
  const s = sheet('카테고리', `<p class="note" style="padding-top:0">${ids ? `선택한 메모 ${ids.length}개` : '이 메모'}에 붙일 카테고리를 누르세요. 여러 개를 고를 수 있습니다.</p>
<div class="catchips" id="catChips"></div>
<div class="inl"><input type="text" id="catNew" placeholder="새 카테고리 이름" maxlength="30"><button class="btn" id="catAdd">추가</button></div>
<div class="row"><button class="btn pri" data-x>완료</button></div>`);
  const draw = () => { s.el.querySelector('#catChips').innerHTML = S.cats.map(c => `<button class="chip${has(c.id) ? ' on' : ''}" data-c="${esc(c.id)}" aria-pressed="${has(c.id)}">${esc(c.name)}</button>`).join('') || '<span class="note">아직 카테고리가 없습니다. 아래에서 추가하세요.</span>'; };
  const apply = async (id, on) => {
    if (ids) {
      const arr = targets(); arr.forEach(m => { m.cats = on ? [...new Set([...(m.cats || []), id])] : (m.cats || []).filter(x => x !== id); });
      await upsertMany(arr);
    } else {
      st.cats = on ? [...new Set([...composerCats(), id])] : composerCats().filter(x => x !== id); st.catsSet = true;
      if (st.editingId) { st.dirty = true; await flushEdit(); }
    }
    draw(); render();
  };
  s.el.querySelector('#catChips').onclick = e => { const b = e.target.closest('[data-c]'); if (b) apply(b.dataset.c, !has(b.dataset.c)); };
  const add = () => {
    const inp = s.el.querySelector('#catNew'), name = inp.value.trim().slice(0, 30); if (!name) return;
    let c = S.cats.find(x => x.name === name);
    if (!c) { c = { id: 'c' + uid().replace(/-/g, '').slice(0, 10), name }; S.cats.push(c); touchMeta(); saveSettings(); onLocalChange(); }
    inp.value = ''; apply(c.id, true);
  };
  s.el.querySelector('#catAdd').onclick = add;
  s.el.querySelector('#catNew').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
  draw();
}
async function togglePin(ids) {
  const arr = ids.map(id => memos.find(m => m.id === id)).filter(m => m && alive(m)); if (!arr.length) return;
  const on = !arr.every(m => m.pinned), now = Date.now();
  arr.forEach(m => { m.pinned = on ? now : 0; });
  await upsertMany(arr); render(); toast(on ? '상단에 고정했습니다' : '고정을 해제했습니다');
}
function openTrashItem(id) {
  const m = memos.find(x => x.id === id); if (!m) return;
  const s = sheet(titleOf(m), `<div class="revview content">${m.body}</div><p class="note">${esc(fmtFull(m.trashedAt))}에 휴지통으로 옮김 · ${TRASH_DAYS}일 뒤 자동 삭제</p>
<div class="row"><button class="btn danger" id="tDel">완전히 삭제</button><button class="btn pri" id="tRes">복원</button></div>`);
  s.el.querySelector('#tRes').onclick = async () => { m.trashedAt = 0; await upsert(m); s.close(); render(); toast('복원했습니다'); };
  s.el.querySelector('#tDel').onclick = async () => {
    s.close(); if (!await confirmSheet('이 메모를 완전히 삭제할까요? 되돌릴 수 없습니다.', '완전히 삭제')) return;
    tombstone(m); await upsert(m); render();
  };
}
async function emptyTrash() {
  const arr = trashList(); if (!arr.length) return;
  if (!await confirmSheet(`휴지통의 메모 ${arr.length}개를 완전히 삭제할까요? 되돌릴 수 없습니다.`, '비우기')) return;
  arr.forEach(tombstone); await upsertMany(arr); render();
}
function pickEventDate() {
  const s = sheet('일정일 지정', `<p class="note">달력에서 이 날짜에 메모가 표시됩니다.</p><input type="date" id="evIn" value="${esc($('#evDate').value)}" style="width:100%"><div class="row"><button class="btn" id="evClr">지우기</button><button class="btn pri" id="evOk">확인</button></div>`);
  const set = v => { $('#evDate').value = v; st.dirty = true; flushEdit(); s.close(); editor.focus({ preventScroll: true }); };
  s.el.querySelector('#evOk').onclick = () => set(s.el.querySelector('#evIn').value);
  s.el.querySelector('#evClr').onclick = () => set('');
}

/* ---------- 작성기: 입력하면 바로 메모 생성·자동 저장 ---------- */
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
  clearTimeout(st.persistT); st.persistT = setTimeout(flushEdit, 600);
}
let flushing = Promise.resolve();
const flushEdit = () => { clearTimeout(st.persistT); return (flushing = flushing.then(doFlush).catch(e => console.error(e))); };
async function doFlush() {
  if (!st.dirty) return;
  if (!st.editingId) { // 첫 입력 → 새 메모 생성
    const html = sanitize(editor.innerHTML);
    if (!textOf(html) && !st.images.length) { st.dirty = false; return; }
    const m = newMemo(html, { images: [...st.images], eventDate: $('#evDate').value || null, cats: [...composerCats()] });
    st.editingId = m.id; st.createdNow = true; st.dirty = false; st.snapAt = Date.now();
    st.scrollBottom = S.sortDir === 'asc';
    await upsert(m, false); render(); return;
  }
  const m = memos.find(x => x.id === st.editingId);
  if (!m || !alive(m)) { st.dirty = false; return; }
  const now = Date.now(); // 편집 시작 직전 상태와, 오래 편집하면 10분마다 이력 보관
  if (!st.snapAt || now - st.snapAt > REV_GAP) { st.snapAt = now; await Revs.add(m); }
  m.body = sanitize(editor.innerHTML); m.images = [...st.images]; m.eventDate = $('#evDate').value || null; m.cats = [...composerCats()]; finalizeTags(m);
  st.dirty = false; await upsert(m); render();
}
function renderAttach() {
  $('#attachBox').innerHTML = st.images.map((src, i) => `<div class="a"><img src="${src}" alt="첨부 ${i + 1}"><button class="x" data-i="${i}" aria-label="첨부 삭제">${ico('x')}</button><button class="ocr" data-i="${i}">글자 인식</button></div>`).join('');
}
function setExpanded(on) { st.expanded = on; $('#composer').classList.toggle('expanded', on); }
function resetComposer() {
  clearTimeout(st.persistT);
  st.editingId = null; st.images = []; st.dirty = false; st.createdNow = false; st.snapAt = 0; st.cats = []; st.catsSet = false;
  editor.innerHTML = ''; $('#evDate').value = '';
  setExpanded(false); renderAttach(); updateEditHead();
}
async function closeCurrent() { // 저장하고, 방금 만든 빈 메모는 지움
  await flushEdit();
  const m = st.editingId && memos.find(x => x.id === st.editingId);
  if (m && st.createdNow && !m.deleted && !textOf(m.body) && !(m.images || []).length) { tombstone(m); await upsert(m); }
}
async function finishMemo({ focus = false } = {}) { // 작성 완료 → 다음 입력은 새 메모
  await closeCurrent(); resetComposer(); render();
  if (focus) editor.focus({ preventScroll: true });
  maybeApplyUpdate();
}
function startScreen() { // 앱을 열면 입력 화면부터 (모바일: 전체화면 새 메모, 설정 '메모 목록'이면 목록)
  if (!isDesk() && S.startMode === 'list') return;
  if (!isDesk()) setExpanded(true);
  editor.focus({ preventScroll: true });
}
async function goList() { // ✓ 버튼: 입력 화면 → 목록 (작성 중이면 저장)
  await finishMemo(); editor.blur();
}
async function openMemo(id) {
  st.opening = true;
  try {
    if (st.tab !== 'memo') setTab('memo');
    if (st.editingId !== id) {
      await closeCurrent();
      const m = memos.find(x => x.id === id); if (!m || !alive(m)) return;
      st.editingId = id; st.images = [...(m.images || [])]; st.dirty = false; st.createdNow = false; st.snapAt = 0;
      st.cats = [...(m.cats || [])]; st.catsSet = true;
      editor.innerHTML = m.body; $('#evDate').value = m.eventDate || '';
      renderAttach();
    }
    if (!isDesk()) setExpanded(true); // 모바일: 목록에서 누르면 전체화면 메모
    render();
    editor.focus({ preventScroll: true });
    const r = document.createRange(); r.selectNodeContents(editor); r.collapse(false); getSelection().removeAllRanges(); getSelection().addRange(r);
  } finally { st.opening = false; }
}
async function switchGroup(id) {
  if (id === S.currentGroup) return;
  await finishMemo();
  S.currentGroup = id; st.trash = false; st.sel.clear(); saveSettings(); st.scrollBottom = true; render();
}
async function deleteMemos(ids) { // 삭제 = 휴지통으로 이동 (30일 뒤 자동 완전 삭제)
  await flushEdit();
  const arr = ids.map(id => memos.find(m => m.id === id)).filter(m => m && alive(m)), now = Date.now();
  if (!arr.length) return false;
  arr.forEach(m => { m.trashedAt = now; m.pinned = 0; });
  await upsertMany(arr); toast(`${arr.length}개 메모를 휴지통으로 옮겼습니다`); return true;
}

/* 수정 이력 */
async function openHistory() {
  await flushEdit();
  const m = memos.find(x => x.id === st.editingId); if (!m) return;
  const list = (await Revs.list(m.id)).slice().reverse();
  const s = sheet('수정 이력', list.length
    ? `<p class="note">고치기 전 내용과 다른 기기에서 덮어쓰기 전 내용을 이 기기에 보관합니다 (메모당 최근 ${REV_MAX}개).</p><div class="pick">${list.map((r, i) => `<button data-i="${i}"><b>${esc(fmtFull(r.t))}</b>${r.by ? ` · ${esc(r.by)}` : ''}<small>${esc(textOf(r.body).replace(/\s+/g, ' ').slice(0, 80))}</small></button>`).join('')}</div><div class="row"><button class="btn" data-x>닫기</button></div>`
    : '<p class="note">아직 이전 버전이 없습니다. 메모를 고치면 고치기 전 내용이 여기에 보관됩니다.</p><div class="row"><button class="btn" data-x>닫기</button></div>');
  s.el.querySelector('.pick')?.addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (!b) return; s.close(); previewRev(m, list[+b.dataset.i]); });
}
function previewRev(m, r) {
  const s = sheet(`${fmtFull(r.t)} 버전`, `<div class="revview content">${sanitize(r.body)}</div><div class="row"><button class="btn" data-x>닫기</button><button class="btn pri" id="rvOk">이 버전으로 되돌리기</button></div>`);
  s.el.querySelector('#rvOk').onclick = async () => {
    await Revs.add(m); // 되돌리기 전 내용도 이력에 남김
    m.body = sanitize(r.body); finalizeTags(m); await upsert(m);
    if (st.editingId === m.id) { editor.innerHTML = m.body; st.dirty = false; st.snapAt = Date.now(); }
    s.close(); render(); toast('이전 버전으로 되돌렸습니다');
  };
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
  st.dirty = true; renderAttach(); flushEdit();
}
let tessP;
const loadTess = () => tessP ||= new Promise((res, rej) => {
  const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
  s.onload = () => res(window.Tesseract); s.onerror = () => { tessP = null; rej(new Error('OCR 엔진을 불러오지 못했습니다 (첫 사용 시 인터넷 필요)')); };
  document.head.append(s);
});
let tessW;
const tessWorker = async () => { // 인식기 한 번 만들어 재사용(언어 데이터 재로딩 방지)
  if (!tessW) tessW = (async () => { const w = await (await loadTess()).createWorker('kor+eng'); await w.setParameters({ preserve_interword_spaces: '1' }); return w; })().catch(e => { tessW = null; throw e; });
  return tessW;
};
/** OCR 전처리: 작은 사진 확대 + 흑백 + 명암 늘이기(기울어진 글씨·흐린 사진 인식률 향상) */
function prepOCR(src) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(3, Math.max(1, 2000 / Math.max(img.width, img.height))), c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, c.width, c.height);
      const d = x.getImageData(0, 0, c.width, c.height), p = d.data, hist = new Uint32Array(256);
      for (let i = 0; i < p.length; i += 4) { const g = (p[i] * 299 + p[i + 1] * 587 + p[i + 2] * 114) / 1000 | 0; p[i] = g; hist[g]++; }
      const n = p.length / 4; let lo = 0, hi = 255, acc = 0; // 아래·위 2%를 잘라 명암 범위를 0~255로
      for (; lo < 255 && (acc += hist[lo]) < n * 0.02; lo++);
      acc = 0; for (; hi > 0 && (acc += hist[hi]) < n * 0.02; hi--);
      const k = 255 / Math.max(1, hi - lo);
      for (let i = 0; i < p.length; i += 4) { const v = Math.min(255, Math.max(0, (p[i] - lo) * k)); p[i] = p[i + 1] = p[i + 2] = v; }
      x.putImageData(d, 0, 0); res(c.toDataURL('image/png'));
    };
    img.onerror = () => rej(new Error('이미지를 읽을 수 없습니다'));
    img.src = src;
  });
}
async function aiOCR(dataUrl) { // 설정 › AI 요약 › 글자 인식 = AI: 기울임·손글씨·복잡한 배치에 강함(사진이 제공자에게 전송됨)
  const [, mime, data] = dataUrl.match(/^data:(image\/[\w+.-]+);base64,(.+)$/) || [];
  if (!data) throw new Error('이미지 형식 오류');
  let out = '';
  for await (const t of streamAI('이 사진에 있는 글자를 모두 그대로 옮겨 적으세요. 줄바꿈과 순서를 유지하고, 설명이나 머리말 없이 글자만 출력하세요. 글자가 없으면 빈 응답을 주세요.', '당신은 정확한 OCR 엔진입니다. 기울임꼴·손글씨·장식 글꼴도 읽습니다. 읽을 수 없는 글자는 추측하지 말고 생략합니다.', undefined, { mime, data })) out += t;
  return out;
}
async function runOCR(i, btn) {
  btn.textContent = '인식 중…'; btn.disabled = true;
  try {
    let raw;
    if (S.ocr === 'ai') raw = await aiOCR(st.images[i]);
    else raw = (await (await tessWorker()).recognize(await prepOCR(st.images[i]))).data.text;
    const text = raw.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    if (text) insertText((mtext({ id: '_', body: editor.innerHTML }) ? '\n' : '') + text); else toast('인식된 글자가 없습니다');
  } catch (e) { toast(e.message || 'OCR 실패'); }
  btn.textContent = '글자 인식'; btn.disabled = false;
}

/* 음성 입력 (Web Speech API) */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, recObj = null; // 인식기 하나를 계속 재사용: 앱이 켜져 있는 동안 권한을 다시 묻지 않게
function vstatus(msg, isErr) { const v = $('#vstatus'); v.textContent = msg || ''; v.classList.toggle('hidden', !msg); v.dataset.err = isErr ? '1' : ''; if (isErr) { clearTimeout(vstatus.t); vstatus.t = setTimeout(() => vstatus(''), 5000); } }
function toggleMic() {
  if (rec) { rec.stop(); return; }
  if (!SR) { vstatus('이 브라우저는 음성 인식을 지원하지 않습니다 (Chrome·Safari 권장)', true); return; }
  rec = recObj ||= new SR(); rec.lang = 'ko-KR'; rec.continuous = true; rec.interimResults = true;
  rec.onresult = e => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) insertText(r[0].transcript.trim() + ' '); else interim += r[0].transcript;
    }
    vstatus('듣는 중 · ' + (interim || '말씀하세요'));
  };
  rec.onerror = e => vstatus(e.error === 'not-allowed' || e.error === 'service-not-allowed' ? '마이크 권한이 필요합니다. 마이크 버튼을 눌러 다시 시도하세요' : e.error === 'no-speech' ? '음성이 감지되지 않았습니다' : '음성 인식 오류: ' + e.error, true);
  rec.onend = () => { rec = null; $('#btnMic').classList.remove('rec'); if (!$('#vstatus').dataset.err) vstatus(''); };
  try { rec.start(); $('#btnMic').classList.add('rec'); vstatus('듣는 중 · 말씀하세요'); } catch (e) { rec = null; vstatus('음성 인식을 시작할 수 없습니다: ' + e.message, true); }
}

/* 서식 툴바 (선택 후 우클릭/길게 누르기) */
const fmtbar = $('#fmtbar'); let savedRange = null;
const coarse = matchMedia('(pointer:coarse)');
function showFmt(x, y) {
  fmtbar.classList.remove('hidden');
  const w = fmtbar.offsetWidth, h = fmtbar.offsetHeight;
  fmtbar.style.left = Math.max(8, Math.min(innerWidth - w - 8, x - w / 2)) + 'px';
  fmtbar.style.top = Math.max(8, Math.min(innerHeight - h - 8, y)) + 'px';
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
<div class="row" style="justify-content:flex-start"><button class="btn pri" id="mvNew">새 메모로 분리</button></div>
<p class="note">또는 합칠 메모 선택</p><div class="pick">${memoPicker(st.editingId) || '<div class="empty">다른 메모가 없습니다</div>'}</div>
<div class="row"><button class="btn" data-x>취소</button></div>`);
  const done = async target => {
    const move = s.el.querySelector('[name=mv]:checked').value === 'move';
    const piece = s.el.querySelector('#mvTs').checked ? `<div class="segp"><time>${esc(fmtTs(Date.now()))}</time>${inner}</div>` : `<div>${inner}</div>`;
    if (target) { await Revs.add(target); target.body = sanitize(target.body + piece); finalizeTags(target); await upsert(target); }
    else await upsert(newMemo(inner), false);
    if (move) {
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range); document.execCommand('delete');
      onEditorInput(); await flushEdit();
    }
    s.close(); render(); toast(target ? '메모에 합쳤습니다' : '새 메모로 분리했습니다');
  };
  s.el.querySelector('#mvNew').onclick = () => done(null);
  s.el.querySelector('.pick').onclick = e => { const b = e.target.closest('[data-id]'); if (b) done(memos.find(m => m.id === b.dataset.id)); };
}

/* 퀵슬롯 (프리셋) */
async function quickMemo(text, p) {
  await upsert(newMemo(esc(text) + (p.tag ? ` #${esc(p.tag)}` : '')), false);
  st.scrollBottom = S.sortDir === 'asc'; render(); toast(`${text} — 기록됨`);
}
function handlePreset(p) {
  const opts = String(p.options || '').split(',').map(x => x.trim()).filter(Boolean);
  if (p.type === 'check') return quickMemo(`${p.label} 완료`, p);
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
  const s = sheet(p.label, `<div class="field" style="border:0"><span class="lbl">값</span><span class="inl"><input type="number" inputmode="decimal" id="pv"> ${esc(p.unit || '')}</span></div><div class="row"><button class="btn" data-x>취소</button><button class="btn pri" id="pOk">기록</button></div>`);
  const inp = s.el.querySelector('#pv'); setTimeout(() => inp.focus(), 50);
  const ok = () => { if (inp.value === '') return; s.close(); quickMemo(`${p.label}: ${inp.value}${p.unit || ''}`, p); };
  s.el.querySelector('#pOk').onclick = ok; inp.onkeydown = e => { if (e.key === 'Enter') ok(); };
}

/* ---------- 선택·병합 ---------- */
async function setSelecting(on) { if (on) await finishMemo(); st.selecting = on; if (!on) st.sel.clear(); render(); }
function toggleSel(id) {
  st.sel.has(id) ? st.sel.delete(id) : st.sel.add(id);
  if (isPost() && !st.sel.size) { setSelecting(false); return; } // 포스트 모드: 하나도 안 고르면 선택 상태 해제
  render();
}
const selectedMemos = () => [...st.sel].map(id => memos.find(m => m.id === id)).filter(Boolean).sort((a, b) => a.createdAt - b.createdAt);
function openMerge() {
  const list = selectedMemos();
  if (list.length < 2) return toast('2개 이상 선택하세요');
  const s = sheet('메모 병합', `<p class="note">${list.length}개 메모를 작성시간 순서로 하나로 합칩니다.</p>
<label class="opt"><input type="radio" name="mts" value="prefix" checked> 작성시간을 각 내용 맨 앞에 표시</label>
<label class="opt"><input type="radio" name="mts" value="column"> 작성시간을 왼쪽 열에 정렬해 표시</label>
<label class="opt"><input type="radio" name="mts" value="none"> 작성시간 표시 안 함</label>
<label class="opt"><input type="checkbox" id="mDel" checked> 병합 후 원본 메모는 휴지통으로</label>
<div class="row"><button class="btn" data-x>취소</button><button class="btn pri" id="mOk">병합</button></div>`);
  s.el.querySelector('#mOk').onclick = async () => {
    const mb = mergeBody(list, s.el.querySelector('[name=mts]:checked').value, curGroup().shared);
    const m = newMemo(mb.body, { ...mb, cats: [...new Set(list.flatMap(x => x.cats || []))] });
    const del = s.el.querySelector('#mDel').checked, now = Date.now();
    if (del) list.forEach(x => { x.trashedAt = now; x.pinned = 0; });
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
async function* streamAI(prompt, system, signal, image = null) { // image: {mime, data(base64)} — 사진 글자 인식(OCR)용
  const p = S.ai.provider, key = await Secrets.get(p), model = S.ai.model[p];
  if (!key) throw new AIError(`${AI_INFO[p].name} API 키가 없습니다. 설정 › AI 요약에서 키를 등록하세요.`);
  const cContent = image ? [{ type: 'image', source: { type: 'base64', media_type: image.mime, data: image.data } }, { type: 'text', text: prompt }] : prompt;
  const gParts = image ? [{ inlineData: { mimeType: image.mime, data: image.data } }, { text: prompt }] : [{ text: prompt }];
  let r;
  try {
    r = p === 'claude'
      ? await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', signal, headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' }, body: JSON.stringify({ model, max_tokens: 4096, stream: true, system, messages: [{ role: 'user', content: cContent }] }) })
      : await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, { method: 'POST', signal, headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: gParts }] }) });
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
function buildPrompt(list, instruction) {
  const items = list.map(m => {
    const lines = mtext(m).split('\n'); const title = titleOf(m), shared = groupOf(m.groupId).shared;
    const rest = lines.slice(lines.findIndex(l => l.trim()) + 1).join('\n').trim();
    return `[작성일] ${fmtFull(m.createdAt)}${shared && m.author ? ` (작성자: ${m.author})` : ''}${m.eventDate ? ` [일정일] ${m.eventDate}` : ''}\n[제목] ${title}\n[본문]\n${rest || '(제목만 있음)'}${m.tags.length ? `\n[태그] ${m.tags.map(t => '#' + t).join(' ')}` : ''}`;
  }).join('\n\n---\n\n');
  const period = list.length ? `${fmtFull(list[0].createdAt)} ~ ${fmtFull(list[list.length - 1].createdAt)}` : '';
  return `${instruction}\n\n<memos count="${list.length}" period="${period}">\n${items}\n</memos>`;
}
async function openAI() {
  await flushEdit();
  const p = S.ai.provider, g = curGroup(), selList = st.selecting && st.sel.size ? selectedMemos() : null;
  const s = sheet('AI로 취합 요약', `
<p class="note" id="aiInfo"></p>
${selList ? '' : `<div class="field"><span class="lbl">기간 (${esc(gName(g))})</span><span class="inl"><input type="date" id="aiFrom" value="${dayKey(Date.now() - 6 * 864e5)}"> ~ <input type="date" id="aiTo" value="${dayKey(Date.now())}"></span></div>`}
<div class="field"><span class="lbl">요약 방식</span><select id="aiKind"><option value="general">일반 요약</option><option value="care">간병·건강 기록 리포트</option><option value="todo">할 일 추출</option><option value="custom">직접 입력</option></select></div>
<textarea id="aiInst" rows="3"></textarea>
<div class="row"><button class="btn" data-x>닫기</button><button class="btn pri" id="aiGo">요약 시작</button></div>
<div class="ai-out hidden" id="aiOut" aria-live="polite"></div><div class="ai-err hidden" id="aiErr"></div>
<div class="row hidden" id="aiDone"><button class="btn" id="aiCopy">클립보드 복사</button><button class="btn pri" id="aiSave">새 메모로 저장</button></div>`);
  const $s = q => s.el.querySelector(q), kind = $s('#aiKind'), inst = $s('#aiInst');
  const targets = () => {
    if (selList) return selList;
    const from = $s('#aiFrom').value, to = $s('#aiTo').value;
    return memos.filter(m => alive(m) && m.groupId === g.id && (!from || dayKey(m.createdAt) >= from) && (!to || dayKey(m.createdAt) <= to)).sort((a, b) => a.createdAt - b.createdAt);
  };
  const info = () => {
    const l = targets();
    $s('#aiInfo').innerHTML = `<b>${l.length}개 메모</b>${l.length ? ` · ${fmtFull(l[0].createdAt)} ~ ${fmtFull(l[l.length - 1].createdAt)}` : ''} · ${AI_INFO[p].name} (${esc(S.ai.model[p])})<br>메모 본문은 이 기기에서 ${AI_INFO[p].name} API로 직접 전송됩니다.${Secrets.has(p) ? '' : ' <span class="errmsg">API 키 미등록</span>'}`;
  };
  info(); s.el.querySelectorAll('#aiFrom,#aiTo').forEach(x => { x.onchange = info; });
  kind.value = S.ai.prompt ? 'custom' : 'general';
  const setInst = () => { inst.value = kind.value === 'custom' ? (S.ai.prompt || AI_PROMPTS.general) : AI_PROMPTS[kind.value]; };
  setInst(); kind.onchange = setInst;
  let ctrl = null, text = '', list = [];
  $s('#aiGo').onclick = async () => {
    if (ctrl) { ctrl.abort(); return; }
    list = targets(); if (!list.length) return toast('요약할 메모가 없습니다');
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
function validCats(arr) {
  const seen = new Set();
  return (Array.isArray(arr) ? arr : []).filter(c => c && typeof c.id === 'string' && CAT_ID.test(c.id) && typeof c.name === 'string' && c.name.trim() && !seen.has(c.id) && seen.add(c.id))
    .slice(0, 100).map(c => ({ id: c.id, name: c.name.trim().slice(0, 30) }));
}
const pendingList = () => memos.filter(m => m.updatedAt > (SS[m.groupId]?.at || 0));
async function syncNow(kind = 'auto') {
  if (!S.sync.enabled) return;
  if (st.syncing) { st.syncAgain = true; return; }
  if (!REPO_RE.test(S.sync.repo)) { if (kind === 'manual') toast('설정 › 동기화에서 저장소(owner/repo)를 입력하세요'); return; }
  if (!navigator.onLine) { SS._err = '오프라인 — 연결되면 다시 시도합니다'; updateSyncDot(); if (kind === 'manual') toast('오프라인입니다'); return; }
  st.syncing = true; st.syncTry = Date.now(); updateSyncDot();
  const stat = { pulled: 0, pushed: 0 }; let editPulled = false;
  try {
    const t0 = Date.now();
    await syncFile(S.sync.repo, 'simplememo/meta.json', '_meta', async (data, sha, prev) => {
      if (data && (data.updatedAt || 0) > (S.metaUpdatedAt || 0)) {
        S.groups = validGroups(data.groups); S.presets = validPresets(data.presets); S.metaUpdatedAt = data.updatedAt;
        if (Array.isArray(data.cats)) S.cats = validCats(data.cats); // 이전 버전이 쓴 meta에는 cats가 없음 → 로컬 유지
        if (Array.isArray(data.fonts)) S.userFonts = validFonts(data.fonts);
        if (!S.groups.some(g => g.id === S.currentGroup)) S.currentGroup = 'me';
        if (S.viewCat && !catOf(S.viewCat)) S.viewCat = '';
        await saveSettings(); applySettings();
      }
      const localNewer = (S.metaUpdatedAt || 0) > (prev.at || 0) && !(data && (data.updatedAt || 0) >= S.metaUpdatedAt);
      return !sha || localNewer ? { app: 'simplememo', v: 1, updatedAt: S.metaUpdatedAt || Date.now(), groups: S.groups, presets: S.presets, cats: S.cats, fonts: S.userFonts } : null;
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
          if (pulled.length) {
            for (const r of pulled) { // 덮어쓰기 전 로컬 내용은 수정 이력에 보관
              const l = memos.find(x => x.id === r.id);
              if (l && l.body !== r.body) await Revs.add(l);
              if (r.id === st.editingId) { editPulled = true; if (st.dirty || document.activeElement === editor) await Revs.add(r); }
            }
            await DB.putMany(pulled); pulled.forEach(m => { replaceLocal(m); pulledIds.add(m.id); }); stat.pulled += pulled.length;
          }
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
    if (editPulled && !st.dirty && document.activeElement !== editor) { // 다른 기기에서 고친 내용을 입력창에 반영
      const m = memos.find(x => x.id === st.editingId);
      if (!m || !alive(m)) resetComposer(); else { editor.innerHTML = m.body; st.images = [...(m.images || [])]; renderAttach(); }
    }
    if (stat.pulled) render();
    if (kind === 'manual') toast(`동기화 완료 · 받음 ${stat.pulled} · 보냄 ${stat.pushed}`);
  } catch (e) {
    SS._err = e.message; await saveSS(); if (kind === 'manual') toast('동기화 실패: ' + e.message);
  } finally {
    st.syncing = false; updateSyncDot();
    if (st.syncAgain) { st.syncAgain = false; setTimeout(() => syncNow(), 1000); }
  }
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
  const n = S.sync.enabled ? pendingList().length : 0, err = S.sync.enabled && SS._err;
  d.className = 'sync-dot ' + (err ? 'err' : st.syncing || n ? 'pending' : Upd.ready ? 'upd' : '');
  $('#btnMenu').title = err ? '동기화 오류: ' + SS._err : st.syncing ? '동기화 중…' : n ? `동기화 대기 ${n}건` : Upd.ready ? '새 버전이 있습니다' : '메뉴';
}
function syncStatusHTML() {
  const p = pendingList(), lastChange = p.length ? Math.max(...p.map(m => m.updatedAt)) : 0;
  return `<div class="note">마지막 동기화: <b>${SS._last ? fmtFull(SS._last) : '없음'}</b><br>
이후 변경: <b>${p.length}건</b>${lastChange ? ` (마지막 변경 ${fmtFull(lastChange)})` : ''}${(S.metaUpdatedAt || 0) > (SS._meta?.at || 0) ? ' · 메모방/퀵슬롯 설정 변경 있음' : ''}
${SS._err ? `<br><span class="errmsg">오류: ${esc(SS._err)}</span>` : ''}</div>`;
}
/* 동기화 시점 (설정 없이 항상): 입력 멈춘 뒤 5초(계속 쓰면 60초마다) · 앱 열 때 · 다시 볼 때(탭/앱 복귀, 창 포커스)
   · 백그라운드로 갈 때·닫을 때 · 온라인 복귀 · 화면을 보고 있는 동안 1분마다 받기 · 수동 버튼.
   GitHub API는 무료(인증 시 시간당 5,000회 한도, 변경 없음(304) 응답은 한도에서 빠짐). 1분 주기는 시간당 수십 회 수준 */
const SYNC_IDLE = 5000, SYNC_MAXWAIT = 60000, SYNC_POLL = 60000, SYNC_MINGAP = 10000;
function onLocalChange() {
  updateSyncDot();
  if (!S.sync.enabled) return;
  clearTimeout(st.syncDeb);
  st.syncFirst ||= Date.now();
  if (Date.now() - st.syncFirst > SYNC_MAXWAIT) { st.syncFirst = 0; syncNow(); return; }
  st.syncDeb = setTimeout(() => { st.syncFirst = 0; syncNow(); }, SYNC_IDLE);
}
function syncSoon(minGap = SYNC_MINGAP) { // 열기·복귀·포커스: 방금 동기화했으면 건너뜀(호출 횟수 절약)
  if (!S.sync.enabled || Date.now() - (st.syncTry || 0) < minGap) return;
  st.syncTry = Date.now(); syncNow();
}
function setupSync() {
  clearInterval(st.pollTimer);
  if (S.sync.enabled) st.pollTimer = setInterval(() => { if (!document.hidden && navigator.onLine) syncSoon(SYNC_POLL - 5000); }, SYNC_POLL); // 다른 사람·기기 변경 받기
  updateSyncDot();
}
/* ---------- 앱 업데이트 (서비스 워커) ---------- */
const Upd = { reg: null, ready: false, applying: false, notified: false };
async function initSW() {
  if (!('serviceWorker' in navigator) || !(location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname))) return;
  const hadCtrl = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if ((hadCtrl || Upd.applying) && !Upd.reloaded) { Upd.reloaded = true; location.reload(); } });
  try { Upd.reg = await navigator.serviceWorker.register('sw.js'); } catch { return; }
  const watch = w => w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) onUpdateReady(); });
  if (Upd.reg.waiting && navigator.serviceWorker.controller) onUpdateReady();
  watch(Upd.reg.installing);
  Upd.reg.addEventListener('updatefound', () => watch(Upd.reg.installing));
  setInterval(() => { if (!document.hidden) Upd.reg.update().catch(() => {}); }, 30 * 60 * 1000);
}
function onUpdateReady() {
  Upd.ready = true; updateSyncDot();
  if (S.autoUpdate) maybeApplyUpdate();
  else if (!Upd.notified) { Upd.notified = true; toast('새 버전이 있습니다 · 메뉴에서 업데이트'); }
}
function maybeApplyUpdate() { // 자동 업데이트: 메모를 쓰고 있지 않을 때만 적용
  if (!Upd.ready || !S.autoUpdate || st.editingId || st.dirty || textOf(editor.innerHTML) || st.images.length || rec) return;
  if (!$('#settings').classList.contains('hidden') || $('#modalRoot').children.length) return;
  applyUpdate();
}
async function applyUpdate() {
  await flushEdit();
  const w = Upd.reg?.waiting;
  if (!w) { location.reload(); return; }
  Upd.applying = true; w.postMessage('SKIP_WAITING');
}
async function checkUpdate() {
  if (!Upd.reg) return 'unsupported';
  try { await Upd.reg.update(); } catch { return 'offline'; }
  const w = Upd.reg.installing || Upd.reg.waiting;
  if (!w) return 'latest';
  if (w.state !== 'installed') await new Promise(res => { const f = () => { if (w.state === 'installed' || w.state === 'redundant') { w.removeEventListener('statechange', f); res(); } }; w.addEventListener('statechange', f); f(); });
  if (Upd.reg.waiting) { Upd.ready = true; updateSyncDot(); return 'ready'; }
  return 'latest';
}

/* ---------- 웹앱 설치 ---------- */
async function doInstall() {
  if (isStandalone()) return toast('이미 앱으로 설치되어 실행 중입니다');
  if (Install.prompt) { // 안드로이드·윈도우 (Chrome, Edge 등)
    const p = Install.prompt; Install.prompt = null;
    p.prompt();
    const { outcome } = await p.userChoice.catch(() => ({}));
    if (outcome === 'accepted') toast('설치를 시작했습니다');
    return;
  }
  if (isIOS()) return sheet('홈 화면에 추가', `<p>하단 또는 상단의 <b>[공유(네모 위 화살표)]</b> 버튼을 누른 뒤 <b>[홈 화면에 추가]</b>를 선택해 주세요.</p>
<div class="howto"><div><b class="n">1</b>${ico('share-ios')}<span>Safari의 <b>공유</b> 버튼</span></div><div><b class="n">2</b>${ico('addhome')}<span><b>홈 화면에 추가</b></span></div><div><b class="n">3</b>${ico('check')}<span>오른쪽 위 <b>추가</b></span></div></div>
<p class="note">iPhone·iPad는 자동 설치를 지원하지 않습니다. 홈 화면 앱과 Safari는 저장 공간이 따로라서, 설치 후에는 홈 화면 앱으로 쓰세요.</p><div class="row"><button class="btn pri" data-x>확인</button></div>`);
  sheet('앱 설치', `<p>기본 브라우저(Chrome, Safari 등)에서 접속하거나 브라우저 메뉴의 <b>'앱 설치 / Dock에 추가'</b> 기능을 이용해 주세요.</p><p class="note">카카오톡 등 다른 앱 안에서 열린 화면(인앱 브라우저)에서는 설치할 수 없습니다. 설치 창을 한 번 닫았다면 브라우저가 한동안 다시 띄우지 않을 수 있습니다.</p><div class="row"><button class="btn pri" data-x>확인</button></div>`);
}

/* ---------- 첫 실행 안내: 메모를 어디에 저장할지 ---------- */
function openOnboarding() {
  S.onboarded = true; saveSettings();
  const s = sheet('Simple Memo', `<p class="note" style="padding-top:0">메모를 어디에 저장할지 골라 주세요. 나중에 설정에서 언제든 바꿀 수 있습니다.</p>
<label class="field" style="border:0"><span class="lbl">내 이름</span><input type="text" id="obName" value="${esc(S.userName)}" placeholder="메모방에 표시될 이름"></label>
<div class="pick" style="margin-top:16px">
<button data-ob="local"><b>이 기기에만 저장</b><small>바로 시작합니다. 다른 기기와 공유되지 않으며, 브라우저 데이터를 지우면 메모도 지워집니다.</small></button>
<button data-ob="sync"><b>GitHub로 동기화</b><small>휴대폰·PC 어디서나 같은 메모를 봅니다. 내 비공개 저장소와 토큰이 필요합니다.</small></button>
<button data-ob="join"><b>초대코드로 메모방 참여</b><small>병간호 기록·가족 기록처럼 다른 사람이 만든 공유 메모방에 들어갑니다.</small></button>
</div>`);
  s.el.querySelector('.pick').onclick = e => {
    const b = e.target.closest('[data-ob]'); if (!b) return;
    const name = s.el.querySelector('#obName').value.trim();
    if (name) S.userName = name.slice(0, 40);
    saveSettings(); s.close(); render();
    if (b.dataset.ob === 'sync') { S.sync.enabled = true; saveSettings(); openSettings('동기화 (GitHub)'); }
    else if (b.dataset.ob === 'join') openSettings('메모방 · 공유');
    else editor.focus({ preventScroll: true });
  };
}

/* ---------- 가져오기 / 내보내기 ---------- */
const stamp = () => dayKey(Date.now()).replace(/-/g, '');
function exportJSON() {
  download(`simplememo-${stamp()}.json`, JSON.stringify({ app: 'simplememo', v: 1, exportedAt: Date.now(), groups: S.groups, presets: S.presets, memos: memos.filter(m => !m.deleted) }, null, 1));
}
function exportMD() {
  const g = curGroup(), arr = sortMemos(memos.filter(m => alive(m) && m.groupId === g.id));
  download(`simplememo-${g.name}-${stamp()}.md`, `# ${g.name}\n\n` + arr.map(m => `## ${titleOf(m)}\n_${fmtFull(m.createdAt)}${m.author && g.shared ? ' · ' + m.author : ''}_${m.tags.length ? ' ' + m.tags.map(t => '#' + t).join(' ') : ''}\n\n${mtext(m)}\n`).join('\n'), 'text/markdown');
}
function exportSimplenote() {
  const arr = memos.filter(m => alive(m) && m.groupId === S.currentGroup);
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
/* 설정 항목 빌더 — 굵은 항목명 + 작은 설명, 같은 폭 선택 버튼, 숫자는 −/+ (Simple Viewer 설정 화면 구성) */
const pressed = (v, cur) => String(v) === String(cur);
const fChips = (l, p, opts, { desc = '', cols = 0 } = {}) => `<div class="field"><span class="lbl">${l}</span><div class="chips" data-s="${p}"${cols ? ` style="--cols:${cols}"` : ''}>${opts.map(([v, t]) => `<button type="button" data-v="${esc(v)}" aria-pressed="${pressed(v, getPath(S, p))}">${esc(t)}</button>`).join('')}</div>${desc ? `<span class="desc">${desc}</span>` : ''}</div>`;
const fToggle = (l, p, desc = '') => `<label class="field toggle"><span>${l}${desc ? `<span class="desc">${desc}</span>` : ''}</span><input type="checkbox" data-s="${p}"${getPath(S, p) ? ' checked' : ''}></label>`;
const fText = (l, p, ph = '', desc = '') => `<label class="field"><span class="lbl">${l}</span><input type="text" data-s="${p}" value="${esc(getPath(S, p))}" placeholder="${esc(ph)}" autocomplete="off" spellcheck="false">${desc ? `<span class="desc">${desc}</span>` : ''}</label>`;
const numTxt = (v, unit) => `${Math.round(v * 100) / 100}${unit}`;
const fStep = (l, p, d, min, max, unit = '') => `<div><span class="lbl">${l}</span><div class="step" data-s="${p}" data-d="${d}" data-min="${min}" data-max="${max}" data-u="${unit}"><button type="button" data-dir="-1" aria-label="${l} 줄이기">−</button><output>${numTxt(getPath(S, p), unit)}</output><button type="button" data-dir="1" aria-label="${l} 늘리기">+</button></div></div>`;
const fPair = (a, b) => `<div class="field pair">${a}${b}</div>`;
const secretRow = (name, ph, link, linkText) => `<div class="field"><span class="lbl">${name === 'github' ? 'GitHub 토큰' : 'API 키'} <small style="font-weight:400;color:var(--sub)">· ${Secrets.has(name) ? '저장됨 (암호화)' : '미등록'}</small></span><input type="password" id="sec-${name}" placeholder="${esc(ph)}" autocomplete="off"><div class="btns" style="margin-top:8px"><button class="btn" data-sec-save="${name}">저장</button><button class="btn danger" data-sec-del="${name}">키 삭제</button></div><span class="desc"><a href="${link}" target="_blank" rel="noopener">${linkText}</a></span></div>`;
function fontField() { // 글꼴 버튼 + '＋ 내 글꼴 추가' + 내 글꼴 목록(삭제)
  const opts = [['base', '기본'], ...GFONTS.map(f => [f.id, f.name]), ...S.userFonts.map(f => ['u:' + f.name, ufLabel(f.name)])];
  const kb = n => (n > 1048576 ? (n / 1048576).toFixed(1) + 'MB' : Math.round(n / 1024) + 'KB');
  return `<div class="field"><span class="lbl">글꼴</span><div class="chips" data-s="fmt.font" style="--cols:3">${opts.map(([v, t]) => `<button type="button" data-v="${esc(v)}" aria-pressed="${pressed(v, S.fmt.font)}">${esc(t)}</button>`).join('')}<button type="button" id="ufAdd">＋ 내 글꼴 추가</button></div>
<input type="file" id="ufFile" accept=".ttf,.otf,.woff,.woff2" hidden>
${S.userFonts.map(f => `<div class="ufrow"><span class="grow">${esc(f.name)}</span><span class="desc" style="margin:0">${kb(f.size)}</span><button class="btn danger" data-ufdel="${esc(f.name)}">삭제</button></div>`).join('')}
<span class="desc">본명조·나눔명조·나눔고딕은 처음 고를 때 인터넷에서 받습니다. 내 글꼴(TTF·OTF·WOFF·WOFF2, 20MB 이하)은 동기화를 켜면 저장소에 보관되어 모든 기기에서 씁니다. 글꼴 사용권(라이선스)은 직접 확인하세요.</span></div>`;
}
function themeField() { // Simple Viewer '바탕과 글자색' · 전자잉크 · 자동 다크모드와 같은 구성
  const preset = THEMES.some(t => t.bg === S.theme.bg && t.fg === S.theme.fg);
  const rgb = k => { const v = hexToRgb(S.theme[k]); return `<div class="rgb" data-for="${k}"><b>${k === 'bg' ? '바탕' : '글자'}</b><input type="color" value="${S.theme[k].toLowerCase()}" aria-label="${k === 'bg' ? '바탕색' : '글자색'} 고르기">${['R', 'G', 'B'].map((n, i) => `<label>${n}<input type="number" min="0" max="255" data-c="${i}" value="${v[i]}"></label>`).join('')}</div>`; };
  return `<div class="field"><span class="lbl">바탕과 글자색</span>
<div class="swatches" id="themeSw">${THEMES.map(t => `<button type="button" data-bg="${t.bg}" data-fg="${t.fg}" style="background:${t.bg};color:${t.fg}" aria-pressed="${t.bg === S.theme.bg && t.fg === S.theme.fg}">${t.name}</button>`).join('')}</div>
<details class="custom" id="customColors"${preset ? '' : ' open'}><summary>사용자 색 지정 (RGB)</summary>${rgb('bg')}${rgb('fg')}</details>
<span class="desc">강조색(선택 표시 등)은 글자색을 씁니다.</span></div>
${fToggle('전자잉크 모드', 'eink', '흰 바탕·검은 글자 고정, 화면 효과·반투명·그림자 제거, 대비 강화')}
<div class="field"><span class="lbl">자동 다크모드</span><div class="chips" data-s="dark">${[['off', '끔'], ['system', '시스템 설정 따라'], ['time', '시간 지정']].map(([v, t]) => `<button type="button" data-v="${v}" aria-pressed="${S.dark === v}">${t}</button>`).join('')}</div>
<div class="tm" id="darkTimes"${S.dark === 'time' ? '' : ' hidden'}><label>시작 <input type="time" data-s="darkFrom" value="${esc(S.darkFrom)}"></label><label>종료 <input type="time" data-s="darkTo" value="${esc(S.darkTo)}"></label></div>
<span class="desc">어두운 시간에는 다크 테마(어두운 바탕)로 바뀝니다. 바탕이 이미 어두우면 그대로입니다.</span></div>`;
}
function catRows() {
  return S.cats.map((c, i) => `<tr data-i="${i}"><td><input data-ck="name" value="${esc(c.name)}" maxlength="30" aria-label="카테고리 이름"></td><td style="color:var(--sub);text-align:right">${memos.filter(m => alive(m) && (m.cats || []).includes(c.id)).length}개</td><td><button class="ib danger" data-cdel="${i}" aria-label="카테고리 삭제">${ico('x')}</button></td></tr>`).join('');
}
function presetRows() {
  return S.presets.map((p, i) => `<tr data-i="${i}"><td><input data-pk="label" value="${esc(p.label)}" aria-label="이름"></td>
<td><select data-pk="type" aria-label="종류">${[['check', '완료체크'], ['choice', '선택'], ['number', '숫자'], ['checklist', '체크리스트']].map(([v, t]) => `<option value="${v}"${p.type === v ? ' selected' : ''}>${t}</option>`).join('')}</select></td>
<td><input data-pk="options" value="${esc(p.options)}" placeholder="쉼표로 구분" aria-label="선택지"></td><td><input data-pk="unit" value="${esc(p.unit)}" aria-label="단위"></td>
<td><input data-pk="tag" value="${esc(p.tag)}" aria-label="태그"></td><td><button class="ib danger" data-pdel="${i}" aria-label="삭제">${ico('x')}</button></td></tr>`).join('');
}
function groupRows() {
  return S.groups.map((g, i) => `<tr data-i="${i}"><td><input data-gk="name" value="${esc(g.name)}" aria-label="메모방 이름"></td>
<td style="text-align:center"><input type="checkbox" data-gk="shared"${g.shared ? ' checked' : ''}${g.id === 'me' ? ' disabled' : ''} aria-label="공유"></td>
<td><input data-gk="repo" value="${esc(g.repo)}" placeholder="${g.id === 'me' ? '기본 저장소' : 'owner/shared-repo'}"${g.id === 'me' ? ' disabled' : ''} aria-label="저장소"></td>
<td>${g.id === 'me' ? '' : `<button class="btn" data-ginv="${i}">초대코드</button> <button class="ib danger" data-gdel="${i}" aria-label="숨기기">${ico('x')}</button>`}</td></tr>`).join('');
}
function openSettings(openSec) {
  const base = location.href.split(/[?#]/)[0], p = S.ai.provider, info = AI_INFO[p], inst = isStandalone();
  const el = $('#settings');
  closePop();
  el.innerHTML = `<div class="set-wrap"><div class="set-top"><button class="ib" id="setClose" aria-label="닫기">${ico('back')}</button><h2>설정</h2></div>
<details class="sec"><summary>기본</summary>
${fText('사용자 이름', 'userName', '메모방에 표시될 이름')}
${fChips('앱 열 때 보여줄 메모방', 'startGroup', [['last', '마지막으로 본 곳'], ...S.groups.map(g => [g.id, gName(g)])], { cols: 2 })}
${fChips('앱 시작 시', 'startMode', [['text', '입력 화면'], ['list', '메모 목록'], ['voice', '음성 메모']], { desc: '입력 화면: 앱을 열면(5분 넘게 나갔다 와도) 새 메모 화면부터. ✓ 버튼으로 바로 목록. 아이폰은 OS 제한으로 화면을 한 번 눌러야 키보드가 올라옵니다.' })}
${fToggle('메모방에서 작성자 자동 태그', 'autoAuthorTag', '공유 메모방에 쓴 메모에 #작성자이름 태그를 붙입니다')}</details>
<details class="sec"><summary>메모 목록</summary>
${fChips('보기 방식', 'layout', [['list', '목록'], ['post', '포스트']], { desc: '목록: 제목·시간과 내용. 포스트: 포스트잇처럼 한 화면에 여러 장, 눌러서 골라 한꺼번에 병합(길게 누르면 열기).' })}
${fChips('행 크기', 'rowSize', [['s', '작게'], ['m', '보통'], ['l', '크게']])}
${fChips('행 내용', 'rowLines', [[0, '제목만'], [1, '제목 + 1줄'], [2, '제목 + 2줄']])}
${fChips('포스트 배치 (가로×세로)', 'postGrid', [['1x2', '1×2'], ['1x3', '1×3'], ['2x2', '2×2'], ['2x3', '2×3'], ['3x3', '3×3']], { cols: 5 })}
${fChips('작성 시각', 'tsPos', [['head', '표시'], ['none', '숨김']])}
${fChips('정렬 기준', 'sort', [['created', '작성시간'], ['updated', '최근 수정'], ['event', '일정일'], ['title', '제목']], { cols: 4 })}
${fChips('정렬 방향', 'sortDir', [['asc', '최신이 아래'], ['desc', '최신이 위']])}
${fChips('PC 입력창 폭', 'desktopWidth', [['narrow', '좁게'], ['wide', '넓게'], ['full', '전체']], { desc: 'PC 목록 폭은 목록과 입력창 사이 경계선을 끌어서 화면의 15~40%로 조절합니다(두 번 클릭 = 기본값).' })}</details>
<details class="sec"><summary>시간 표시</summary>
<div class="field"><span class="lbl">표시 항목</span><div class="chips">${[['y', '연'], ['m', '월'], ['d', '일'], ['h', '시'], ['min', '분']].map(([k, t]) => `<button type="button" data-tg="ts.${k}" aria-pressed="${!!S.ts[k]}">${t}</button>`).join('')}</div><span class="desc">예시: <b id="tsPrev">${esc(fmtTs(Date.now()))}</b></span></div>
${fToggle('12시간제 (AM/PM)', 'hour12')}</details>
<details class="sec"><summary>글꼴 · 테마</summary>
${fontField()}
${fPair(fStep('제목 글자 크기', 'fmt.tsize', 1, 12, 32, 'px'), fStep('본문 글자 크기', 'fmt.size', 1, 12, 26, 'px'))}
${fPair(fStep('줄 간격', 'fmt.lh', 0.1, 1.1, 2.4), fStep('글자 간격', 'fmt.ls', 0.1, -1, 3, 'px'))}
${fPair(fStep('좌우 여백', 'fmt.px', 2, 4, 40, 'px'), fStep('위아래 여백', 'fmt.py', 2, 2, 30, 'px'))}
${themeField()}
<div class="preview"><div class="memo mrow"><div class="r1"><span class="ttl">미리보기 제목</span><span class="rt">${esc(fmtTs(Date.now()))}</span></div><div class="pv">오늘 점심 복약 완료, 수분 500ml #간병</div></div><div class="content">미리보기 제목\n오늘 점심 <mark>복약 완료</mark>, 수분 <span class="big">500ml</span>\n#간병</div></div></details>
<details class="sec"><summary>카테고리</summary>
<div class="note">메모 하나에 여러 카테고리를 붙일 수 있습니다. 상단 가운데 제목을 눌러 카테고리별로 보고, 그 상태에서 쓰는 메모는 자동으로 그 카테고리에 들어갑니다. 입력창 + 메뉴 › 카테고리, 또는 여러 개 선택 후 폴더 버튼으로 지정합니다.</div>
<table class="ptable"><colgroup><col><col style="width:64px"><col style="width:44px"></colgroup><tbody id="cBody">${catRows()}</tbody></table>
<div class="inl" style="padding:0 0 16px"><input type="text" id="cNew" placeholder="새 카테고리 이름" maxlength="30"><button class="btn" id="cAdd">추가</button></div></details>
<details class="sec"><summary>퀵슬롯</summary>
<div class="note">입력창 + 메뉴에 표시됩니다. 완료체크: 누르면 바로 "복약 완료" 기록 · 선택: 선택지 중 하나 기록 · 숫자: 값 입력 후 기록 · 체크리스트: 입력창에 체크리스트 삽입. 태그는 자동으로 붙습니다.</div>
<table class="ptable"><colgroup><col style="width:20%"><col style="width:19%"><col><col style="width:11%"><col style="width:14%"><col style="width:44px"></colgroup>
<thead><tr><th>이름</th><th>종류</th><th>선택지/항목</th><th>단위</th><th>태그</th><th></th></tr></thead><tbody id="pBody">${presetRows()}</tbody></table>
<div class="btns" style="padding-bottom:16px"><button class="btn" id="pAdd">퀵슬롯 추가</button></div></details>
<details class="sec"><summary>메모방 · 공유</summary>
<div class="note">공유 메모방(예: 병간호 기록, 가족 기록, 팀 업무)은 <b>별도 비공개 저장소</b>를 지정하고 함께 쓸 사람을 그 저장소의 Collaborator로 초대하세요. 기본 저장소를 공유하면 나의 메모까지 보입니다. 초대코드를 받은 사람은 아래 '참여'로 메모방을 추가합니다.</div>
<table class="ptable"><colgroup><col style="width:30%"><col style="width:48px"><col><col style="width:136px"></colgroup>
<thead><tr><th>이름</th><th>공유</th><th>저장소</th><th></th></tr></thead><tbody id="gBody">${groupRows()}</tbody></table>
<div class="field" style="border:0;padding-top:8px"><input type="text" id="gCode" placeholder="초대코드 붙여넣기" autocomplete="off"><div class="btns" style="margin-top:8px"><button class="btn" id="gAdd">메모방 추가</button><button class="btn" id="gJoin">초대코드로 참여</button></div></div></details>
<details class="sec"><summary>동기화 (GitHub)</summary>
${fToggle('동기화 사용', 'sync.enabled', '휴대폰·PC 어디서나 같은 메모를 봅니다')}
${secretRow('github', 'github_pat_...', 'https://github.com/settings/personal-access-tokens/new', '토큰 발급')}
${fText('기본 저장소', 'sync.repo', 'owner/simplememo-data')}${fText('브랜치', 'sync.branch', 'main')}
<div class="field"><span class="lbl">동기화 시점 (자동)</span><span class="desc" style="margin-top:0">입력을 멈추고 5초 뒤(계속 쓰는 중이면 1분마다) · 앱을 열 때 · 다른 앱/탭으로 가거나 닫을 때 · 다시 돌아올 때 · 화면을 보는 동안 1분마다 · 인터넷 다시 연결 · 메뉴의 '지금 동기화'.<br>비용: GitHub API는 무료입니다(토큰당 시간당 5,000회 한도, 변경 없음 응답은 한도에서 빠짐). 이 방식은 시간당 수십 회 수준입니다.</span>
${syncStatusHTML()}<div id="remoteRes" class="note" style="padding-top:0"></div>
<div class="btns"><button class="btn" id="sNow">지금 동기화</button><button class="btn" id="sChk">원격 변경 확인</button></div></div>
<div class="note">토큰: Fine-grained token → Repository access에서 데이터 저장소만 선택 → Permissions › Contents: <b>Read and write</b>. 토큰·키는 이 기기에 암호화 저장되며 GitHub 외에는 전송되지 않습니다.</div></details>
<details class="sec"><summary>AI 요약 (내 API 키)</summary>
${fChips('제공자', 'ai.provider', [['claude', 'Claude (Anthropic)'], ['gemini', 'Gemini (Google)']])}
${secretRow(p, info.ph, info.keyUrl, '키 발급 방법')}
<div class="field"><span class="lbl">모델</span><input type="text" data-s="ai.model.${p}" value="${esc(S.ai.model[p])}" list="modelList" autocomplete="off"><div class="btns" style="margin-top:8px"><button class="btn" id="aiTest">연결 테스트</button></div>
<datalist id="modelList"></datalist><span class="desc" id="aiTestRes">API 키는 이 브라우저에만 AES-GCM으로 암호화 저장되고, 요약 시 ${info.name} API로만 직접 전송됩니다.</span></div>
${fChips('사진 글자 인식(OCR)', 'ocr', [['device', '이 기기에서'], ['ai', 'AI로 (더 정확)']], { desc: `이 기기에서: 무료, 사진이 밖으로 나가지 않음. 반듯한 인쇄 글자에 적합하고 기울임꼴·손글씨는 정확도가 낮습니다.<br>AI로: 기울임꼴·손글씨·장식 글꼴까지 잘 읽지만 <b>사진이 ${info.name}에 전송</b>되고 API 사용료가 듭니다(위 키 사용).` })}</details>
<details class="sec"><summary>가져오기 · 내보내기</summary>
<div class="field"><div class="btns c2"><button class="btn" id="exJson">전체 백업 (JSON)</button><button class="btn" id="exMd">현재 메모방 Markdown</button><button class="btn" id="exSn">Simplenote용 JSON</button><button class="btn" id="imBtn">가져오기</button></div>
<input type="file" id="imFile" accept=".json,.txt,.md,.markdown,text/*" multiple hidden>
<span class="desc">가져오기 지원: Simple Memo 백업 JSON, Simplenote 내보내기 JSON, Google Keep(Takeout) JSON, TXT/MD 파일(파일 1개 = 메모 1개).<br>아이폰 메모·삼성노트 → 메모를 '공유 › 파일에 저장(텍스트)' 후 가져오기, 또는 공유 메뉴에서 Simple Memo로 보내기(안드로이드).</span></div></details>
<details class="sec"><summary>앱 설치 · 빠른 실행</summary>
<div class="field"><span class="lbl">웹앱 설치</span><button class="btn pri" id="instBtn"${inst ? ' disabled' : ''}>${inst ? '설치 완료됨' : '웹앱 설치'}</button></div>
<div class="note"><b>아이폰 단축어</b>: 단축어 앱 › 새 단축어 › 'URL 열기'에 아래 주소 → 잠금화면 위젯, 뒷면 탭(설정 › 손쉬운 사용 › 터치 › 뒷면 탭), 동작 버튼에 지정.<br>
· 바로 입력: <code>${esc(base)}</code><br>· 음성 메모 바로 시작: <code>${esc(base)}?voice=1</code><br>
· 앱을 거치지 않고 저장: '텍스트 입력 요청' → 'URL 열기' <code>${esc(base)}?add=</code> 뒤에 입력값 연결<br>
<b>안드로이드</b>: 설치한 앱 아이콘을 길게 눌러 '새 메모'·'음성 메모' 바로가기를 홈 화면에 고정. 다른 앱의 공유 메뉴에서 Simple Memo 선택 시 내용이 새 메모로 들어옵니다.</div>
<div class="btns" style="padding-bottom:16px"><button class="btn" data-copy="${esc(base)}">주소 복사</button><button class="btn" data-copy="${esc(base)}?voice=1">음성 주소 복사</button></div></details>
<details class="sec"><summary>앱 정보 · 업데이트</summary>
<div class="field"><span class="lbl">현재 버전</span><span class="ver">v${APP_VERSION}</span></div>
${fToggle('자동 업데이트', 'autoUpdate', '새 버전을 받아 두었다가 메모를 쓰고 있지 않을 때 적용합니다. 끄면 메뉴에 \'새 버전으로 업데이트\'가 표시됩니다.')}
<div class="field"><span class="lbl">수동 업데이트</span><div class="btns"><button class="btn" id="updCheck">${Upd.ready ? '지금 업데이트' : '업데이트 확인'}</button></div><span id="updRes" class="desc">${Upd.ready ? '새 버전이 준비되었습니다' : ''}</span></div></details>
</div>`;
  el.classList.remove('hidden');
  if (openSec) {
    const d = [...el.querySelectorAll('details.sec')].find(x => x.querySelector('summary').textContent === openSec);
    if (d) { d.open = true; requestAnimationFrame(() => d.scrollIntoView({ block: 'start' })); }
  } else el.querySelector('details.sec').open = true;
}
function afterSet(p) { // 설정 하나 바뀐 뒤 공통 처리
  saveSettings(); applySettings(); st.scrollBottom = true; render();
  const prev = $('#tsPrev'); if (prev) prev.textContent = fmtTs(Date.now());
  if (p === 'ai.provider') openSettingsKeep('AI 요약 (내 API 키)');
  if (p === 'sync.enabled') { setupSync(); if (S.sync.enabled) syncSoon(0); }
  if (THEME_KEYS.includes(p)) {
    const dt = $('#darkTimes'); if (dt) dt.hidden = S.dark !== 'time';
    $('#themeSw')?.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.bg === S.theme.bg && b.dataset.fg === S.theme.fg));
    applyTheme({ fromSettings: true });
  }
}
function onRgbInput(t) { // 사용자 색: 색 고르기 또는 R·G·B 숫자
  const box = t.closest('.rgb'), k = box.dataset.for;
  if (t.type === 'color') S.theme[k] = t.value.toUpperCase();
  else { const a = hexToRgb(S.theme[k]); a[+t.dataset.c] = t.value; S.theme[k] = rgbToHex(a); }
  const v = hexToRgb(S.theme[k]);
  box.querySelectorAll('input[type=number]').forEach(i => { if (i !== t) i.value = v[+i.dataset.c]; });
  const cp = box.querySelector('input[type=color]'); if (cp !== t) cp.value = S.theme[k].toLowerCase();
  afterSet('theme');
}
function bindSettings() {
  const el = $('#settings');
  el.addEventListener('input', e => {
    const t = e.target;
    if (t.closest('.rgb')) return onRgbInput(t);
    if (t.dataset.s) {
      const v = t.type === 'checkbox' ? t.checked : t.type === 'number' ? Number(t.value) : t.value;
      setPath(S, t.dataset.s, v);
      t.style.borderColor = t.dataset.s === 'sync.repo' && v && !REPO_RE.test(v) ? 'var(--danger)' : '';
      afterSet(t.dataset.s); return;
    }
    const cr = t.closest('#cBody tr');
    if (cr && t.dataset.ck) { const name = t.value.trim().slice(0, 30); if (name) { S.cats[cr.dataset.i].name = name; touchMeta(); saveSettings(); render(); onLocalChange(); } return; }
    const pr = t.closest('#pBody tr'); if (pr && t.dataset.pk) { S.presets[pr.dataset.i][t.dataset.pk] = t.dataset.pk === 'tag' ? t.value.replace(/[^\p{L}\p{N}_]/gu, '') : t.value; touchMeta(); saveSettings(); onLocalChange(); return; }
    const gr = t.closest('#gBody tr'); if (gr && t.dataset.gk) {
      const g = S.groups[gr.dataset.i];
      g[t.dataset.gk] = t.type === 'checkbox' ? t.checked : t.value.trim();
      if (t.dataset.gk === 'repo') t.style.borderColor = g.repo && !REPO_RE.test(g.repo) ? 'var(--danger)' : '';
      touchMeta(); saveSettings(); render();
    }
  });
  el.addEventListener('click', async e => {
    if (e.target.closest('#ufAdd')) return el.querySelector('#ufFile').click();
    const ud = e.target.closest('[data-ufdel]');
    if (ud) { if (await delUserFont(ud.dataset.ufdel)) openSettingsKeep('글꼴 · 테마'); return; }
    const sw = e.target.closest('#themeSw > button');
    if (sw) {
      S.theme = { bg: sw.dataset.bg, fg: sw.dataset.fg };
      el.querySelectorAll('.rgb').forEach(box => { const v = hexToRgb(S.theme[box.dataset.for]); box.querySelectorAll('input[type=number]').forEach(i => { i.value = v[+i.dataset.c]; }); box.querySelector('input[type=color]').value = S.theme[box.dataset.for].toLowerCase(); });
      return afterSet('theme');
    }
    const chip = e.target.closest('.chips[data-s] > button');
    if (chip) {
      const p = chip.parentElement.dataset.s, cur = getPath(S, p);
      setPath(S, p, typeof cur === 'number' ? +chip.dataset.v : chip.dataset.v);
      chip.parentElement.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b === chip));
      return afterSet(p);
    }
    const tg = e.target.closest('button[data-tg]');
    if (tg) { const v = !getPath(S, tg.dataset.tg); setPath(S, tg.dataset.tg, v); tg.setAttribute('aria-pressed', v); return afterSet(tg.dataset.tg); }
    const sb = e.target.closest('.step > button');
    if (sb) {
      const box = sb.parentElement, p = box.dataset.s;
      const v = Math.min(+box.dataset.max, Math.max(+box.dataset.min, Math.round(((+getPath(S, p) || 0) + +box.dataset.d * +sb.dataset.dir) * 100) / 100));
      setPath(S, p, v); box.querySelector('output').textContent = numTxt(v, box.dataset.u); return afterSet(p);
    }
    const t = e.target.closest('button'); if (!t) return;
    if (t.id === 'setClose') {
      el.classList.add('hidden'); el.innerHTML = ''; setupSync(); render(); maybeApplyUpdate();
      if (st.tab === 'memo' && !st.trash) editor.focus({ preventScroll: true }); return;
    }
    if (t.id === 'cAdd') {
      const inp = el.querySelector('#cNew'), name = inp.value.trim().slice(0, 30); if (!name) return;
      if (!S.cats.some(c => c.name === name)) S.cats.push({ id: 'c' + uid().replace(/-/g, '').slice(0, 10), name });
      touchMeta(); await saveSettings(); render(); onLocalChange(); return openSettingsKeep('카테고리');
    }
    if (t.dataset.cdel) {
      const c = S.cats[+t.dataset.cdel];
      if (!await confirmSheet(`'${c.name}' 카테고리를 삭제할까요? 메모는 지워지지 않고 이 카테고리만 빠집니다.`, '삭제')) return;
      const arr = memos.filter(m => (m.cats || []).includes(c.id)); arr.forEach(m => { m.cats = m.cats.filter(x => x !== c.id); });
      if (arr.length) await upsertMany(arr);
      S.cats.splice(+t.dataset.cdel, 1); if (S.viewCat === c.id) S.viewCat = '';
      touchMeta(); await saveSettings(); render(); onLocalChange(); return openSettingsKeep('카테고리');
    }
    if (t.dataset.secSave) {
      const n = t.dataset.secSave, v = el.querySelector('#sec-' + n).value.trim();
      if (!v) return toast('키를 입력하세요');
      await Secrets.set(n, v); toast('암호화해 저장했습니다'); return openSettingsKeep(n === 'github' ? '동기화 (GitHub)' : 'AI 요약 (내 API 키)');
    }
    if (t.dataset.secDel) { await Secrets.del(t.dataset.secDel); toast('키를 삭제했습니다'); return openSettingsKeep(t.dataset.secDel === 'github' ? '동기화 (GitHub)' : 'AI 요약 (내 API 키)'); }
    if (t.id === 'aiTest') {
      const res = el.querySelector('#aiTestRes'); res.textContent = '확인 중…';
      try {
        const ids = await aiTest(S.ai.provider);
        el.querySelector('#modelList').innerHTML = ids.map(i => `<option value="${esc(i)}">`).join('');
        const ok = ids.includes(S.ai.model[S.ai.provider]);
        res.innerHTML = `<span class="okmsg">연결 성공 · 사용 가능 모델 ${ids.length}개</span>${ok ? '' : '<br><span class="errmsg">현재 모델이 목록에 없습니다. 모델 칸을 눌러 선택하세요.</span>'}`;
      } catch (err) { res.innerHTML = `<span class="errmsg">${esc(err.message)}</span>`; }
      return;
    }
    if (t.id === 'instBtn') return doInstall();
    if (t.id === 'updCheck') {
      const res = el.querySelector('#updRes');
      if (Upd.ready) { res.textContent = '업데이트 중…'; return applyUpdate(); }
      t.disabled = true; res.textContent = '확인 중…';
      const r = await checkUpdate();
      t.disabled = false;
      res.textContent = { latest: '최신 버전입니다', ready: '새 버전을 받았습니다', offline: '확인 실패 (오프라인?)', unsupported: '이 환경에서는 지원하지 않습니다' }[r];
      if (r === 'ready') t.textContent = '지금 업데이트';
      return;
    }
    if (t.id === 'sChk') {
      t.disabled = true;
      try { el.querySelector('#remoteRes').innerHTML = (await checkRemote()).map(esc).join('<br>'); }
      catch (err) { el.querySelector('#remoteRes').innerHTML = `<span class="errmsg">${esc(err.message)}</span>`; }
      t.disabled = false; return;
    }
    if (t.id === 'pAdd') { S.presets.push({ id: uid(), label: '새 항목', type: 'check', options: '', unit: '', tag: '' }); }
    else if (t.dataset.pdel) { S.presets.splice(+t.dataset.pdel, 1); }
    else if (t.id === 'gAdd') { const id = 'g' + uid().replace(/-/g, '').slice(0, 12); S.groups.push({ id, name: '새 메모방', shared: true, repo: '' }); }
    else if (t.dataset.gdel) {
      const g = S.groups[+t.dataset.gdel];
      if (!await confirmSheet(`'${g.name}' 메모방을 목록에서 숨길까요? 메모 데이터는 지워지지 않으며 초대코드로 다시 추가할 수 있습니다.`, '숨기기')) return;
      S.groups.splice(+t.dataset.gdel, 1); if (S.currentGroup === g.id) S.currentGroup = 'me';
    } else if (t.dataset.ginv) {
      const g = S.groups[+t.dataset.ginv];
      if (!REPO_RE.test(g.repo)) return toast('공유 메모방은 먼저 별도 저장소(owner/repo)를 입력하세요');
      const code = 'SM1.' + b64enc(JSON.stringify({ id: g.id, name: g.name, repo: g.repo }));
      try { await navigator.clipboard.writeText(code); toast('초대코드를 복사했습니다'); } catch { sheet('초대코드', `<textarea style="width:100%" rows="4" readonly>${esc(code)}</textarea><div class="row"><button class="btn" data-x>닫기</button></div>`); }
      return;
    } else if (t.id === 'gJoin') {
      try {
        const j = JSON.parse(b64dec(el.querySelector('#gCode').value.trim().replace(/^SM1\./, '')));
        const [g] = validGroups([{ ...j, shared: true }]).filter(x => x.id === j.id);
        if (!g || !g.repo) throw 0;
        if (S.groups.some(x => x.id === g.id)) return toast('이미 참여한 메모방입니다');
        S.groups.push(g); toast(`'${g.name}' 메모방에 참여했습니다`);
      } catch { return toast('초대코드가 올바르지 않습니다'); }
    } else if (t.id === 'sNow') { await flushEdit(); await syncNow('manual'); return openSettingsKeep('동기화 (GitHub)'); }
    else if (t.id === 'exJson') return exportJSON();
    else if (t.id === 'exMd') return exportMD();
    else if (t.id === 'exSn') return exportSimplenote();
    else if (t.id === 'imBtn') return el.querySelector('#imFile').click();
    else if (t.dataset.copy) { try { await navigator.clipboard.writeText(t.dataset.copy); toast('복사했습니다'); } catch { toast(t.dataset.copy); } return; }
    else return;
    touchMeta(); await saveSettings(); applySettings(); render(); onLocalChange();
    openSettingsKeep(t.id === 'pAdd' || t.dataset.pdel ? '퀵슬롯' : '메모방 · 공유');
  });
  el.addEventListener('keydown', e => { if (e.target.id === 'cNew' && e.key === 'Enter') { e.preventDefault(); el.querySelector('#cAdd').click(); } });
  el.addEventListener('change', async e => {
    if (e.target.id === 'imFile' && e.target.files.length) importFiles([...e.target.files]);
    if (e.target.id === 'ufFile' && e.target.files[0]) { const f = e.target.files[0]; e.target.value = ''; await addUserFont(f); openSettingsKeep('글꼴 · 테마'); }
  });
}
function openSettingsKeep(secTitle) { // 다시 그려도 보던 섹션·스크롤 유지
  const scroll = $('#settings').scrollTop; openSettings(); $('#settings').scrollTop = scroll;
  $('#settings').querySelectorAll('details.sec').forEach(d => { d.open = d.querySelector('summary').textContent === secTitle; });
}

/* ---------- 탭·검색·이벤트 바인딩 ---------- */
async function setTab(t) {
  if (t === 'cal') await finishMemo();
  st.tab = t;
  if (t === 'cal') st.trash = false;
  $('#listPane').classList.toggle('hidden', t !== 'memo'); $('#calView').classList.toggle('hidden', t !== 'cal'); if (t !== 'memo') $('#pinBox').classList.add('hidden');
  $('#app').classList.toggle('cal', t === 'cal');
  if (t === 'memo') st.scrollBottom = true;
  render();
}
function openSearch(q = '') {
  if (st.tab !== 'memo') setTab('memo');
  st.searching = true; st.q = q; $('#q').value = q; render(); $('#q').focus();
}
function closeSearch() { st.searching = false; st.q = ''; $('#q').value = ''; st.scrollBottom = true; render(); }
async function openFromSearch(id) {
  const m = memos.find(x => x.id === id); if (!m) return;
  closeSearch();
  if (m.groupId !== S.currentGroup) await switchGroup(m.groupId);
  openMemo(id);
}
function bindMemoEvents(box) {
  let timer, sx, sy, longFired = false;
  box.addEventListener('pointerdown', e => {
    const el = e.target.closest('.memo'); if (!el || e.button > 0 || st.searching || st.trash || e.target.closest('.grip')) return;
    longFired = false; sx = e.clientX; sy = e.clientY;
    timer = setTimeout(async () => {
      longFired = true; navigator.vibrate?.(15);
      if (el.classList.contains('post')) { if (st.selecting) await setSelecting(false); openMemo(el.dataset.id); return; } // 포스트: 길게 누르면 열기
      if (!st.selecting) await setSelecting(true);
      toggleSel(el.dataset.id);
    }, 480);
  });
  const cancel = e => { if (e.type === 'pointermove' && Math.hypot(e.clientX - sx, e.clientY - sy) < 8) return; clearTimeout(timer); };
  ['pointermove', 'pointerup', 'pointercancel', 'pointerleave'].forEach(ev => box.addEventListener(ev, cancel));
  box.addEventListener('contextmenu', e => { if (e.target.closest('.memo') && coarse.matches) e.preventDefault(); });
  box.addEventListener('click', async e => {
    if (longFired) { longFired = false; return; }
    if (e.target.closest('#trashEmpty')) { emptyTrash(); return; }
    if (e.target.closest('.grip')) return;
    const chip = e.target.closest('.tagcloud [data-tag]'); if (chip) { openSearch('#' + chip.dataset.tag); return; }
    const el = e.target.closest('.memo'); if (!el) return;
    const id = el.dataset.id;
    if (st.trash) { openTrashItem(id); return; }
    if (st.searching) { openFromSearch(id); return; }
    if (el.classList.contains('post')) { if (!st.selecting) await setSelecting(true); toggleSel(id); return; } // 포스트: 누르면 선택
    if (st.selecting) { toggleSel(id); return; }
    openMemo(id);
  });
  box.addEventListener('dblclick', async e => { const el = e.target.closest('.memo.post'); if (!el) return; await setSelecting(false); openMemo(el.dataset.id); }); // PC: 포스트 두 번 클릭 = 열기
}function bind() {
  bindMemoEvents($('#memoList')); bindMemoEvents($('#pinBox')); bindMemoEvents($('#calDay')); bindSettings(); bindPinDrag(); bindSplitter();
  const keep = b => b.addEventListener('pointerdown', e => e.preventDefault()); // 누를 때 입력창 포커스(모바일 키보드) 유지
  ['#btnPlus', '#btnPhoto', '#btnMic', '#btnList'].forEach(s => keep($(s)));
  $('#btnList').onclick = goList;
  $('#btnMenu').onclick = openMainMenu;
  $('#groupBtn').onclick = openGroupMenu;
  $('#btnSearch').onclick = () => openSearch('');
  $('#searchBack').onclick = closeSearch;
  $('#q').oninput = e => { st.q = e.target.value; renderList(); };
  $('#q').onkeydown = e => { if (e.key === 'Escape') closeSearch(); };
  $('#selCancel').onclick = () => setSelecting(false);
  $('#actMerge').onclick = openMerge;
  $('#actAI').onclick = openAI;
  $('#actDel').onclick = async () => { if (st.sel.size && await deleteMemos([...st.sel])) setSelecting(false); };
  $('#actPin').onclick = async () => { if (st.sel.size) { await togglePin([...st.sel]); setSelecting(false); } };
  $('#actCat').onclick = () => { if (st.sel.size) openCatSheet([...st.sel]); };
  $('#actShare').onclick = () => { const arr = selectedMemos(); if (arr.length) shareText(arr.map(memoPlain).join('\n\n')); };
  $('#calPrev').onclick = () => { st.calMonth = new Date(st.calMonth.getFullYear(), st.calMonth.getMonth() - 1, 1); renderCal(); };
  $('#calNext').onclick = () => { st.calMonth = new Date(st.calMonth.getFullYear(), st.calMonth.getMonth() + 1, 1); renderCal(); };
  $('#calGrid').onclick = e => { const d = e.target.closest('.day'); if (!d) return; st.calDay = d.dataset.k; const [y, m] = d.dataset.k.split('-').map(Number); st.calMonth = new Date(y, m - 1, 1); renderCal(); };
  // 작성기
  editor.addEventListener('input', onEditorInput);
  editor.addEventListener('keydown', e => {
    if ((e.key === 'Enter' && (e.ctrlKey || e.metaKey)) || e.key === 'Escape') { e.preventDefault(); finishMemo({ focus: true }); }
  });
  editor.addEventListener('blur', () => { // 모바일: 키보드를 내리거나 목록을 누르면 작성 완료
    if (isDesk()) return;
    setTimeout(() => {
      if (st.expanded || st.opening || rec || document.hidden || !document.hasFocus()) return;
      if (document.activeElement === editor || $('#modalRoot').children.length || (st.keep && Date.now() - st.keep < 30000)) return;
      if (st.editingId || st.dirty || st.images.length) finishMemo();
    }, 200);
  });
  editor.addEventListener('paste', e => {
    const files = [...(e.clipboardData?.files || [])].filter(f => f.type.startsWith('image/'));
    e.preventDefault(); // 서식·스크립트 붙여넣기 차단 → 일반 텍스트만
    if (files.length) addImages(files);
    const text = e.clipboardData?.getData('text/plain'); if (text) document.execCommand('insertText', false, text);
  });
  editor.addEventListener('dragover', e => e.preventDefault());
  editor.addEventListener('drop', e => { const f = [...e.dataTransfer.files].filter(x => x.type.startsWith('image/')); if (f.length) { e.preventDefault(); addImages(f); } });
  $('#btnPlus').onclick = openPlusMenu;
  $('#btnMic').onclick = toggleMic;
  $('#btnPhoto').onclick = () => { st.keep = Date.now(); $('#fileImg').click(); };
  $('#fileImg').onchange = e => { st.keep = 0; addImages([...e.target.files]); e.target.value = ''; };
  $('#btnDone').onclick = goList;
  $('#btnHist').onclick = openHistory;
  $('#btnDelOne').onclick = async () => { const id = st.editingId; if (id && await deleteMemos([id])) { resetComposer(); render(); } };
  $('#btnShareOne').onclick = async () => { await flushEdit(); const m = memos.find(x => x.id === st.editingId); if (m) shareText(memoPlain(m)); };
  $('#evDate').onchange = () => { st.dirty = true; flushEdit(); };
  $('#attachBox').onclick = e => {
    const x = e.target.closest('.x'), o = e.target.closest('.ocr');
    if (x) { st.images.splice(+x.dataset.i, 1); st.dirty = true; renderAttach(); flushEdit(); }
    else if (o) runOCR(+o.dataset.i, o);
    else if (e.target.tagName === 'IMG') viewImage(e.target.src);
  };
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closePop(); });
  matchMedia('(min-width:900px)').addEventListener('change', () => { setExpanded(false); $('#app').classList.remove('focus'); render(); });
  // 체크리스트: 입력창에서 네모 칸을 누르면 완료 표시
  editor.addEventListener('click', e => { const c = e.target.closest('.chk'); if (c && editor.contains(c) && e.offsetX < parseFloat(getComputedStyle(c).paddingLeft)) { c.classList.toggle('on'); onEditorInput(); } });
  // 키보드가 올라와 있는 동안 아래 안전영역 여백 제거
  editor.addEventListener('focus', () => {
    if (coarse.matches) document.documentElement.classList.add('kbd');
    if (!isDesk() && !st.expanded) setExpanded(true); // 모바일: 메모 입력은 언제나 전체화면 (첫 진입·목록에서 새 메모 모두)
  });
  editor.addEventListener('blur', () => document.documentElement.classList.remove('kbd'));
  // 저장·동기화·업데이트 트리거
  addEventListener('online', () => syncSoon(0));
  addEventListener('focus', () => syncSoon()); // PC: 다른 창에서 돌아올 때
  addEventListener('pagehide', () => { flushEdit().then(() => { if (pendingList().length) syncNow(); }); }); // 닫을 때
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'hidden') { // 백그라운드·다른 탭/앱으로 갈 때
      st.hiddenAt = Date.now();
      await flushEdit();
      if (S.sync.enabled && pendingList().length) syncNow();
      maybeApplyUpdate();
    } else { // 다시 볼 때
      syncSoon(); purgeTrash(); Upd.reg?.update().catch(() => {});
      if (st.tab === 'memo' && !st.trash && !st.searching && !st.selecting && !$('#modalRoot').children.length && $('#settings').classList.contains('hidden')) {
        // 5분 넘게 나가 있다가 돌아오면 앱을 새로 연 것처럼 입력 화면부터
        if (!isDesk() && st.hiddenAt && Date.now() - st.hiddenAt > 5 * 60000 && !st.expanded) { await finishMemo(); startScreen(); }
        else if (isDesk() || st.expanded) editor.focus({ preventScroll: true });
      }
    }
  });
  // 모바일 키보드가 올라올 때 화면 높이 맞춤 + 문서가 밀려 올라가지 않게(노치 아래 흐려짐 방지)
  const vv = window.visualViewport;
  if (vv) {
    const fit = () => { document.documentElement.style.setProperty('--app-h', vv.height + 'px'); if (scrollY || scrollX) scrollTo(0, 0); };
    vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); fit();
  }
  addEventListener('scroll', () => { if (scrollY) scrollTo(0, 0); }, { passive: true });
}

/* ---------- 자체 점검 (?selftest=1) ---------- */
function selfTest() {
  const ok = [], fail = [], eq = (name, a, b) => (JSON.stringify(a) === JSON.stringify(b) ? ok : fail).push(name + (JSON.stringify(a) === JSON.stringify(b) ? '' : ` → ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`));
  eq('sanitize: script 제거', sanitize('a<script>x</script><img src=x onerror=alert(1)>b'), 'ab');
  eq('sanitize: 허용 태그·클래스 유지', sanitize('<mark style="x" onclick="y">h</mark><span class="big evil">B</span>'), '<mark>h</mark><span class="big">B</span>');
  eq('sanitize: 미허용 태그 풀기', sanitize('<font color=red><b>x</b></font><a href="javascript:1">y</a>'), '<b>x</b>y');
  eq('textOf 줄바꿈', textOf('<h3>제목</h3><div>본문1</div>본문2<br>끝'), '제목\n본문1\n본문2\n끝');
  eq('textOf 첫 줄 제목 분리', textOf('제목<div>본문</div><div><br></div><div>끝</div>'), '제목\n본문\n\n끝');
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
  const qm = { id: '_qt', body: '병원 방문<div>혈압 정상 #복약</div>', tags: ['복약'] };
  eq('검색: 단어+태그', matchQuery(qm, parseQuery('혈압  #복약')), true);
  eq('검색: 없는 태그', matchQuery(qm, parseQuery('#식사')), false);
  eq('이력: 같은 내용 중복 안 함', pushRev([{ body: 'a' }], { body: 'a' }).length, 1);
  eq('이력: 최대 개수 유지', pushRev([{ body: 'a' }, { body: 'b' }], { body: 'c' }, 2).map(r => r.body), ['b', 'c']);
  const ic = ingest({ id: 'k', groupId: 'me', body: 'x', cats: ['c1', 'bad id!', 'c1', 3], pinned: 5, trashedAt: 'x' });
  eq('ingest 카테고리·고정·휴지통', [ic.cats, ic.pinned, ic.trashedAt], [['c1'], 5, 0]);
  eq('validCats 검증', validCats([{ id: 'c1', name: ' 소설 ' }, { id: 'c1', name: '중복' }, { id: '<x>', name: 'a' }, { id: 'c2', name: '' }]), [{ id: 'c1', name: '소설' }]);
  eq('휴지통 메모는 목록 제외', [alive({ deleted: false, trashedAt: 0 }), alive({ deleted: false, trashedAt: 1 }), alive({ deleted: true })], [true, false, false]);
  const pa = applyPinOrder([{ id: 'x', pinned: 1 }, { id: 'y', pinned: 9 }, { id: 'z', pinned: 5 }], 100);
  eq('고정 순서: 끈 순서대로 정렬', [...pa].sort(byPin).map(m => m.id), ['x', 'y', 'z']);
  eq('validFonts 검증', validFonts([{ name: '내글꼴.ttf', size: 10 }, { name: '../x.ttf' }, { name: 'a.exe' }, { name: '내글꼴.ttf' }]), [{ name: '내글꼴.ttf', size: 10 }]);
  eq('글꼴 스택', [fontStack('NanumGothic').startsWith('"Nanum Gothic"'), fontStack('u:a.ttf').startsWith(`"${ufFamily('a.ttf')}"`), fontStack('base') === BASE_FONT], [true, true, true]);
  const d1 = new Date(2026, 0, 5, 9).getTime(), d2 = new Date(2026, 0, 6, 9).getTime();
  eq('달력 개수: 작성일·일정일, 한 메모 하루 1번', calCounts([{ createdAt: d1, eventDate: null }, { createdAt: d1, eventDate: '2026-01-05' }, { createdAt: d2, eventDate: '2026-01-05' }]), { '2026-01-05': 3, '2026-01-06': 1 });
  const un = S.userName; S.userName = '홍길동';
  eq('메모방 이름 한 줄', [gName({ id: 'me', name: '나의 메모' }), gName({ id: 'me', name: '내 일기' }), gName({ id: 'g1', name: '병간호' })], ['홍길동 메모', '내 일기', '병간호']);
  S.userName = un;
  eq('테마 색: 기본·전자잉크·잘못된 값', [smTheme.colors({ bg: '#F4ECD8', fg: '#5B4636', dark: 'off' }), smTheme.colors({ bg: '#F4ECD8', fg: '#5B4636', eink: true }), smTheme.colors({ bg: 'red', fg: 'x' })], [{ bg: '#F4ECD8', fg: '#5B4636' }, { bg: '#FFFFFF', fg: '#000000' }, { bg: '#FFFFFF', fg: '#1F1F1F' }]);
  eq('RGB 변환 왕복', rgbToHex(hexToRgb('#2b3a28')), '#2B3A28');
  console.log('[selftest] OK', ok.length, 'FAIL', fail.length, fail);
  return { ok: ok.length, fail };
}

/* ---------- 시작 ---------- */
(async function init() {
  S = deepMerge(structuredClone(DEF), (await DB.get('settings')) || {});
  if (S.startGroup !== 'last' && S.groups.some(g => g.id === S.startGroup)) S.currentGroup = S.startGroup;
  if (!S.groups.some(g => g.id === S.currentGroup)) S.currentGroup = 'me';
  if (S.layout !== 'post') S.layout = 'list'; // v2.0의 대화/카드 → 목록
  S.cats = validCats(S.cats); if (S.viewCat && !catOf(S.viewCat)) S.viewCat = '';
  S.userFonts = validFonts(S.userFonts);
  if (S.fmt.font === 'serif') S.fmt.font = 'NotoSerifKR'; // v2.1 이전 글꼴 값 → 새 목록 (그 외 없는 값은 applySettings에서 기본)
  SS = (await DB.get('syncState')) || {};
  memos = (await DB.all()) || [];
  applySettings(); bind();
  await purgeTrash();
  const prm = new URLSearchParams(location.search);
  if (prm.has('selftest')) { window.__selftest = selfTest(); }
  const add = prm.get('add');
  if (add && add.trim()) { await upsert(newMemo(textToHtml(add.trim())), false); toast('메모를 저장했습니다'); }
  const shared = [prm.get('title'), prm.get('text'), prm.get('url')].filter(Boolean).join('\n');
  const draft = localStorage.getItem('sm.draft'); // v1 임시저장 → 메모로 옮김
  if (shared || draft) { editor.innerHTML = shared ? textToHtml(shared) : sanitize(draft); st.dirty = true; await flushEdit(); localStorage.removeItem('sm.draft'); }
  if (prm.toString() && !prm.has('selftest')) history.replaceState(null, '', location.pathname);
  render(); setupSync();
  watchNight();
  let reopen = null; try { reopen = sessionStorage.getItem('sm.reopenSet'); sessionStorage.removeItem('sm.reopenSet'); } catch {}
  if (reopen) openSettings(reopen); // 테마를 바꿔 다시 연 경우(아이폰 홈 화면 앱) 설정 화면 그대로
  else startScreen();
  if (!S.onboarded && !prm.has('selftest')) { if (memos.length) { S.onboarded = true; saveSettings(); } else openOnboarding(); } // 기존 사용자는 건너뜀
  if (prm.get('voice') === '1' || S.startMode === 'voice') toggleMic();
  syncSoon(0); // 앱 열 때
  initSW();
})();
