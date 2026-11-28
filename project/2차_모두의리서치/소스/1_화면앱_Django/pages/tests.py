"""전체 화면이 열리는지 확인하는 테스트. 실행: python manage.py test pages"""
from django.test import TestCase
from django.urls import reverse

# (주소 이름, 템플릿 파일)
PAGES = [
    ("pages:index", "pages/index.html"),
    ("pages:start", "pages/start.html"),   # v0.39.48 새 메뉴 「무엇부터 하지?」
    ("pages:level", "pages/level.html"),
    ("pages:quiz", "pages/quiz.html"),
    ("pages:home_beginner", "pages/home-beginner.html"),
    ("pages:home_expert", "pages/home-expert.html"),
    ("pages:stock", "pages/stock.html"),
    ("pages:learn", "pages/learn.html"),
    ("pages:glossary", "pages/glossary.html"),
    ("pages:strategy", "pages/strategy.html"),
    ("pages:review", "pages/review.html"),
    ("pages:chat", "pages/chat.html"),
    ("pages:research", "pages/research.html"),
]


class PageTests(TestCase):
    # 모든 화면이 열리고 맞는 템플릿을 쓰는지
    def test_pages_open(self):
        for name, template in PAGES:
            with self.subTest(page=name):
                res = self.client.get(reverse(name))
                self.assertEqual(res.status_code, 200)
                self.assertTemplateUsed(res, template)

    # 화면마다 서비스 이름이 들어 있는지
    def test_service_name(self):
        for name, _ in PAGES:
            with self.subTest(page=name):
                html = self.client.get(reverse(name)).content.decode()
                self.assertIn("모두의 리서치", html)
                self.assertNotIn("시장노트", html)

    # 공통 CSS·JS가 {% static %} 주소로 들어가는지
    def test_static_paths(self):
        html = self.client.get(reverse("pages:index")).content.decode()
        self.assertIn("/static/pages/css/common/base.css", html)
        self.assertIn("/static/pages/js/common/layout.js", html)

    # 로그인하지 않아도 화면이 열리는지
    def test_pages_open_without_login(self):
        for name, _ in PAGES:
            with self.subTest(page=name):
                self.assertEqual(self.client.get(reverse(name)).status_code, 200)

    # 로그인 버튼은 첫 화면에만 있는지
    def test_only_first_page_has_login_button(self):
        self.assertContains(self.client.get(reverse("pages:index")), f'href="{reverse("login")}"')
        self.assertNotContains(self.client.get(reverse("pages:stock")), reverse("login"))

    # 없는 주소는 404
    def test_unknown_page_404(self):
        self.assertEqual(self.client.get("/no-such-page/").status_code, 404)

    # 배포 모드(DEBUG=False)에서는 직접 만든 404 화면이 나온다
    def test_custom_404_page(self):
        with self.settings(DEBUG=False):
            res = self.client.get("/no-such-page/")
        self.assertEqual(res.status_code, 404)
        self.assertTemplateUsed(res, "404.html")
        self.assertContains(res, "페이지를 찾을 수 없습니다", status_code=404)


# ---------- 엔진 전달 창구(engine_proxy) ----------
# 실제 엔진 없이, urlopen을 가짜로 바꿔 「무엇을 보내고 무엇을 돌려주는지」만 확인한다.
import io
from email.message import Message
from unittest.mock import patch
from urllib.error import HTTPError, URLError

from django.test import Client, override_settings

ENGINE = "http://127.0.0.1:4395"


class FakeRes:
    """엔진 응답 흉내: 상태, 머리글, 몸통"""
    def __init__(self, body=b'{"ok": true}', status=200, headers=None):
        self.status = status
        self.headers = Message()
        self.headers["Content-Type"] = "application/json"
        for k, v in (headers or []):
            self.headers[k] = v
        self._body = body

    def read(self):
        return self._body


