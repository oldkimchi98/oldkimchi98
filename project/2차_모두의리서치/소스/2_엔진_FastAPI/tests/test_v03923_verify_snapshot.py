"""v0.39.23 근거 검증: 그때 쓴 사본으로 고정해 다시 계산."""
import hashlib
import unittest

from mrn import easy as E


def rc_of(chain, results, cutoff='2026-11-16'):
    body = {'format': 'modu-research-receipt/1', 'cutoff': cutoff, 'chain_digest': hashlib.sha256(E._canon(chain).encode()).hexdigest(),
            'results': results, 'repairs': []}
    return {**body, 'receipt_id': hashlib.sha256(E._canon(body).encode()).hexdigest(), 'chain': chain}


class T(unittest.TestCase):
    def test_snapshot_of(self):
        ps = [{'payload': {'source': {'snapshot': '20261116T161519+0900'}}}, {'payload': {'a': '20261116T161519+0900 x 20261115T213829+0900'}}, None]
        self.assertEqual(E.snapshot_of(ps), '20261116T161519+0900')
        self.assertEqual(E.snapshot_of([{'payload': {}}]), '')

    def test_pin_only_missing(self):
        chain = {'nodes': [{'id': 'a', 'type': 'T06', 'config': {}}, {'id': 'b', 'type': 'T07', 'config': {'snapshot': 'S0'}}], 'edges': []}
        seen = {}

        def rerun(doc):
            seen.update({n['id']: n['config'].get('snapshot') for n in doc['nodes']})
            return {'a': 'h1', 'b': 'h2'}
        r = E.verify(rc_of(chain, [{'node': 'a', 'name': 'A', 'payload_digest': 'h1'}, {'node': 'b', 'name': 'B', 'payload_digest': 'h2'}]), rerun, 'S1')
        self.assertEqual(seen, {'a': 'S1', 'b': 'S0'})     # 이미 정한 사본은 그대로
        self.assertTrue(r['ok']); self.assertEqual(r['snapshot_used'], 'S1')

    def test_no_pin_and_tamper(self):
        chain = {'nodes': [{'id': 'a', 'type': 'T06', 'config': {}}], 'edges': []}
        rc = rc_of(chain, [{'node': 'a', 'name': 'A', 'payload_digest': 'h1'}])
        seen = {}
        r = E.verify(rc, lambda d: seen.update(cfg=d['nodes'][0]['config']) or {'a': 'h2'})
        self.assertEqual(seen['cfg'], {}); self.assertFalse(r['ok'])
        bad = dict(rc, cutoff='2020-01-01')
        self.assertIn('확인 번호', E.verify(bad, lambda d: {})['reason'])


if __name__ == '__main__':
    unittest.main()
