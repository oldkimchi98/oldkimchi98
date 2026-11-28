"""v0.42 「모두의보고서」 레벨 1 기업분석 보고서 조립기 (견본, PM 2026-11-19).

종목코드 하나 → 질문 카드 9개를 차례로 실행(엔진 API) → 답을 모아 HTML 보고서 파일 1개.
원칙(결정 문서 「자동보고서생성기_출력층」): 엔진은 고치지 않는다 · 숫자는 엔진 답 그대로 · AI 모델 호출 0 ·
사고팔기 판단 없음 · 확인된 것 / 가정 / 확인 못 한 것을 섞지 않는다 · 줄마다 어느 카드에서 왔는지 표시.

사용:  python scripts/company_report.py 028260 [더 많은 종목코드...] [--out 폴더] [--engine http://127.0.0.1:4395] [--cutoff YYYY-MM-DD]
       python scripts/company_report.py --render reports/028260_answers.json   (엔진 없이 다시 그리기)
표준 라이브러리만 사용."""
import argparse
import html
import json
import os
import re
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

VERSION = 'report-v0.43'
KST = timezone(timedelta(hours=9))
CARDS = ['earnings', 'events', 'price', 'holders', 'forecasts', 'edi', 'macro', 'relations', 'nowcast']
CARD_NAME = {'earnings': '실적', 'events': '최근 공시', 'price': '주가·매매', 'holders': '대주주', 'forecasts': '증권사 전망',
             'edi': '주가 선반영 햇수', 'macro': '환율·금리', 'relations': '함께 움직인 것', 'nowcast': '이번 분기 가늠'}
NOTABLE = ('유상증자', '무상증자', '감자', '소각', '자기주식', '합병', '분할', '인수', '양수', '양도', '최대주주', '전환사채', '신주인수권', '공개매수')
BANNED = ('추천', '매수', '매도', '목표주가', '수익 보장')   # 보고서 본문 자체 검사 (「이 보고서가 아닌 것」 칸은 제외)


# ---------------------------------------------------------------- 1. 모으기 (엔진 API)
class Engine:
    def __init__(self, base, owner='reportbot'):
        self.base = base.rstrip('/')
        self.h = {'Content-Type': 'application/json', 'Cookie': f'mrn_owner={owner}; mrn_csrf=rb', 'X-CSRF-Token': 'rb'}

    def call(self, path, body=None):
        r = urllib.request.Request(self.base + path, data=None if body is None else json.dumps(body).encode(), headers=self.h,
                                   method='GET' if body is None else 'POST')
        with urllib.request.urlopen(r, timeout=180) as f:
            return json.loads(f.read())


def collect(eng, ticker, cutoff='', log=print):
    out = {'ticker': ticker, 'cutoff': cutoff, 'made_at': datetime.now(KST).isoformat(timespec='seconds'),
           'answers': {}, 'errors': {}, 'run_ids': {}}
    try:
        out['engine'] = eng.call('/api/health')
    except Exception as e:
        raise SystemExit(f'엔진에 연결하지 못했어요: {e}')
    for i, c in enumerate(CARDS, 1):
        t0 = time.time()
        try:
            rid = None
            for _ in range(90):   # 엔진은 한 번에 하나 — 바쁘면 기다렸다 다시
                try:
                    rid = eng.call('/api/easy/run', {'card': c, 'company': ticker, 'cutoff': cutoff})['id']
                    break
                except urllib.error.HTTPError as e:
                    if e.code != 409:
                        raise
                    time.sleep(2)
            if not rid:
                raise RuntimeError('엔진이 계속 바빠요')
            while True:
                st = eng.call(f'/api/runs/{rid}')['status']
                if st not in ('queued', 'running', 'pending'):
                    break
                time.sleep(1)
            out['answers'][c] = eng.call(f'/api/easy/answer/{rid}')
            out['run_ids'][c] = rid
            log(f'  [{i}/{len(CARDS)}] {CARD_NAME[c]} · {st} · {time.time() - t0:.1f}초')
        except Exception as e:
            out['errors'][c] = str(e)[:300]
            log(f'  [{i}/{len(CARDS)}] {CARD_NAME[c]} · 실패 {e}')
    for k, p in (('consensus', f'/api/consensus/{ticker}'), ('universe', '/api/universe')):
        try:
            out[k] = eng.call(p)
        except Exception as e:
            out['errors'][k] = str(e)[:300]
    u = out.pop('universe', None) or {}
    out['company'] = next((c for c in u.get('companies', []) if c.get('ticker') == ticker), {'ticker': ticker})
    return out


