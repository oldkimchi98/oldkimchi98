"""v0.39.21 증권사 전망 채점 (연구용, 외부 공유 0건) — 보고서 평가 화면용.

채점 대상: broker_forecasts_v2 의 승인된 「분기」 전망(broker_quarter apply 로 저장된 것).
실제값: Neon 사본의 DART 정기보고서(분기 단독값, 연결 우선) — broker_quarter.dart_actuals 그대로.
기준일: 그 분기 실적이 처음 알려진 날(잠정실적 공시 · 정기보고서 접수 중 이른 날). 그날 이후 보고서는 전망으로 치지 않음.

① 종목별: 회사·분기마다 증권사별 마지막 전망의 |오차| 중앙값, 의견 분산, 중앙값 서프라이즈, 증권사 수(3곳 미만 = 표본 부족).
② 증권사별: 같은 회사·같은 분기 동료와 비교한 상대 오차(= 내 |오차| − 그 묶음 |오차| 중앙값, 음수 = 동료보다 정확).
   단순 |오차| 중앙값, 치우침(부호 있는 오차 중앙값, + 낙관 / − 보수), 채점 건수. 상대 오차 10건 미만은 순위 제외.
방향 판단·매매 표현 없음. 증권사 단위만(애널리스트 이름 없음).
"""
from collections import Counter, defaultdict
from statistics import median

TARGET_PERIODS = ['2025Q3', '2025Q4', '2026Q1', '2026Q2', '2026Q3']   # 1년치 수집(증권사전망_1년치준비.bat)의 채점 목표
METRICS = {'operatingProfit': '영업이익', 'revenue': '매출액'}
MIN_BROKERS = 3        # 종목별: 증권사 3곳 미만이면 표본 부족
MIN_RANKED = 10        # 증권사별: 상대 오차 10건 미만이면 순위 제외
MIN_PERIODS_WORD = 4   # 「정확한 증권사」라는 말은 채점 분기 4개 이상부터

_CACHE = {}


def _r1(x):
    return None if x is None else round(float(x), 1)


def _pq(y, q):
    return f'{int(y)}Q{int(q)}'


