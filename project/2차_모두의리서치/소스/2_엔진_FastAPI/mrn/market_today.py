"""v0.39.8 첫 화면 「오늘의 시장」 카드용 지수 묶음 (PM 결정 2026-11-16).

GET /api/market/indices?days=16 → 코스피·코스닥 최근 N거래일 종가.
- 엔진 사본(market_index_daily)을 그대로 읽는다. 새로 계산하거나 KIS·야후를 직접 부르지 않는다.
- 장 마감(15:30) 전이면 전날까지(last_usable_date 규칙 그대로).
- 날마다 어디서 온 값인지(source: kis·yfinance) 함께 돌려준다. 방향·매매 표현 없음.
"""
from datetime import datetime

from . import market as M

INDICES = (('^KS11', '코스피', '유가증권시장 전체 흐름을 한 숫자로 봅니다.'),
           ('^KQ11', '코스닥', '기술·성장 기업이 많은 코스닥 시장의 흐름입니다.'))
ORIGIN = {'kis': '한국투자증권', 'yfinance': '야후 파이낸스(비공식)'}
NOTE = '엔진 사본의 지수 종가예요. 연구용(재배포 계약 전)이며 투자 권유가 아니에요.'


def indices(days=16, snapshot='', now=None):
    days = max(2, min(int(days or 16), 260))
    cutoff = (now or datetime.now(M.KST)).isoformat(timespec='seconds')
    root = M.resolve(snapshot)
    man = M.load_manifest(root)
    rows, meta = M.read_table(root, man, 'market_index_daily')
    last = M.last_usable_date(cutoff)
    out = []
    for sym, name, note in INDICES:
        mine = sorted((r for r in rows if r.get('symbol') == sym and str(r.get('trade_date', ''))[:10] <= last),
                      key=lambda r: str(r['trade_date'])[:10])[-days:]
        if len(mine) < 2:
            continue
        closes = [round(float(r['close']), 2) for r in mine]
        prev, cur = closes[-2], closes[-1]
        out.append({'symbol': sym, 'name': name, 'note': note,
                    'dates': [str(r['trade_date'])[:10] for r in mine], 'closes': closes,
                    'sources': [r.get('source') or '' for r in mine],
                    'last': cur, 'change_pct': round((cur - prev) / prev * 100, 2) if prev else None})
    used = sorted({s for i in out for s in i['sources'] if s})
    return {'cutoff': cutoff, 'last_usable_date': last, 'indices': out,
            'origin': ' · '.join(ORIGIN.get(s, s) for s in used), 'note': NOTE,
            'source': M._src(root, man, meta, 'core.market_index_daily', '지수 일별 종가(엔진 사본)')}