# ---------------------------------------------------------------- 2. 쟁점 고르기 (규칙 — 좋다·나쁘다가 아니라 「먼저 확인할 곳」)
def _num(s):
    m = re.search(r'-?\d+(?:\.\d+)?', str(s).replace(',', ''))
    return float(m.group()) if m else None


def _jo(mn):
    v = float(mn) / 1e6
    return f'{v:.1f}조' if abs(v) >= 1 else f'{float(mn) / 1e2:,.0f}억'


def _edi_now(A):
    e = (A.get('edi') or {}).get('edi') or {}
    S = e.get('series') or []
    if not S:
        return None
    L = S[-1]
    ks = [m['key'] for m in e.get('methods', []) if m['key'] != 'book' and L.get('V_' + m['key'])]
    if not ks and L.get('V_book'):
        ks = ['book']   # ROE가 장기성장률에 가까워 RIM 가치를 못 구할 때 — 장부가(순자산) 기준만
    if not ks or not L.get('P'):
        return None
    return L, ks


def issues(d):
    A, cand = d['answers'], []
    en = _edi_now(A)
    if en:
        L, ks = en
        E = [L['EDI_' + k] for k in ks]
        pc = sorted(round(L['P'] / L['V_' + k] * 100) for k in ks)
        big = max(abs(x) for x in E)
        if big >= 3:
            side = '실적이 주가보다' if max(E) < 0 else ('주가가 실적보다' if min(E) > 0 else '가정에 따라 방향이 갈리며')
            yrs = sorted(abs(x) for x in E)
            pct = f'{pc[0]}%' if pc[0] == pc[-1] else f'{pc[0]}~{pc[-1]}%'
            yy = f'{yrs[0]:.1f}년' if yrs[0] == yrs[-1] else f'{yrs[0]:.1f}~{yrs[-1]:.1f}년'
            now = next((it['text'] for it in A['edi'].get('items', []) if it['label'] == '지금 진행 중인 구간'), '')
            body = f"주가({L['P']:,.0f}원)가 실적이 받치는 가치(V)의 {pct} 수준이고, {side} 약 {yy} 앞서 있어요."
            if now:
                body += f" {now.split('. ')[0].rstrip('.')}."
            cand.append((min(100, big * 10), '주가와 실적 사이 격차', body, 'edi'))
    c = d.get('consensus') or {}
    yr = int(str(d.get('made_at', '0'))[:4] or 0)
    best = None
    for b in c.get('broker', []):
        if b.get('n', 0) < 3 or int(b['fiscal_year']) < yr or not float(b['median_mn']):
            continue
        spread = (float(b['max_mn']) - float(b['min_mn'])) / abs(float(b['median_mn']))
        outs = [p for p in b.get('points', []) if p.get('outlier')]
        sc = spread * 100 + (40 if outs else 0)
        if not best or sc > best[0]:
            best = (sc, b, outs, spread)
    if best and (best[2] or best[3] >= 0.15):
        sc, b, outs, spread = best
        body = (f"{b['fiscal_year']}년 {b['metric_label']} 전망이 증권사 {b['n']}곳 사이에서 {_jo(b['min_mn'])}~{_jo(b['max_mn'])}로 "
                f"갈려요(중앙값 {_jo(b['median_mn'])}, {b['date']} 기준).")
        for p in outs[:2]:
            body += f" {p['broker']} {_jo(p['value_mn'])}는 {p.get('outlier_label', '튀는 값')}"
            body += (f"(보고서 「{p['title']}」 {p.get('page') or ''}쪽)." if p.get('title') else '.')
        cand.append((min(95, 40 + sc), '증권사 전망이 갈리는 지점', body, 'forecasts'))
    roe = next((it for it in (A.get('edi') or {}).get('items', []) if it['label'] == '지금 주가가 요구하는 ROE'), None)
    if roe:
        nums = [float(x) for x in re.findall(r'(-?\d+(?:\.\d+)?)%', roe['text'])]
        if len(nums) >= 2 and nums[0] - nums[1] >= 3:
            cand.append((55 + min(30, (nums[0] - nums[1]) * 3), '지금 주가가 전제하는 수익성과 실제의 차이', roe['text'], 'edi'))
    ev = next((it for it in (A.get('events') or {}).get('key', []) if it['label'].startswith('최근 30일 주요 공시')), None)
    if ev and not ev['text'].startswith('0건'):
        hit = [w for w in NOTABLE if w in ev['text']]
        txt = ev['text'] if len(ev['text']) <= 280 else ev['text'][:280].rsplit(' / ', 1)[0] + ' / …'
        cand.append((70 if hit else 25, '최근 30일 공시' + (f" — {', '.join(hit[:3])} 포함" if hit else ''), txt, 'events'))
    P = (A.get('price') or {}).get('items', [])
    vol = next((it for it in P if it['label'].startswith('20일 실현 변동성')), None)
    rets = {it['label']: it['text'] for it in P if it['label'] in ('1개월 수익률', '6개월 수익률')}
    r6, r1, v = _num((rets.get('6개월 수익률') or '').split('대비')[-1]), _num((rets.get('1개월 수익률') or '').split('대비')[-1]), _num(vol['text']) if vol else None
    if (v or 0) >= 40 or abs(r6 or 0) >= 30:
        bits = [f'6개월 {r6:+.1f}%' for _ in [0] if r6 is not None] + [f'1개월 {r1:+.1f}%' for _ in [0] if r1 is not None]
        body = '최근 주가 변화 ' + ' · '.join(bits) + (f', 20일 실현 변동성(연율) {vol["text"]}' if vol else '') + '.'
        cand.append((max(v or 0, abs(r6 or 0)), '최근 주가 변화가 큼', body, 'price'))
    fx = next((it for it in (A.get('macro') or {}).get('items', []) if it['label'].startswith('환율 10% 변동 시 손익 ÷ 영업이익')), None)
    if fx and abs(_num(fx['text']) or 0) >= 15:
        cand.append((30 + min(40, abs(_num(fx['text'])) / 2), '환율에 따라 이익이 크게 움직이는 구조',
                     f"회사가 공시한 민감도로 계산하면 환율 10% 변동 시 손익이 영업이익의 {fx['text']}예요.", 'macro'))
    for k in ('holders', 'earnings', 'macro'):
        a = A.get(k)
        if a and a.get('key'):
            it = a['key'][0]
            cand.append((15, f"{CARD_NAME[k]} — {it['label']}", it['text'], k))
    cand.sort(key=lambda x: -x[0])
    return cand[:3]


