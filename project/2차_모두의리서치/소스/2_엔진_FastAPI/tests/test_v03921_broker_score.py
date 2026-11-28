"""v0.39.21 증권사 전망 채점 집계 시험 (순수 계산)."""
import unittest
from decimal import Decimal

from mrn import broker_quarter as BQ
from mrn.broker_score import aggregate


def row(t, p, b, f, a, m='operatingProfit'):
    err = (Decimal(str(f)) - Decimal(str(a))) / abs(Decimal(str(a))) * 100
    return {'ticker': t, 'period': p, 'metric': m, 'broker': b, 'report_date': '2026-10-01', 'forecast_mn': str(f),
            'known_date': '2026-10-29', 'actual_mn': str(a), 'error_pct': format(err.quantize(Decimal('0.1')), 'f'), 'status': 'scored'}


class T(unittest.TestCase):
    def test_company_and_relative_error(self):
        rows = [row('A', '2026Q2', 'X', 110, 100), row('A', '2026Q2', 'Y', 95, 100), row('A', '2026Q2', 'Z', 100, 100),
                row('B', '2026Q2', 'X', 120, 100), row('B', '2026Q2', 'Y', 140, 100)]
        r = aggregate(rows)
        a = next(c for c in r['companies'] if c['ticker'] == 'A')
        self.assertEqual(a['abs_err_median'], 5.0)          # |10|,|5|,|0| 중앙값
        self.assertFalse(a['thin'])
        self.assertEqual(a['dispersion_pct'], 15.0)          # (110-95)/100
        self.assertEqual(a['surprise_abs_median'], 0.0)      # 중앙값 100 = 실제
        b = next(c for c in r['companies'] if c['ticker'] == 'B')
        self.assertTrue(b['thin'])                            # 2곳 < 3
        self.assertEqual(r['companies'][0]['ticker'], 'A')    # 표본 부족은 뒤로
        x = next(v for v in r['brokers'] if v['broker'] == 'X')
        # A: |10|-5=5, B: |20|-median(20,40)=20-30=-10 → 중앙값 -2.5
        self.assertEqual(x['rel_err_median'], -2.5)
        self.assertEqual(x['bias_median'], 15.0)              # +10, +20 → 낙관 치우침
        self.assertFalse(x['ranked'])                         # 2건 < 10
        self.assertIsNone(x['rank'])
        self.assertFalse(r['may_say_accurate'])
        self.assertEqual((x['beat'], x['lose'], x['win_rate']), (1, 1, 50.0))   # A: 10>5 짐, B: 20<30 이김
        z = next(v for v in r['brokers'] if v['broker'] == 'Z')
        self.assertEqual((z['beat'], z['lose']), (1, 0))                        # A: 0<5 이김
        self.assertEqual(r['overall']['abs_err_median'], 10.0)                  # |10,-5,0,20,40| 중앙값
        self.assertEqual(r['overall']['under_pct'], 20.0)

    def test_rank_threshold_and_periods(self):
        rows = []
        for i in range(10):
            p = ['2025Q3', '2025Q4', '2026Q1', '2026Q2'][i % 4]
            rows += [row(f'T{i}', p, 'X', 101, 100), row(f'T{i}', p, 'Y', 110, 100)]
        r = aggregate(rows)
        self.assertTrue(r['may_say_accurate'])                # 4개 분기
        x = next(v for v in r['brokers'] if v['broker'] == 'X')
        self.assertTrue(x['ranked'])
        self.assertEqual(x['rank'], 1)
        self.assertLess(x['rel_err_median'], 0)               # 동료보다 정확

    def test_filters_and_awaiting(self):
        rows = [row('A', '2026Q2', 'X', 110, 100), row('A', '2026Q2', 'X', 5, 4, m='revenue'),
                {'ticker': 'A', 'period': '2026Q3', 'metric': 'operatingProfit', 'broker': 'X', 'report_date': '2026-10-01', 'forecast_mn': '1',
                 'known_date': '', 'actual_mn': '', 'error_pct': '', 'status': 'awaiting'}]
        r = aggregate(rows, 'operatingProfit')
        self.assertEqual(r['counts'], {'last_forecasts': 2, 'scored': 1, 'awaiting': 1})
        self.assertEqual(aggregate(rows, 'operatingProfit', '2026Q3')['counts']['scored'], 0)
        self.assertEqual(aggregate(rows, 'revenue')['counts']['scored'], 1)

    def test_no_report_after_known_date(self):
        fs = [{'ticker': 'A', 'broker': 'X', 'report_date': '2026-10-20', 'fiscal_year': 2026, 'quarter': 3, 'metric': 'operatingProfit', 'value_mn': '90'},
              {'ticker': 'A', 'broker': 'X', 'report_date': '2026-10-30', 'fiscal_year': 2026, 'quarter': 3, 'metric': 'operatingProfit', 'value_mn': '100'}]
        sc = BQ.scorecard(fs, {('A', 2026, 3, 'operatingProfit'): Decimal('100')}, {('A', 2026, 3): '2026-10-29'})
        self.assertEqual(len(sc), 1)
        self.assertEqual(sc[0]['forecast_mn'], '90')          # 실적 공개 뒤 보고서(10-30)는 제외
        self.assertEqual(sc[0]['error_pct'], '-10.0')


if __name__ == '__main__':
    unittest.main()
