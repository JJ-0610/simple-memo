// 테마(바탕·글자색)를 첫 화면 그리기 전에 적용 — Simple Viewer와 같은 테마·자동 다크모드·전자잉크 규칙.
// CSP가 인라인 스크립트를 막으므로 별도 파일. app.js도 smTheme.colors를 같이 쓴다.
(function () {
  'use strict';
  var NIGHT = { bg: '#16191E', fg: '#B8BCB4' }, EINK = { bg: '#FFFFFF', fg: '#000000' };
  var HEX = /^#[0-9a-f]{6}$/i;
  function isDark(hex) { var n = parseInt(String(hex).replace('#', ''), 16) || 0; return ((n >> 16 & 255) * .299 + (n >> 8 & 255) * .587 + (n & 255) * .114) < 128; }
  function toMin(s) { var p = String(s || '0:0').split(':'); return (+p[0] || 0) * 60 + (+p[1] || 0); }
  function nightOn(t) {
    if (t.dark === 'system') return matchMedia('(prefers-color-scheme: dark)').matches;
    if (t.dark === 'time') {
      var a = toMin(t.darkFrom), b = toMin(t.darkTo), d = new Date(), c = d.getHours() * 60 + d.getMinutes();
      return a === b ? false : a < b ? (c >= a && c < b) : (c >= a || c < b);
    }
    return false;
  }
  function colors(t) {
    t = t || {};
    if (t.eink) return EINK;
    var bg = HEX.test(t.bg) ? t.bg : '#FFFFFF', fg = HEX.test(t.fg) ? t.fg : '#1F1F1F';
    return nightOn(t) && !isDark(bg) ? NIGHT : { bg: bg, fg: fg };
  }
  function apply(t) {
    var c = colors(t), R = document.documentElement;
    R.style.setProperty('--tbg', c.bg); R.style.setProperty('--tfg', c.fg);
    R.classList.toggle('tdark', isDark(c.bg)); R.classList.toggle('eink', !!(t && t.eink));
    R.style.backgroundColor = c.bg;
    var m = document.querySelector('meta[name=theme-color]');
    if (!m || m.content !== c.bg) { // 사파리는 기존 태그 값 변경을 놓치는 경우가 있어 새 태그로 교체
      var n = document.createElement('meta'); n.name = 'theme-color'; n.content = c.bg;
      if (m) m.replaceWith(n); else document.head.appendChild(n);
    }
    var cs = document.querySelector('meta[name=color-scheme]'); if (cs) cs.content = isDark(c.bg) ? 'dark' : 'light';
    return c;
  }
  window.smTheme = { NIGHT: NIGHT, isDark: isDark, nightOn: nightOn, colors: colors, apply: apply };
  try {
    var t = JSON.parse(localStorage.getItem('sm.theme') || 'null');
    if (!t) return;
    var c = apply(t);
    // 아이폰 홈 화면 앱: 상단 상태바 모양은 앱 시작 때만 반영 → 어두운 테마는 상태바 아래까지 바탕색
    if (isDark(c.bg)) document.querySelector('meta[name=apple-mobile-web-app-status-bar-style]').content = 'black-translucent';
  } catch (e) {}
})();