# ---------------------------------------------------------------- 3. 그리기
OURS = ('증권사 보고서', '승인된 전망', '증권사 전망', '입력이 없어', '미실시', '포털 자료가', '받지 않아')
THEIRS = ('계정이 없음', '공시해', '합계가', '대조할 수 있는 분기', '읽지 못', '대조할 공시', '기간 안에 없음', '모자람', '자료(분기 매출', '공시 범위 밖')


def limits(unknown, held):
    """④칸: 같은 내용이 여러 카드에 반복되므로 글자 기준으로 한 번만 세고, 세 갈래로 나눈다(앱의 오류 목록이 아님)."""
    seen, g = set(), {'theirs': [], 'ours': [], 'cond': []}
    for c, x in unknown + held:
        t = re.sub(r'\s+', ' ', str(x.get('text') or '')).strip()
        k = re.sub(r'[^가-힣]', '', t)[:40]   # 숫자(연도 등)만 다른 같은 문장은 한 번만
        if not t or k in seen:
            continue
        seen.add(k)
        kind = 'ours' if any(w in t for w in OURS) else ('theirs' if any(w in t for w in THEIRS) else 'cond')
        g[kind].append((c, x.get('node_name') or '', t))
    bro = [x for x in g['ours'] if any(w in x[2] for w in ('증권사', '승인된 전망', 't13'))]   # 증권사 전망 없음이 여러 단계에 퍼진 것은 한 줄로
    if len(bro) > 1:
        cards = sorted({CARD_NAME.get(c, c) for c, _, _ in bro})
        g['ours'] = [x for x in g['ours'] if x not in bro] + [(bro[0][0], bro[0][1], f"{bro[0][2]} (같은 이유로 {' · '.join(cards)} 카드의 {len(bro)}개 단계가 비어 있어요)")]
    return g


def esc(s):
    return html.escape(str(s if s is not None else ''))


def src_of(it, card):
    s = it.get('source') or {}
    if s.get('url'):
        return f'<a href="{esc(s["url"])}">{esc(s.get("title") or "원문")}</a>'
    return esc(s.get('title') or it.get('node_name') or CARD_NAME.get(card, ''))


