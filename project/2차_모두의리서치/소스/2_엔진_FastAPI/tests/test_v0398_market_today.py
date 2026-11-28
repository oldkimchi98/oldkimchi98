"""v0.39.8 첫 화면 「오늘의 시장」: 엔진 사본 지수 종가를 그대로 묶는지(마감 전 규칙·출처·등락률). 네트워크·실제 사본 없음."""
import unittest
from datetime import datetime
from unittest import mock

from mrn import market as M
from mrn import market_today as T

ROWS = [{'symbol': s, 'trade_date': d, 'close': c, 'source': src} for s, d, c, src in [
    ('^KS11', '2026-11-12', '5342.73', 'kis'), ('^KS11', '2026-11-13', '5290.53', 'kis'), ('^KS11', '2026-11-16', '5100.50', 'kis'),
    ('^KS11', '2026-11-11', '5375.36', 'yfinance'),
    ('^KQ11', '2026-11-13', '699.66', 'kis'), ('^KQ11', '2026-11-16', '665.65', 'kis'), ('^GSPC', '2026-11-16', '6000', 'x')]]


class MarketToday(unittest.TestCase):
    def run_at(self, h, m=0, days=16):
        meta = {'file': 'market_index_daily.jsonl', 'sha256': 'x', 'source_grade': 'g'}
        with mock.patch.object(M, 'resolve', return_value=mock.Mock(name='snap')), \
             mock.patch.object(M, 'load_manifest', return_value={'_manifest_sha256': 'm'}), \
             mock.patch.object(M, 'read_table', return_value=(ROWS, meta)):
            return T.indices(days, now=datetime(2026, 11, 16, h, m, tzinfo=M.KST))

    def test_after_close_uses_today_and_change(self):
        r = self.run_at(17)
        ks, kq = r['indices']
        self.assertEqual((ks['name'], ks['dates'][-1], ks['last']), ('코스피', '2026-11-16', 5100.5))
        self.assertEqual(ks['dates'], sorted(ks['dates']))
        self.assertAlmostEqual(ks['change_pct'], round((5100.5 - 5290.53) / 5290.53 * 100, 2))
        self.assertEqual(kq['change_pct'], round((665.65 - 699.66) / 699.66 * 100, 2))
        self.assertEqual(r['origin'], '한국투자증권 · 야후 파이낸스(비공식)')
        self.assertNotIn('^GSPC', [i['symbol'] for i in r['indices']])

    def test_before_close_stops_at_previous_day(self):
        r = self.run_at(10)
        self.assertEqual(r['last_usable_date'], '2026-11-15')
        self.assertEqual(r['indices'][0]['dates'][-1], '2026-11-13')
        self.assertEqual(len(r['indices']), 1)   # 코스닥은 13일 하나뿐 → 2개 미만이면 뺌

    def test_days_window(self):
        self.assertEqual(len(self.run_at(17, days=2)['indices'][0]['closes']), 2)


if __name__ == '__main__':
    unittest.main()
