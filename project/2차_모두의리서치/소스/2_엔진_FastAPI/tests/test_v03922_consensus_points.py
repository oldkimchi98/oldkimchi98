"""v0.39.22 컨센서스 그림 자료(series·points) 시험 — 추가만, 기존 칸 그대로."""
import unittest
from statistics import median

from mrn import research_data as RD


class T(unittest.TestCase):
    def test_points_match_latest(self):
        fs = [{'broker': 'A', 'report_date': '2026-10-01', 'metric': 'revenue', 'fiscal_year': 2026, 'value': '100'},
              {'broker': 'A', 'report_date': '2026-10-20', 'metric': 'revenue', 'fiscal_year': 2026, 'value': '110'},
              {'broker': 'B', 'report_date': '2026-10-05', 'metric': 'revenue', 'fiscal_year': 2026, 'value': '90'},
              {'broker': 'C', 'report_date': '2026-10-10', 'metric': 'revenue', 'fiscal_year': 2026, 'value': '130'}]
        b = RD.broker_summary(fs)[0]
        for k in ('median_mn', 'min_mn', 'max_mn', 'n', 'date'):
            self.assertIn(k, b)                                  # 기존 칸 유지
        self.assertEqual(len(b['points']), b['n'])
        self.assertEqual({p['broker']: p['value_mn'] for p in b['points']}, {'A': '110', 'B': '90', 'C': '130'})
        self.assertEqual(float(b['median_mn']), median(float(p['value_mn']) for p in b['points']))
        self.assertEqual([s['date'] for s in b['series']], ['2026-10-01', '2026-10-05', '2026-10-10', '2026-10-20'])

    def test_cutoff_respected(self):
        fs = [{'broker': 'A', 'report_date': '2026-10-01', 'metric': 'revenue', 'fiscal_year': 2026, 'value': '100'},
              {'broker': 'A', 'report_date': '2026-10-20', 'metric': 'revenue', 'fiscal_year': 2026, 'value': '110'}]
        b = RD.broker_summary(fs, until='2026-10-10')[0]
        self.assertEqual(b['points'], [{'broker': 'A', 'date': '2026-10-01', 'value_mn': '100'}])


if __name__ == '__main__':
    unittest.main()