def lines(rows):
    return ''.join(f'<li><b>{esc(it["label"])}</b> — {esc(it["text"])} <span class="src">[{CARD_NAME[c]} · {src_of(it, c)}]</span></li>' for c, it in rows)


def glance(d):
    A, cells = d['answers'], []
    en = _edi_now(A)
    if en:
        L, ks = en
        V = sorted(L['V_' + k] for k in ks)
        E = sorted(L['EDI_' + k] for k in ks)
        bk = ks == ['book']
        cells.append(('주가 ÷ 순자산(장부가)' if bk else '주가 ÷ 실적이 받치는 가치', f"{round(L['P'] / V[-1] * 100)}~{round(L['P'] / V[0] * 100)}%" if len(V) > 1 else f"{round(L['P'] / V[0] * 100)}%",
                      f"주가 {L['P']:,.0f}원 · " + (f"V {V[0]:,.0f}~{V[-1]:,.0f}원" if len(V) > 1 else f"{'순자산' if bk else 'V'} {V[0]:,.0f}원")))
        cells.append(('주가 선반영 햇수(EDI)', f'{E[0]:+.1f} ~ {E[-1]:+.1f}년' if len(E) > 1 else f'{E[0]:+.1f}년',
                      '장부가 기준 — ROE가 낮아 실적 기준 가치는 계산 안 됨' if bk else '음수 = 실적이 주가보다 앞섬'))
    nm = (d.get('company') or {}).get('name') or ''
    for it in (A.get('earnings') or {}).get('key', [])[:2]:
        cells.append((it['label'].replace(nm, '').strip(), it['text'].split('(')[0].strip(), '사업보고서'))
    nxt = int(str(d.get('made_at', '0'))[:4] or 0) + 1
    BR = (d.get('consensus') or {}).get('broker', [])
    pick = next((b for m in ('operatingProfit', 'netIncome') for b in BR if b['metric'] == m and int(b['fiscal_year']) == nxt), None)
    if pick:   # 영업이익 전망이 없으면(금융·지주 등) 순이익 전망
        cells.append((f"{pick['fiscal_year']}년 {pick.get('metric_label') or pick['metric']} 증권사 전망", f"중앙 {_jo(pick['median_mn'])}",
                      f"{pick['n']}곳 · {_jo(pick['min_mn'])}~{_jo(pick['max_mn'])}"))
    if not any(b['metric'] in ('operatingProfit', 'netIncome') for b in BR):
        fu = ' '.join(str(u.get('text')) for u in (A.get('forecasts') or {}).get('unknown') or [])
        if '보고서가 아직 없습니다' in fu:
            cells.append(('증권사 영업이익 전망', '보고서 없음', '이 앱에 모은 이 회사 증권사 보고서 0건'))
        else:   # 보고서는 있으나 표에서 영업이익 숫자를 아직 뽑지 못함(예: 보험사는 순이익 중심 표)
            cells.append(('증권사 영업이익 전망', '아직 못 읽음', '보고서는 있으나 영업이익 표를 아직 뽑지 못했어요'))
    if not cells:
        return '<p class="muted">요약할 숫자가 없어요(카드 실행 결과를 ②~④칸에서 확인하세요).</p>'
    return '<div class="grid">' + ''.join(f'<div class="g"><span>{esc(a)}</span><b>{esc(b)}</b><small>{esc(c)}</small></div>' for a, b, c in cells[:6]) + '</div>'


def table(t, cap=12):
    def cell(v):
        if isinstance(v, dict):
            return f'<a href="{esc(v.get("url"))}">{esc(v.get("text") or "원문")}</a>' if v.get('url') else esc(v.get('text'))
        return esc(v)
    rows = t.get('rows') or []
    more = f'<p class="muted">… 외 {len(rows) - cap}줄 (앱 답 화면에서 전체)</p>' if len(rows) > cap else ''
    head = ''.join(f'<th>{esc(c)}</th>' for c in t.get('cols', []))
    body = ''.join('<tr>' + ''.join(f'<td>{cell(v)}</td>' for v in r) + '</tr>' for r in rows[:cap])
    return f'<h4>{esc(t.get("title"))}</h4><table><thead><tr>{head}</tr></thead><tbody>{body}</tbody></table>{more}'


