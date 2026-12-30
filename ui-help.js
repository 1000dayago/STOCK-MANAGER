
/* ui-help.js - 설명은 물음표(?)로 숨기고 꼭 필요한 한 줄만 보이게: 긴 힌트 문단을 자동으로 압축 + 카드 색상 톤 */
(function (root) {
  'use strict';
  const SM = root.SM, A = SM.app;
  const MAXVIS = 64, MINLEN = 72;
  function firstSentence(t) { // 보이는 한 줄: 첫 문장(너무 길면 잘라서 …)
    const m = t.match(/^(.{14,}?[.!?。](?=\s|$)|.{14,}?다\.(?=\s|$))/);
    let f = m ? m[1] : t; if (f.length > MAXVIS + 14) f = f.slice(0, MAXVIS).replace(/[\s,·(]+\S*$/, '') + '…';
    return f;
  }
  const TONES = [[/날짜별 신호/, 'indigo'], [/수수료|세금|동기화|백업|자동 수집|앱 정보|링크|수집/, 'slate'], [/실현 손익/, 'emerald'], [/오늘 할 일|할 일/, 'indigo'], [/차트|공시|뉴스|재무/, 'sky'], [/배당|일정|메모/, 'slate'], [/적용 전략|전략/, 'violet'], [/관심/, 'amber'], [/매도/, 'sky'], [/매수|신호/, 'rose'], [/전략|포트폴리오|시뮬레이션|백테스트/, 'violet'], [/손익|성과|결과|수익/, 'emerald'], [/자산|요약|보유|내 종목/, 'teal'], [/배당|일정|메모|공시|뉴스/, 'slate']];
  A.compactHints = function (scope) {
    if (!scope || !scope.querySelectorAll) return;
    scope.querySelectorAll('p.hint:not(.keep):not(.hq):not(.warn), p.hint.warn.fold:not(.hq)').forEach((p) => {
      if (p.closest('details') || p.querySelector('button,a,input,select,textarea,details,table,ul,ol')) return; // 접이식 안의 설명은 이미 접혀 있으니 그대로
      const full = p.textContent.replace(/\s+/g, ' ').trim(); if (full.length < MINLEN) return;
      const first = firstSentence(full); if (first.length >= full.length - 6) return;
      p.classList.add('hq'); p.textContent = '';
      p.appendChild(document.createTextNode(first + ' '));
      const b = document.createElement('button'); b.type = 'button'; b.className = 'qm'; b.setAttribute('data-act', 'qm'); b.setAttribute('aria-label', '자세한 설명 보기'); b.setAttribute('data-t', full); b.textContent = '?'; p.appendChild(b);
    });
    /* 확대(v1.193): 남겨 두던 긴 안내(.keep)·긴 설명 문단(p.muted)은 첫 문장 + ?, 긴 경고(.warn)는 첫 문장 + ! 로. 데이터 줄(.regime)·.nocq 는 그대로 */
    scope.querySelectorAll('p.hint.keep:not(.hq):not(.warn):not(.regime):not(.nocq), div.hint.keep:not(.hq):not(.warn):not(.regime):not(.nocq), p.muted:not(.hq):not(.nocq):not(.hint), p.hint.warn:not(.hq):not(.fold):not(.regime):not(.nocq)').forEach((p) => {
      if (p.closest('details,#modal-root,.qbody,.qmpop') || p.querySelector('button,a,input,select,textarea,details,table,ul,ol,canvas')) return;
      const warn = p.classList.contains('warn'), full = p.textContent.replace(/\s+/g, ' ').trim(); if (full.length < (warn ? 80 : p.classList.contains('hint') ? 80 : 90)) return;
      const first = firstSentence(full); if (first.length >= full.length - 6) return;
      const ico = p.querySelector('svg'); p.classList.add('hq'); p.textContent = ''; if (ico) { p.appendChild(ico); p.appendChild(document.createTextNode(' ')); }
      p.appendChild(document.createTextNode(first + ' '));
      const b = document.createElement('button'); b.type = 'button'; b.className = warn ? 'qm warn' : 'qm'; b.setAttribute('data-act', 'qm'); b.setAttribute('aria-label', warn ? '주의 내용 자세히 보기' : '자세한 설명 보기'); b.setAttribute('data-t', full); b.textContent = warn ? '!' : '?'; p.appendChild(b);
    });
    A.simplify(scope);
    scope.querySelectorAll('.card:not([data-tone])').forEach((c) => { const h = c.querySelector(':scope > h2, :scope > h3, :scope > .row > h2, :scope > .sec-h h2, :scope > .row > h3, :scope > summary .st'); if (!h) return; const t = h.textContent; const m = TONES.find(([re]) => re.test(t)); if (m) c.setAttribute('data-tone', m[1]); });
  };
  /* ---------- 화면 단순화: 설명 문단·제목 옆 보조 글자는 제목 옆 ? 로, 카드는 접기/펼치기(선택은 기기에 기억) ---------- */
  const FOLD_DEFAULT = /다가오는 일정|최근 매매|체결 품질|이 앱에 대하여/;
  const foldMem = () => { try { return JSON.parse(localStorage.getItem('sm_fold') || '{}') || {}; } catch (e) { return {}; } };
  const foldSave = (m) => { try { localStorage.setItem('sm_fold', JSON.stringify(m)); } catch (e) { /* 저장 불가여도 화면은 동작 */ } };
  const titleOf = (h) => { let t = ''; h.childNodes.forEach((n) => { if (n.nodeType === 3) t += n.textContent; else if (n.nodeType === 1 && !n.matches('small,.count,.qm,.cfold,button')) t += n.textContent; }); return t.replace(/\s+/g, ' ').trim(); };
  A.simplify = function (scope) {
    const view = (A.ui && A.ui.view) || '';
    scope.querySelectorAll('section.card').forEach((c) => {
      if (c.closest('#modal-root') || c.classList.contains('empty') || c.querySelector('canvas')) return;
      const h = c.querySelector(':scope > h2, :scope > .row > h2, :scope > .sec-h > h2, :scope > .sec-h h2'); if (!h) return;
      /* 1) 제목 옆 보조 설명(small.muted) → ? */
      h.querySelectorAll(':scope > small.muted:not([data-q])').forEach((sm) => { const t = sm.textContent.replace(/\s+/g, ' ').trim(); sm.setAttribute('data-q', '1'); if (t.length < 3 || sm.querySelector('button,a,input,select')) return; sm.hidden = true; const b = document.createElement('button'); b.type = 'button'; b.className = 'qm'; b.setAttribute('data-act', 'qm'); b.setAttribute('aria-label', '설명 보기'); b.dataset.t = t.replace(/^[(（]|[)）]$/g, ''); b.textContent = '?'; sm.after(b); });
      /* 2) 카드 안 설명 문단(p.hint, 버튼·링크가 없는 것) → 제목 옆 ? (경고 .warn 은 그대로 둠) */
      c.querySelectorAll('p.hint:not(.warn):not(.hq):not(.keep)').forEach((p) => { if (p.closest('details') || p.querySelector('button,a,input,select,textarea,details,table,ul,ol')) return; if (p.closest('section.card') !== c) return; const full = p.textContent.replace(/\s+/g, ' ').trim(); if (!full) return; const b = document.createElement('button'); b.type = 'button'; b.className = 'qm'; b.setAttribute('data-act', 'qm'); b.setAttribute('aria-label', '설명 보기'); b.dataset.t = full; b.textContent = '?'; h.appendChild(b); p.remove(); });
      /* 3) 접기/펼치기 */
      if (!h.querySelector('.cfold') && !c.classList.contains('nofold')) {
        const key = view + ':' + titleOf(h), mem = foldMem(); const folded = key in mem ? !!mem[key] : FOLD_DEFAULT.test(titleOf(h));
        const b = document.createElement('button'); b.type = 'button'; b.className = 'cfold'; b.setAttribute('data-act', 'cfold'); b.dataset.k = key; b.setAttribute('aria-label', '접기/펼치기'); b.textContent = '▾';
        h.appendChild(b); c.classList.add('foldable'); c.classList.toggle('folded', folded); b.setAttribute('aria-expanded', String(!folded));
        const head = h.parentElement === c ? h : h.closest('.row,.sec-h'); if (head && head.parentElement === c) head.classList.add('cfhead'); else h.classList.add('cfhead');
      }
    });
  };
  A.handlers.cfold = (el) => { const c = el.closest('section.card'); if (!c) return; const f = !c.classList.contains('folded'); c.classList.toggle('folded', f); el.setAttribute('aria-expanded', String(!f)); const m = foldMem(); m[el.dataset.k] = f ? 1 : 0; foldSave(m); };
  /* 나중에 채워지는 카드(홈 오늘 할 일·가격 사다리 등)에도 적용 */
  if (typeof document !== 'undefined' && document.body) { let t = 0; new MutationObserver(() => { if (t) return; t = requestAnimationFrame(() => { t = 0; const m = document.querySelector('main'); if (m) A.compactHints(m); }); }).observe(document.body, { childList: true, subtree: true }); }
  // ? 눌렀을 때 뜨는 설명 말풍선(한 번에 하나, 바깥을 누르면 닫힘)
  function closePop() { const e = document.getElementById('qmpop'); if (e) e.remove(); }
  A.handlers.qm = (el, ev) => {
    if (ev) ev.stopPropagation(); const had = document.getElementById('qmpop'); const same = had && had.dataset.for === (el.dataset.t || '').slice(0, 40); closePop(); if (same) return;
    const pop = document.createElement('div'); popY = window.scrollY; pop.id = 'qmpop'; pop.className = 'qmpop'; pop.setAttribute('role', 'tooltip'); pop.dataset.for = (el.dataset.t || '').slice(0, 40);
    pop.textContent = el.dataset.t || ''; if (el.classList.contains('warn')) pop.classList.add('warn'); document.body.appendChild(pop);
    const r = el.getBoundingClientRect(), w = Math.min(320, window.innerWidth - 24); pop.style.width = w + 'px';
    let left = Math.max(12, Math.min(window.innerWidth - w - 12, r.left + r.width / 2 - w / 2)); pop.style.left = left + 'px';
    const below = r.bottom + 8, h = pop.offsetHeight; pop.style.top = (below + h < window.innerHeight - 70 ? below : Math.max(8, r.top - h - 8)) + 'px';
  };
  document.addEventListener('click', (e) => { if (!(e.target.closest && e.target.closest('[data-act=qm],.deepc,#qmpop'))) closePop(); });
  let popY = 0; window.addEventListener('scroll', () => { if (Math.abs(window.scrollY - popY) > 24) closePop(); }, { passive: true }); /* 누를 때의 작은 흔들림에는 닫지 않음 */
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePop(); });
  A.help = (text) => `<button type="button" class="qm" data-act="qm" aria-label="자세한 설명 보기" data-t="${String(text).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')}">?</button>`;
})(typeof globalThis !== 'undefined' ? globalThis : this);