@override_settings(MRN_ENGINE_URL=ENGINE)
class EngineProxyTests(TestCase):
    def call(self, fake, method="get", path="/api/health", **kw):
        with patch("pages.engine_proxy.urlopen", side_effect=fake if isinstance(fake, Exception) else None,
                   return_value=None if isinstance(fake, Exception) else fake) as m:
            res = getattr(self.client, method)(path, **kw)
        return res, (m.call_args[0][0] if m.call_args else None)

    # 주소·쿼리를 엔진 주소로 바꾸고 Origin을 엔진 자기 주소로 보낸다
    def test_get_forwards_url_and_origin(self):
        res, req = self.call(FakeRes(), path="/api/easy/cards?company=005930&cutoff=2026-11-06T16%3A00%3A00%2B09%3A00")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(req.full_url, f"{ENGINE}/api/easy/cards?company=005930&cutoff=2026-11-06T16%3A00%3A00%2B09%3A00")
        self.assertEqual(req.get_header("Origin"), ENGINE)
        self.assertEqual(res.json(), {"ok": True})

    # 엔진 쿠키 두 개만 보내고, Django 로그인 쿠키(sessionid 등)는 보내지 않는다
    def test_only_engine_cookies_sent(self):
        self.client.cookies["mrn_owner"] = "o1"
        self.client.cookies["mrn_csrf"] = "c1"
        self.client.cookies["sessionid"] = "secret"
        _, req = self.call(FakeRes())
        cookie = req.get_header("Cookie")
        self.assertIn("mrn_owner=o1", cookie)
        self.assertIn("mrn_csrf=c1", cookie)
        self.assertNotIn("sessionid", cookie)

    # POST는 Django CSRF 검사 없이 통과하고, 몸통과 X-CSRF-Token을 그대로 넘긴다
    def test_post_passes_body_and_engine_token(self):
        self.client = Client(enforce_csrf_checks=True)
        res, req = self.call(FakeRes(b'{"id": "r1"}', status=201), method="post", path="/api/easy/run",
                             data='{"card": "events"}', content_type="application/json", HTTP_X_CSRF_TOKEN="c1")
        self.assertEqual(res.status_code, 201)
        self.assertEqual(req.get_method(), "POST")
        self.assertEqual(req.data, b'{"card": "events"}')
        self.assertEqual(req.get_header("X-csrf-token"), "c1")

    # 엔진이 준 Set-Cookie 중 엔진 쿠키만 브라우저로 돌려주고, mrn_owner는 HttpOnly
    def test_set_cookie_filtered(self):
        fake = FakeRes(headers=[("Set-Cookie", "mrn_owner=o9; Path=/; HttpOnly"), ("Set-Cookie", "mrn_csrf=c9; Path=/"),
                                ("Set-Cookie", "other=x; Path=/")])
        res, _ = self.call(fake)
        self.assertEqual(res.cookies["mrn_owner"].value, "o9")
        self.assertTrue(res.cookies["mrn_owner"]["httponly"])
        self.assertEqual(res.cookies["mrn_csrf"].value, "c9")
        self.assertFalse(res.cookies["mrn_csrf"]["httponly"])
        self.assertNotIn("other", res.cookies)

    # 엔진의 오류 문장과 상태 코드는 바꾸지 않고 그대로 넘긴다 (체크리스트 E3)
    def test_engine_error_passed_as_is(self):
        body = '{"detail": "card_not_found"}'.encode()
        err = HTTPError(f"{ENGINE}/api/easy/run", 404, "Not Found", Message(), io.BytesIO(body))
        err.headers["Content-Type"] = "application/json"
        res, _ = self.call(err, method="post", path="/api/easy/run", data="{}", content_type="application/json")
        self.assertEqual(res.status_code, 404)
        self.assertEqual(res.content, body)

    # 엔진이 꺼져 있으면 502와 한국어 안내
    def test_engine_down_502(self):
        res, _ = self.call(URLError("refused"))
        self.assertEqual(res.status_code, 502)
        self.assertIn("엔진에 연결하지 못했어요", res.json()["detail"])

    # 확인서 내려받기: 파일 이름 머리글(Content-Disposition)을 그대로 넘긴다
    def test_content_disposition_kept(self):
        res, _ = self.call(FakeRes(headers=[("Content-Disposition", 'attachment; filename="r.json"')]), path="/api/easy/receipt/r1")
        self.assertEqual(res["Content-Disposition"], 'attachment; filename="r.json"')


