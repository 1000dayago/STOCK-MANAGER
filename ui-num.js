/* ui-num.js - 숫자 입력칸(금액·수량·가격 등)에 세 자리마다 쉼표를 자동으로 넣어 보기 좋게 합니다.
 * 앱 코드는 쉼표 없는 값을 그대로 읽습니다: 입력·변경·클릭·제출 직전에 쉼표를 걷어내고, 끝난 뒤 다시 넣습니다. */
(function (root) {
  'use strict';
  const SM = (root.SM = root.SM || {});
  const SEL = 'input[type=number], input[inputmode=decimal], input[inputmode=numeric]';
  const isNum = (el) => el && el.tagName === 'INPUT' && el.matches(SEL) && !el.hasAttribute('data-nocomma') && !el.readOnly;
  const PURE = /^-?[\d,]*\.?\d*$/;
  // 숫자만 있는 문자열에 쉼표 넣기(소수점·끝의 점·마이너스 유지). 숫자 모양이 아니면(예: "5, 20, 60") 그대로 둠
  SM.commaFmt = (v) => {
    const s = String(v == null ? '' : v); if (!s || !PURE.test(s)) return s;
    const neg = s[0] === '-', body = s.replace(/^-/, '').replace(/,/g, ''), dot = body.indexOf('.'), ip = dot < 0 ? body : body.slice(0, dot), rest = dot < 0 ? '' : body.slice(dot);
    return (neg ? '-' : '') + ip.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + rest;
  };
  SM.commaRaw = (v) => { const s = String(v == null ? '' : v); return PURE.test(s) ? s.replace(/,/g, '') : s; };
  function prep(el) { // 숫자 칸을 글자 칸으로(쉼표를 보이려면 text 여야 함). 숫자 키패드는 inputmode 로 유지
    if (el.type === 'number') { el.type = 'text'; if (!el.getAttribute('inputmode')) el.setAttribute('inputmode', 'decimal'); el.removeAttribute('min'); el.removeAttribute('max'); el.removeAttribute('step'); }
  }
  function show(el) { if (!isNum(el)) return; prep(el); const f = SM.commaFmt(el.value); if (f !== el.value) el.value = f; }
  function scan(rootEl) { (rootEl || document).querySelectorAll(SEL).forEach(show); }
  function stripAll(scope) { (scope || document).querySelectorAll(SEL).forEach((el) => { if (isNum(el)) { const r = SM.commaRaw(el.value); if (r !== el.value) el.value = r; } }); }
  let pending = 0;
  const later = () => { if (pending) return; pending = setTimeout(() => { pending = 0; scan(document); }, 0); };
  if (typeof document === 'undefined') return;
  // 입력 중: 쉼표를 걷고 앱이 읽게 한 뒤(버블 단계 이후) 다시 넣되 커서 위치(숫자 개수 기준)를 지킴
  document.addEventListener('input', (e) => {
    const el = e.target; if (!isNum(el)) return;
    prep(el); const pos = el.selectionStart == null ? null : el.selectionStart, digitsBefore = pos == null ? null : el.value.slice(0, pos).replace(/[^\d.]/g, '').length;
    const raw = SM.commaRaw(el.value); if (raw !== el.value) el.value = raw;
    Promise.resolve().then(() => { // 같은 입력 처리가 끝난 직후(다음 키 입력 전)에 다시 넣음
      if (!document.contains(el) || !isNum(el)) return; const f = SM.commaFmt(el.value); if (f === el.value) return; el.value = f;
      if (digitsBefore != null && document.activeElement === el) { let n = 0, i = 0; for (; i < f.length && n < digitsBefore; i++) if (/[\d.]/.test(f[i])) n++; try { el.setSelectionRange(i, i); } catch (x) { /* 무시 */ } }
    });
  }, true);
  const strip = (e) => { const t = e.target; if (e.type === 'click') { stripAll(document); later(); } else if (e.type === 'submit') { stripAll(t); later(); } else if (isNum(t)) { const r = SM.commaRaw(t.value); if (r !== t.value) t.value = r; later(); } };
  document.addEventListener('change', strip, true); document.addEventListener('submit', strip, true); document.addEventListener('click', strip, true);
  document.addEventListener('focusout', (e) => { if (isNum(e.target)) setTimeout(() => show(e.target), 0); }, true);
  if (typeof MutationObserver !== 'undefined') new MutationObserver(later).observe(document.documentElement, { childList: true, subtree: true });
  if (document.readyState !== 'loading') later(); else document.addEventListener('DOMContentLoaded', later);
})(typeof globalThis !== 'undefined' ? globalThis : this);
