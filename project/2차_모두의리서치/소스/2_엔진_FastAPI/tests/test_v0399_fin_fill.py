"""v0.39.19 재무 보충 연결: 영업수익(매출액 계정이 없는 회사)을 매출액과 섞지 않고 별도 항목으로, 취득 지출 부호와 관계없이 CFO − 취득 지출."""
import unittest

from mrn import market as M
from mrn import nodes as N


def fp(facts):
    return {'company': '000810', 'name': '보험사', 'facts': facts,
            'source': {'financials': {'snapshot': 'S', 'sha256': 'h'}}}


def fact(y, m, amount, nm='', aid='x', fs='CFS'):
    return {'year': y, 'metric': m, 'amount': str(amount), 'account_id': aid, 'account_nm': nm, 'fs_div': fs, 'rcept_no': f'{y + 1}031000001',
            'filed_at': f'{y + 1}-03-10', 'currency': 'KRW', 'period_end': None}


class FinFill(unittest.TestCase):
    def test_account_map(self):
        self.assertEqual(M.ACCOUNT_METRIC['modu_FinOperatingRevenue'], 'operatingRevenueFin')
        self.assertEqual(M.ACCOUNT_METRIC['ifrs-full_Revenue'], 'revenue')   # 기존 그대로

    def test_operating_revenue_separate_from_revenue(self):
        facts, derived, missing = [], [], []
        N._api_facts(fp([fact(2025, 'operatingProfit', 2659100000000), fact(2025, 'operatingRevenueFin', 25000000000000, '영업수익', 'modu_FinOperatingRevenue')]),
                     [2025], ['revenue', 'operatingProfit'], facts, derived, missing)
        ms = {f['metric']: f for f in facts}
        self.assertNotIn('revenue', ms)                                  # 매출액으로 넣지 않음
        self.assertEqual(ms['operatingRevenueFin']['value'], '25000000')  # 백만원
        self.assertIn('영업수익(매출액과 정의 다름', ms['operatingRevenueFin']['metric_label'])
        self.assertIn('계정명 영업수익', ms['operatingRevenueFin']['metric_label'])
        rev = [m for m in missing if m['metric'] == 'revenue'][0]
        self.assertIn('「영업수익」으로 공시', rev['reason'])
        self.assertFalse([d for d in derived if d['label'] == '영업이익률'])   # 영업수익으로 이익률을 만들지 않음

    def test_insurance_revenue_only_for_insurers(self):
        for sector, shown in (('보험', True), ('은행', False), ('기타금융', False)):
            facts, derived, missing = [], [], []
            f = {**fp([fact(2025, 'operatingRevenueFin', 3364322000000, '보험수익')]), 'krx_sector': sector}
            N._api_facts(f, [2025], ['revenue'], facts, derived, missing)
            self.assertEqual(any(x['metric'] == 'operatingRevenueFin' for x in facts), shown, sector)
            if not shown:
                self.assertIn('공시 재무에 이 계정이 없음', missing[0]['reason'])

    def test_no_fin_fact_when_revenue_exists(self):
        facts, derived, missing = [], [], []
        N._api_facts(fp([fact(2025, 'revenue', 1000000000), fact(2025, 'operatingRevenueFin', 2000000000, '영업수익')]), [2025], ['revenue'], facts, derived, missing)
        self.assertEqual([f['metric'] for f in facts], ['revenue'])

    def test_cash_remainder_sign(self):
        for ppe, intan in ((-120000000, -30000000), (120000000, 30000000)):   # 음수로 오든 양수로 오든 같은 답
            facts, derived, missing = [], [], []
            N._api_facts(fp([fact(2025, 'cfo', 500000000), fact(2025, 'ppeAcquisition', ppe), fact(2025, 'intangibleAcquisition', intan)]),
                         [2025], ['cfo', 'ppeAcquisition', 'intangibleAcquisition'], facts, derived, missing)
            cr = [d for d in derived if d['id'].endswith('cashRemainder')][0]
            self.assertEqual(cr['value'], '350.00')


if __name__ == '__main__':
    unittest.main()