class ResearchPageTests(TestCase):
    # 근거 리서치 화면이 화면 틀·근거 서랍·화면 스크립트를 갖추고, 메뉴에 들어 있는지
    def test_research_page_parts(self):
        html = self.client.get(reverse("pages:research")).content.decode()
        self.assertIn('id="evidence"', html)
        self.assertIn('data-title="근거 서랍"', html)
        self.assertIn("/static/pages/js/pages/research.js", html)
        self.assertIn('href="#/journal"', html)

    # 화면 고정 문구에 매매 판단 표현이 없는지 (체크리스트 E2, UI_RULES 1장)
    def test_no_trading_words_in_fixed_text(self):
        from pathlib import Path
        base = Path(__file__).resolve().parent
        files = [base / "templates/pages/research.html", base / "static/pages/js/pages/research.js"]
        for f in files:
            text = f.read_text(encoding="utf-8")
            for word in ("매수", "매도", "목표주가", "추천", "사세요", "유망", "저평가 매력"):
                with self.subTest(file=f.name, word=word):
                    self.assertNotIn(word, text)


from pathlib import Path   # noqa: E402 (v0.39.48 새 메뉴 테스트)


class NewMenuTests(TestCase):
    """v0.39.48 새 메뉴(IA, PM 2026-11-19 시안 승인): 새/옛 메뉴 스위치와 새 화면이 제자리에 있는지."""
    STATIC = Path(__file__).resolve().parent / "static" / "pages"

    def test_switch_in_every_page_head(self):
        # 화면을 그리기 전에 html[data-menu]를 정하는 작은 스크립트 + 한쪽만 보이게 하는 규칙
        for name, _ in PAGES:
            with self.subTest(page=name):
                html = self.client.get(reverse(name)).content.decode()
                self.assertIn("menuStyle", html)
                self.assertIn('[data-menu-only="old"]', html)
                self.assertIn('start: "/start/"', html)
                self.assertNotIn("{#", html)   # 여러 줄 {# #} 주석이 화면에 글자로 새지 않게

    def test_start_page_has_seven_cards(self):
        html = self.client.get(reverse("pages:start")).content.decode()
        self.assertEqual(html.count('class="qm-card c-'), 7)
        for href in ("/learn/", "/home-beginner/", "/research/#/", "/research/#/consensus", "/research/#/journal", "/research/#/watch", "/expert-mode/"):
            self.assertIn(f'href="{href}"', html)
        self.assertIn('data-page="start"', html)

    def test_index_keeps_old_and_new(self):
        # 첫 화면: 새·옛 둘 다 들어 있고 하나만 보임 (옛 메뉴로 돌아가도 예전 그대로)
        html = self.client.get(reverse("pages:index")).content.decode()
        self.assertIn("세 걸음이면 충분해요", html)
        self.assertIn("세 단계로 배워요", html)
        self.assertIn('data-menu-only="new" href="/research/#/consensus"', html)
        self.assertIn('data-menu-only="old" href="/stock/"', html)

    def test_research_loads_ia_script_after_main(self):
        html = self.client.get(reverse("pages:research")).content.decode()
        self.assertLess(html.index("pages/research.js"), html.index("pages/research_ia.js"))
        self.assertIn('class="rs-tabs"', html)   # 옛 탭은 지우지 않고 새 메뉴일 때 CSS로만 숨김

    def test_static_parts(self):
        layout = (self.STATIC / "js/common/layout.js").read_text(encoding="utf-8")
        for key in ("const MENU2", "function navNow", "function paintNav", "?menu=old", "?menu=new", "'#/journal': ['mine', 0]"):
            self.assertIn(key, layout)
        ia = (self.STATIC / "js/pages/research_ia.js").read_text(encoding="utf-8")
        self.assertIn("dataset.menu === 'old') return;", ia)   # 옛 메뉴면 아무것도 안 함
        self.assertNotIn("w.eval", ia)
        css = (self.STATIC / "css/common/layout.css").read_text(encoding="utf-8")
        self.assertIn('html[data-menu="new"] .rs-tabs { display: none; }', css)
        self.assertTrue((self.STATIC / "css/pages/start.css").exists())

    def test_no_trading_words_in_new_text(self):
        for f in ("js/pages/research_ia.js", "css/pages/start.css"):
            txt = (self.STATIC / f).read_text(encoding="utf-8")
            for w in ("매수 추천", "매도 추천", "사세요", "파세요"):
                self.assertNotIn(w, txt)