CSS = """
@page { size: A4; margin: 15mm 13mm; }
body { font-family: 'Pretendard', 'Noto Sans KR', 'Malgun Gothic', sans-serif; color: #1d1d22; font-size: 13.5px; line-height: 1.65; max-width: 900px; margin: 24px auto; padding: 0 18px; }
h1 { font-size: 26px; margin: 4px 0 8px; } h2 { font-size: 18px; margin: 26px 0 10px; padding-bottom: 6px; border-bottom: 2px solid #A6345F; }
h3 { font-size: 15px; margin: 16px 0 6px; } h4 { font-size: 13.5px; margin: 14px 0 6px; color: #444; }
.muted, .src { color: #777; font-size: 12px; font-weight: 400; } a { color: #A6345F; text-decoration: none; }
.head { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px 16px; font-size: 12px; color: #555; background: #F6F4F8; border-radius: 10px; padding: 10px 14px; }
.head b { color: #1d1d22; font-weight: 600; }
.bound { display: flex; gap: 8px; flex-wrap: wrap; margin: 10px 0; } .bound span { font-size: 12px; border: 1px solid #E3C3D2; color: #A6345F; border-radius: 999px; padding: 1px 10px; }
.issues { display: flex; flex-direction: column; gap: 10px; }
.issue { border: 1px solid #EAD3DE; border-left: 5px solid #A6345F; padding: 10px 14px; background: #FFFBFD; }
.issue b { font-size: 15px; } .issue p { margin: 4px 0 0; }
.grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.g { background: #F6F4F8; border-radius: 10px; padding: 10px 12px; display: flex; flex-direction: column; }
.g span { font-size: 12px; color: #666; } .g b { font-size: 19px; } .g small { font-size: 11.5px; color: #777; }
ul { padding-left: 18px; margin: 6px 0; } li { margin: 3px 0; }
table { width: 100%; border-collapse: collapse; font-size: 12px; margin: 6px 0; } th, td { border-bottom: 1px solid #eee; padding: 4px 6px; text-align: left; vertical-align: top; } th { background: #F6F4F8; }
.page { page-break-after: always; } .note { background: #F3F7F5; border-radius: 10px; padding: 10px 14px; font-size: 12.5px; }
code { font-size: 11.5px; background: #eee; padding: 0 4px; border-radius: 4px; }
@media print { body { margin: 0; max-width: none; } }
"""