def aggregate(rows, metric='operatingProfit', period=''):
    """rows: broker_quarter.scorecard() 결과. 순수 계산(시험 대상)."""
    rs = [r for r in rows if r['metric'] == metric and (not period or r['period'] == period)]
    scored = [dict(r, err=float(r['error_pct'])) for r in rs if r['status'] == 'scored']
    groups = defaultdict(list)
    for r in scored:
        groups[(r['ticker'], r['period'])].append(r)
    # ① 종목별 — 회사·분기 묶음
    cells = []
    for (t, p), g in groups.items():
        fc = [float(x['forecast_mn']) for x in g]
        act = float(g[0]['actual_mn'])
        med_f = median(fc)
        cells.append({'ticker': t, 'period': p, 'brokers': len(g), 'abs_err_median': _r1(median(abs(x['err']) for x in g)),
                      'dispersion_pct': _r1((max(fc) - min(fc)) / abs(med_f) * 100) if med_f else None,
                      'surprise_pct': _r1((med_f - act) / abs(act) * 100) if act else None,
                      'thin': len(g) < MIN_BROKERS})
    by_t = defaultdict(list)
    for c in cells:
        by_t[c['ticker']].append(c)
    companies = []
    for t, cs in by_t.items():
        ok = [c for c in cs if not c['thin']]
        use = ok or cs
        companies.append({'ticker': t, 'periods': sorted(c['period'] for c in use), 'periods_n': len(use),
                          'brokers_median': median(c['brokers'] for c in use),
                          'abs_err_median': _r1(median(c['abs_err_median'] for c in use)),
                          'dispersion_pct': _r1(median(c['dispersion_pct'] for c in use if c['dispersion_pct'] is not None)) if any(c['dispersion_pct'] is not None for c in use) else None,
                          'surprise_abs_median': _r1(median(abs(c['surprise_pct']) for c in use if c['surprise_pct'] is not None)) if any(c['surprise_pct'] is not None for c in use) else None,
                          'thin': not ok})
    companies.sort(key=lambda c: (c['thin'], c['abs_err_median'] if c['abs_err_median'] is not None else 1e9, c['ticker']))
    # ② 증권사별 — 동료 대비 상대 오차
    per_b = defaultdict(lambda: {'abs': [], 'signed': [], 'rel': [], 'beat': 0, 'lose': 0, 'tickers': set(), 'periods': set()})
    for g in groups.values():
        m = median(abs(x['err']) for x in g)
        for x in g:
            b = per_b[x['broker']]
            b['abs'].append(abs(x['err'])); b['signed'].append(x['err']); b['tickers'].add(x['ticker']); b['periods'].add(x['period'])
            if len(g) >= 2:
                b['rel'].append(abs(x['err']) - m)
                if abs(x['err']) < m - 1e-9:
                    b['beat'] += 1            # v0.39.33 같은 회사·분기 동료들(중앙값)보다 실제에 더 가까웠던 횟수
                elif abs(x['err']) > m + 1e-9:
                    b['lose'] += 1
    brokers = []
    for name, b in per_b.items():
        brokers.append({'broker': name, 'scored': len(b['abs']), 'rel_n': len(b['rel']),
                        'rel_err_median': _r1(median(b['rel'])) if b['rel'] else None,
                        'abs_err_median': _r1(median(b['abs'])), 'bias_median': _r1(median(b['signed'])),
                        'beat': b['beat'], 'lose': b['lose'], 'win_rate': _r1(b['beat'] / (b['beat'] + b['lose']) * 100) if (b['beat'] + b['lose']) else None,
                        'companies': len(b['tickers']), 'periods': sorted(b['periods']), 'ranked': len(b['rel']) >= MIN_RANKED})
    # v0.39.33 순위 = 동료보다 가까웠던 비율(높은 순), 같으면 상대 오차·단순 오차 작은 순
    brokers.sort(key=lambda b: (not b['ranked'], -(b['win_rate'] if b['win_rate'] is not None else -1),
                                b['rel_err_median'] if b['rel_err_median'] is not None else 1e9, b['abs_err_median'] if b['abs_err_median'] is not None else 1e9, b['broker']))
    rank = 0
    for b in brokers:
        b['rank'] = (rank := rank + 1) if b['ranked'] else None
    periods_scored = sorted({r['period'] for r in scored})
    return {'metric': metric, 'metric_label': METRICS.get(metric, metric), 'period': period,
            'counts': {'last_forecasts': len(rs), 'scored': len(scored), 'awaiting': sum(r['status'] == 'awaiting' for r in rs)},
            'periods_scored': periods_scored, 'may_say_accurate': len(periods_scored) >= MIN_PERIODS_WORD,
            'overall': {'abs_err_median': _r1(median(abs(r['err']) for r in scored)) if scored else None,
                        'signed_median': _r1(median(r['err'] for r in scored)) if scored else None,
                        'under_pct': _r1(sum(r['err'] < 0 for r in scored) / len(scored) * 100) if scored else None,
                        'over_pct': _r1(sum(r['err'] > 0 for r in scored) / len(scored) * 100) if scored else None,
                        'within10_pct': _r1(sum(abs(r['err']) <= 10 for r in scored) / len(scored) * 100) if scored else None},
            'companies': companies, 'cells': sorted(cells, key=lambda c: (c['ticker'], c['period'])), 'brokers': brokers,
            'rules': {'min_brokers': MIN_BROKERS, 'min_ranked': MIN_RANKED, 'min_periods_word': MIN_PERIODS_WORD}}


