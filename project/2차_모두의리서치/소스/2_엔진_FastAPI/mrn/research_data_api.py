"""v0.39.2 연구용 데이터 API — server.create_app 에서 register(app, store) 한 줄로 붙인다(기존 API는 그대로)."""
from fastapi import Request


def register(app, store):
    from . import research_data as RD

    @app.get('/api/research/flags')
    def research_flags():
        return RD.flags()

    @app.get('/api/market/indices')   # v0.39.8 첫 화면 「오늘의 시장」 카드 (추가만)
    def market_indices(days: int = 16):
        from .market_today import indices
        return indices(days)

    @app.get('/api/broker/scorecard')   # v0.39.21 보고서 평가 화면 「증권사 전망 채점」 (추가만, 연구용)
    def broker_scorecard(metric: str = 'operatingProfit', period: str = ''):
        from .broker_score import build, METRICS
        if metric not in METRICS:
            metric = 'operatingProfit'
        return build(store, metric=metric, period=period)

    @app.get('/api/quote/{ticker}')
    def research_quote(ticker: str):
        return RD.quote(ticker, store=store)

    @app.get('/api/consensus/{ticker}')
    def research_consensus(ticker: str, request: Request, cutoff: str = ''):
        from .broker import broker_dir, load_manifest, report_ticker
        reps, cands = store.broker_reports()
        man = load_manifest(broker_dir())
        files = {r['file'] for r in reps if (r.get('ticker') or report_ticker(man.get(r['file']))) == ticker}
        fs = [{'broker': c['broker'], 'report_date': c['report_date'], 'metric': c['metric'], 'fiscal_year': c['fiscal_year'], 'value': c['effective_value_mn'], 'id': c.get('id')}
              for c in cands if c['file'] in files and c['state'] == 'approved']
        # v0.40 「튀는 값」 원문 정보: 보고서 제목(보고서 표) + 숫자가 나온 쪽·인용(후보 표). 의견·목표주가는 보내지 않음(판단 없음 원칙). 원문 PDF는 내보내지 않음
        rep = {r['file']: r for r in reps if r['file'] in files}
        meta = {c.get('id'): {'file': c['file'], 'page': c.get('page'), 'quote': c.get('quote'), 'title': rep.get(c['file'], {}).get('title')}
                for c in cands if c['file'] in files and c['state'] == 'approved'}
        # v0.43: 승인된 연간 순이익 전망(새 표)도 함께 — 매출·영업이익 표가 없는 금융·지주 보고서도 집계에 들어옴
        for v in (store.v2_forecasts(ticker) if hasattr(store, 'v2_forecasts') else []):
            if v.get('kind') == 'annual' and v.get('metric') == 'netIncome' and v.get('file') in files:
                fs.append({'broker': v['broker'], 'report_date': v['report_date'], 'metric': 'netIncome', 'fiscal_year': int(v['fiscal_year']), 'value': v['value_mn'], 'id': v['id']})
                meta[v['id']] = {'file': v['file'], 'page': v.get('page'), 'quote': v.get('quote'), 'title': rep.get(v['file'], {}).get('title')}
        return RD.consensus(ticker, fs, until=(cutoff or None), meta=meta)