def render(d):
    A, co = d['answers'], d.get('company') or {}
    name = co.get('name') or next((a.get('name') for a in A.values() if a.get('name')), d['ticker'])

    def by(tier):
        return [(c, it) for c in CARDS if c in A for it in A[c].get('items', []) if it.get('tier') == tier]
    facts, calcs, ests = by('fact'), by('calc'), by('estimate')
    calcs_top = [x for c in CARDS for x in [(cc, it) for cc, it in calcs if cc == c][:4]][:24]
    calls = sum((a.get('process') or {}).get('model_calls') or 0 for a in A.values())
    cut = next((a.get('cutoff') for a in A.values() if a.get('cutoff')), '')
    price = next((it['text'] for it in (A.get('price') or {}).get('key', []) if it['label'] == '기준 종가'), '')
    top_holder = next((it['text'] for it in (A.get('holders') or {}).get('key', []) if it['label'].startswith('최대주주')), '')
    unknown = [(c, u) for c in CARDS if c in A for u in (A[c].get('unknown') or [])]
    held = [(c, h) for c in CARDS if c in A for h in (A[c].get('held') or [])]
    groups = limits(unknown, held)
    notthis = []
    for a in A.values():
        for n in [a.get('not_this')] + (a.get('limits') or []):
            if n and n not in notthis:
                notthis.append(n)
    iss = issues(d)
    ev, fc = A.get('events') or {}, A.get('forecasts') or {}
    score = next((t for t in fc.get('tables', []) if '성적표' in t.get('title', '')), None)
    errs = d.get('errors') or {}
    issue_html = ''.join(f'<div class="issue"><b>{i}. {esc(t)}</b><p>{esc(b)} <span class="src">[{esc(CARD_NAME.get(c, "여러 카드"))}]</span></p></div>'
                         for i, (_, t, b, c) in enumerate(iss, 1))
    G_LABEL = {'theirs': ('회사 공시에 없거나 형식이 달라 비워 둔 것', '지어내지 않고 빈칸으로 둬요'),
               'ours': ('이 앱에 아직 연결하지 않은 자료', '자료를 더 연결하면 채워져요'),
               'cond': ('계산할 때 둔 조건', '숫자를 인용할 때 함께 적어 주세요')}
    unk_html = ''.join(f'<h4>{G_LABEL[k][0]} {len(v)}건 <span class="muted">· {G_LABEL[k][1]}</span></h4><ul>'
                       + ''.join(f'<li><b>{esc(n)}</b> — {esc(t)} <span class="src">[{CARD_NAME.get(c, c)}]</span></li>' for c, n, t in v) + '</ul>'
                       for k, v in groups.items() if v)
    unk_html += ''.join(f'<h4>실행 못 한 카드</h4><ul><li><b>{esc(CARD_NAME.get(k, k))}</b> — {esc(v)}</li></ul>' for k, v in errs.items())
    n4 = sum(len(v) for v in groups.values())
    score_line = (f'증권사 분기 전망 성적표 {len(score["rows"])}줄 — 증권사별 마지막 전망과 실제 실적의 차이 기록(아래 앞 8줄). 앱 자체 성적표는 T2에 붙일 예정이에요.'
                  if score else '이 회사는 아직 성적표에 쓸 증권사 분기 전망이 없어요. 앱 자체 성적표는 T2에 붙일 예정이에요.')
    runs = ' · '.join(f'{CARD_NAME[c]} <code>{esc(r[:8])}</code>' for c, r in (d.get('run_ids') or {}).items())
    used = ''.join(f'<li><b>{CARD_NAME[c]}</b> — ' + ' / '.join(esc(s.get('what')) for s in (A[c].get('sources') or [])[:6]) + '</li>'
                   for c in CARDS if c in A and A[c].get('sources'))
    out = f"""<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>{esc(name)} 기업분석 보고서 · 모두의보고서</title><style>{CSS}</style></head><body>
<div class="page">
<p class="muted">모두의보고서 · 레벨 1 기업분석 보고서 (견본) · 다시 계산되는 보고서</p>
<h1>{esc(name)} <span class="muted" style="font-size:16px">{esc(d['ticker'])}</span></h1>
<div class="head">
 <div>작성 시각 <b>{esc(d['made_at'][:16].replace('T', ' '))}</b></div><div>기준 날짜 <b>{esc(str(cut)[:16].replace('T', ' '))}</b></div><div>엔진 판 <b>{esc((d.get('engine') or {}).get('version', '?'))} · {VERSION}</b></div>
 <div>작성 주체 <b>앱 (규칙·계산)</b></div><div>AI 모델 호출 <b>{calls}회</b></div><div>공표 범위 <b>D1 팀 내부</b></div>
 <div>작성자의 대상 종목 보유 <b>기재 안 함</b></div><div>이해관계 공개 <b>없음</b></div><div>질문 카드 <b>{len(A)}/{len(CARDS)}개 실행</b></div>
</div>
<div class="bound"><span>확인된 것 · 가정 · 확인 못 한 것을 나눠 적음</span><span>사고팔라는 판단 아님</span><span>숫자는 모두 엔진 계산 그대로</span></div>

<h2>① 회사 한 줄</h2>
<p><b>{esc(name)}</b> · {esc(co.get('sector_desc') or co.get('krx_sector') or '업종 정보 없음')}{(' · ' + esc(price)) if price else ''}{(' · 최대주주 ' + esc(top_holder)) if top_holder else ''}</p>

<h2>지금 확인해야 할 쟁점 {len(iss)}가지</h2>
<p class="muted">규칙으로 고른 순서예요(주가·실적 격차, 주가가 전제하는 수익성, 증권사 전망 갈림, 주요 공시, 최근 주가 변화, 환율 민감도의 크기). 좋다·나쁘다가 아니라 「먼저 확인할 곳」이에요.</p>
<div class="issues">{issue_html}</div>

<h2>한눈에 보기</h2>
{glance(d)}
<p class="muted">주가 ÷ 실적이 받치는 가치(V)와 햇수(EDI)는 자기자본비용·성장률 가정 아래의 계산값이에요. 증권사 전망 집계는 승인된 보고서를 모은 것이며 공식 컨센서스가 아니에요.</p>
</div>

<h2>② 확인된 것 <span class="muted">· 공시·통계 원문에서 확인 {len(facts)}건</span></h2>
<ul>{lines(facts)}</ul>
<h3>확인된 자료로 계산한 값 <span class="muted">· 카드마다 앞 4건, {len(calcs_top)}건 / 전체 {len(calcs)}건</span></h3>
<ul>{lines(calcs_top)}</ul>

<h2>③ 가정 <span class="muted">· 누가 둔 가정인지 함께 {len(ests)}건</span></h2>
<ul>{''.join(f'<li><b>{esc(it["label"])}</b> — {esc(it["text"])} <span class="src">[{CARD_NAME[c]} · {esc(it.get("kind_label") or "가정")}]</span></li>' for c, it in ests)}</ul>

<h2>④ 확인 못 한 것과 계산 조건 <span class="muted">· 겹치는 것을 빼면 {n4}건</span></h2>
<p class="muted">빈칸을 추측으로 채우지 않는 것이 이 보고서의 원칙이에요. 아래는 오류 목록이 아니라, 무엇을 비워 뒀고 어떤 조건으로 계산했는지 밝혀 둔 것이에요.</p>
{unk_html}

<h2>⑤ 최근 공시와 그 계산</h2>
<ul>{lines([('events', it) for it in ev.get('key', [])])}</ul>
{''.join(table(t, 10) for t in ev.get('tables', [])[:1])}

<h2>⑥ 측정기 성적표 한 줄</h2>
<p>{score_line}</p>
{table(score, 8) if score else ''}

<h2>이 보고서가 아닌 것</h2>
<ul>{''.join(f'<li>{esc(n)}</li>' for n in notthis)}</ul>

<h2>부록 · 근거와 다시 계산</h2>
<div class="note">줄마다 [카드 · 출처]를 붙였어요. 같은 질문 카드를 앱에서 같은 기준 날짜로 다시 실행하면 같은 값이 나와요(AI 모델 호출 {calls}회 — 규칙과 계산만 사용).<br>실행 번호: {runs}</div>
<h4>쓴 자료 (카드별)</h4>
<ul>{used}</ul>
<p class="muted">모두의보고서 {VERSION} · 엔진 답을 그대로 묶은 견본입니다. 팀 밖으로 내보내기 전 법률 검토(유사투자자문 경계)가 필요합니다.</p>
</body></html>"""
    body_text = re.sub(r'<[^>]+>', ' ', out.split('<h2>이 보고서가 아닌 것</h2>')[0].split('</style>')[1])
    body_text = re.sub(r'순매수|순매도|매수세|매도세|주식 매수|주식 매도', '', body_text)   # 매매 동향·공시 원문 용어는 판단 표현이 아님
    body_text = re.sub(r'[^.。]*(아닙니다|아니에요|아님)[^.。]*', '', body_text)   # 「~이 아닙니다」 같은 고지 문장은 검사에서 제외
    rep = {'facts': len(facts), 'calcs': len(calcs), 'estimates': len(ests), 'unknown': len(unknown), 'held': len(held), 'limits': {k: len(v) for k, v in groups.items()},
           'errors': list(errs), 'issues': [t for _, t, _, _ in iss], 'banned_words': [w for w in BANNED if w in body_text], 'model_calls': calls}
    return out, rep


