"""v0.39.44: /api/broker/compare?ticker= 는 그 회사 행만 주고, 회사별 보고서 수(ticker_counts)는 전체 기준으로 준다. 비우면 예전과 같다."""
import os
import pathlib
import tempfile
import unittest
from fastapi.testclient import TestClient

FIX = pathlib.Path(os.environ.get('MODU_NODES_BROKER_DIR') or pathlib.Path(__file__).resolve().parents[2] / '_sources' / 'broker_reports_fixture')
try:
    import pymupdf  # noqa: F401
    HAVE = FIX.exists() and any(FIX.glob('*.pdf'))
except ImportError:
    HAVE = False


@unittest.skipUnless(HAVE, 'broker PDFs or PyMuPDF not available')
class V03944CompareTicker(unittest.TestCase):
    def setUp(self):
        self._old = os.environ.get('MODU_NODES_BROKER_DIR')
        os.environ['MODU_NODES_BROKER_DIR'] = str(FIX)
        from mrn.server import create_app
        self.tmp = tempfile.TemporaryDirectory()
        self.c = TestClient(create_app(self.tmp.name, port=4395))
        self.c.get('/api/health')
        self.c.headers['X-CSRF-Token'] = self.c.cookies.get('mrn_csrf')
        self.c.post('/api/broker/scan')

    def tearDown(self):
        self.tmp.cleanup()
        if self._old is None:
            os.environ.pop('MODU_NODES_BROKER_DIR', None)
        else:
            os.environ['MODU_NODES_BROKER_DIR'] = self._old

    def test_filter_matches_full_list(self):
        full = self.c.get('/api/broker/compare').json()
        self.assertTrue(full['rows'])
        t = next(r['ticker'] for r in full['rows'] if r['ticker'])
        one = self.c.get('/api/broker/compare', params={'ticker': t}).json()
        self.assertEqual([r['file'] for r in one['rows']], [r['file'] for r in full['rows'] if r['ticker'] == t])
        self.assertEqual([r['cells'] for r in one['rows']], [r['cells'] for r in full['rows'] if r['ticker'] == t])
        self.assertEqual(one['ticker_counts'], full['ticker_counts'])
        self.assertEqual(sum(full['ticker_counts'].values()), sum(1 for r in full['rows'] if r['ticker']))
        self.assertEqual(one['ticker'], t)
        self.assertIsNone(full['ticker'])


if __name__ == '__main__':
    unittest.main()