def _actual_latest(M, BQ, root, mf, tickers):
    out = {}
    for t in tickers:
        try:
            ff, _ = M.read_rows(root, mf, 'financial_fact', t)
        except Exception:
            continue
        a, _ni, _f = BQ.dart_actuals(ff)
        qs = sorted({(y, q) for (y, q, m) in a})
        if qs:
            out[t] = _pq(*qs[-1])
    return out


def build(store, snapshot='', metric='operatingProfit', period=''):
    from . import market as M
    from . import broker_quarter as BQ
    from .broker import broker_dir, load_manifest
    man = load_manifest(broker_dir())
    dates = sorted(v.get('보고서일', '') for v in man.values() if v.get('보고서일'))
    fq = [f for f in store.v2_forecasts() if f.get('kind') == 'quarter']
    fq_all = fq
    fq = [f for f in fq if _pq(f['fiscal_year'], f['quarter']) in TARGET_PERIODS]   # v0.39.33 채점은 목표 5개 분기만(2025Q2 등 범위 밖 제외)
    proposed = [f for f in store.v2_forecasts(state='proposed') if f.get('kind') == 'quarter']
    root = M.resolve(snapshot)
    mf = M.load_manifest(root)
    key = (str(root), mf.get('_manifest_sha256'), len(fq), max((f['id'] for f in fq), default=''))
    if key not in _CACHE:
        tickers = sorted({f['ticker'] for f in fq if f.get('ticker')})
        actual, known = {}, {}
        for t in tickers:
            try:
                ff, _ = M.read_rows(root, mf, 'financial_fact', t)
            except Exception:
                ff = []
            try:
                ds, _ = M.read_rows(root, mf, 'disclosure', t)
            except Exception:
                ds = []
            a, _ni, filed = BQ.dart_actuals(ff)
            pre = BQ.prelim_dates(ds)
            for (y, q, m), v in a.items():
                actual[(t, y, q, m)] = v
            for (y, q) in {(int(f['fiscal_year']), int(f['quarter'])) for f in fq if f['ticker'] == t}:
                known[(t, y, q)] = BQ.known_date(y, q, pre, filed)
        rows = BQ.scorecard([{'ticker': f['ticker'], 'broker': f.get('broker', ''), 'report_date': f.get('report_date', ''),
                              'fiscal_year': int(f['fiscal_year']), 'quarter': int(f['quarter']), 'metric': f['metric'],
                              'value_mn': f['value_mn']} for f in fq], actual, known)
        latest = _actual_latest(M, BQ, root, mf, tickers or ['005930'])
        _CACHE.clear()
        _CACHE[key] = (rows, latest)
    rows, latest = _CACHE[key]
    names = {}
    try:
        cs = M.companies(root, mf)
        names = {t: (c or {}).get('name') for t, c in cs.items()}
    except Exception:
        pass
    res = aggregate(rows, metric, period)
    for c in res['companies'] + res['cells']:
        c['name'] = names.get(c['ticker']) or c['ticker']
    lat = Counter(latest.values())
    fq_periods = Counter(_pq(f['fiscal_year'], f['quarter']) for f in fq if f['metric'] == metric)
    if not fq:
        stage = 'no_forecasts'
    elif not res['counts']['scored']:
        stage = 'awaiting_actuals'
    else:
        stage = 'scored'
    res['status'] = {
        'stage': stage, 'target_periods': TARGET_PERIODS,
        'reports': {'files': len(man), 'from': dates[0] if dates else '', 'to': dates[-1] if dates else ''},
        'quarter_forecasts': {'approved': len(fq_all), 'in_target': len(fq), 'proposed': len(proposed), 'by_period': dict(sorted(fq_periods.items()))},
        'actuals': {'snapshot': root.name, 'latest_mode': lat.most_common(1)[0][0] if lat else '',
                    'latest_005930': latest.get('005930', ''), 'companies_checked': len(latest)},
        'periods_available': sorted({r['period'] for r in rows}),
    }
    res['note'] = '연구용 · 외부 공유 0건 · 증권사 단위 · 매수·매도 판단 아님'
    return res
