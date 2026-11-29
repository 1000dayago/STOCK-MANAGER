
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
    scope.querySelectorAll('.card:not([data-tone])').forEach((c) => { const h = c.querySelector(':scope > h2, :scope > h3, :scope > .row > h2, :scope > .sec-h h2, :scope > .row > h3, :scope > summary .st'); if (!h) return; const t = h.textContent; const m = TONES.find(([re]) => re.test(t)); if (m) c.setAttribute('data-tone', m[1]); });
  };
  // ? 눌렀을 때 뜨는 설명 말풍선(한 번에 하나, 바깥을 누르면 닫힘)
  function closePop() { const e = document.getElementById('qmpop'); if (e) e.remove(); }
  A.handlers.qm = (el, ev) => {
    if (ev) ev.stopPropagation(); const had = document.getElementById('qmpop'); const same = had && had.dataset.for === (el.dataset.t || '').slice(0, 40); closePop(); if (same) return;
    const pop = document.createElement('div'); pop.id = 'qmpop'; pop.className = 'qmpop'; pop.setAttribute('role', 'tooltip'); pop.dataset.for = (el.dataset.t || '').slice(0, 40);
    pop.textContent = el.dataset.t || ''; document.body.appendChild(pop);
    const r = el.getBoundingClientRect(), w = Math.min(320, window.innerWidth - 24); pop.style.width = w + 'px';
    let left = Math.max(12, Math.min(window.innerWidth - w - 12, r.left + r.width / 2 - w / 2)); pop.style.left = left + 'px';
    const below = r.bottom + 8, h = pop.offsetHeight; pop.style.top = (below + h < window.innerHeight - 70 ? below : Math.max(8, r.top - h - 8)) + 'px';
  };
  document.addEventListener('click', (e) => { if (!(e.target.closest && e.target.closest('.qm,#qmpop'))) closePop(); });
  window.addEventListener('scroll', closePop, { passive: true });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePop(); });
  A.help = (text) => `<button type="button" class="qm" data-act="qm" aria-label="자세한 설명 보기" data-t="${String(text).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')}">?</button>`;
})(typeof globalThis !== 'undefined' ? globalThis : this);
