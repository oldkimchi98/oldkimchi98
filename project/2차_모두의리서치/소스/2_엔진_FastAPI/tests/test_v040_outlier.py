"""v0.40 「튀는 값」 표시 시험 — 중앙값에서 15% 이상 벗어난 증권사 전망에 표시, 원문 정보는 meta가 있을 때만(추가만)."""
import unittest

from mrn import research_data as RD


def F(b, d, v, i=None):
    return {'broker': b, 'report_date': d, 'metric': 'operatingProfit', 'fiscal_year': 2027, 'value': str(v), 'id': i}


class T(unittest.TestCase):
    def test_flags_high_and_low(self):
        fs = [F('A', '2026-10-29', 4600), F('B', '2026-10-29', 4500), F('C', '2026-10-29', 4700),
              F('D', '2026-10-30', 5353), F('E', '2026-10-30', 3800)]
        b = RD.broker_summary(fs)[0]
        pts = {p['broker']: p for p in b['points']}
        self.assertTrue(pts['D']['outlier']); self.assertEqual(pts['D']['outlier_label'], '중앙값보다 16.4% 높음')
        self.assertTrue(pts['E']['outlier']); self.assertIn('낮음', pts['E']['outlier_label'])
        self.assertFalse(pts['A']['outlier']); self.assertNotIn('outlier_label', pts['A'])
        self.assertIn('15%', b['outlier_rule'])

    def test_needs_three_brokers(self):
        b = RD.broker_summary([F('A', '2026-10-01', 100), F('B', '2026-10-02', 200)])[0]
        for p in b['points']:
            self.assertNotIn('outlier', p)                       # 2곳이면 판단하지 않음 (기존 점 모양 그대로)

    def test_meta_attached_only_when_given(self):
        fs = [F('A', '2026-10-29', 100, 'a'), F('B', '2026-10-29', 100, 'b'), F('C', '2026-10-29', 140, 'c')]
        meta = {'c': {'file': 'x.pdf', 'page': 1, 'quote': '영업이익 … 140', 'title': '체급이 달라지기 시작'}}
        pts = {p['broker']: p for p in RD.broker_summary(fs, meta=meta)[0]['points']}
        self.assertEqual(pts['C']['title'], '체급이 달라지기 시작'); self.assertEqual(pts['C']['page'], 1)
        self.assertNotIn('title', pts['A']); self.assertNotIn('target_price', pts['C'])
        self.assertNotIn('title', {p['broker']: p for p in RD.broker_summary(fs)[0]['points']}['C'])


if __name__ == '__main__':
    unittest.main()
