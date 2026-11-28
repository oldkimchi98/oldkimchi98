"""v0.43 승인된 연간 순이익 전망도 컨센서스 집계에 — 이름표가 「순이익」으로 나오는지 (금융·지주 보고서용)."""
import unittest

from mrn import research_data as RD


class T(unittest.TestCase):
    def test_net_income_label(self):
        fs = [{'broker': b, 'report_date': '2026-10-30', 'metric': 'netIncome', 'fiscal_year': 2026, 'value': v, 'id': b}
              for b, v in (('A', '2197000'), ('B', '2300000'), ('C', '2250000'))]
        b = RD.broker_summary(fs)[0]
        self.assertEqual(b['metric_label'], '순이익')
        self.assertEqual(b['n'], 3)


if __name__ == '__main__':
    unittest.main()