def main():
    ap = argparse.ArgumentParser(description='모두의보고서 — 종목코드 → 기업분석 보고서 HTML')
    ap.add_argument('tickers', nargs='*')
    ap.add_argument('--out', default='reports')
    ap.add_argument('--engine', default=os.environ.get('MRN_ENGINE_URL', 'http://127.0.0.1:4395'))
    ap.add_argument('--cutoff', default='')
    ap.add_argument('--render', help='저장한 답 JSON으로 다시 그리기')
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    datas = []
    if a.render:
        datas.append(json.load(open(a.render, encoding='utf-8')))
    else:
        eng = Engine(a.engine)
        for t in a.tickers:
            print(f'{t} 보고서 만드는 중…')
            d = collect(eng, t, a.cutoff)
            json.dump(d, open(os.path.join(a.out, f'{t}_answers.json'), 'w', encoding='utf-8'), ensure_ascii=False)
            datas.append(d)
    for d in datas:
        h, rep = render(d)
        name = (d.get('company') or {}).get('name') or d['ticker']
        p = os.path.join(a.out, f'{d["ticker"]}_{name}_기업분석보고서_{d["made_at"][:10]}.html')
        with open(p, 'w', encoding='utf-8') as f:
            f.write(h)
        print(f'완성: {p}\n  {json.dumps(rep, ensure_ascii=False)}')


if __name__ == '__main__':
    main()
