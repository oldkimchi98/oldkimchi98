"""로그인 흐름 테스트. 실행: python manage.py test accounts"""
from django.contrib.auth.models import User
from django.test import Client, TestCase
from django.urls import reverse

PASSWORD = "ju-sik-note-2026"


class SignupTests(TestCase):
    def signup(self, username="tester", password1=PASSWORD, password2=PASSWORD):
        # T2·T3 (PM 2026-11-15): 동의 칸이 생겨 함께 보냄
        return self.client.post(reverse("signup"), {"username": username, "password1": password1, "password2": password2, "agree": "on"})

    def test_signup_saves_hashed_password_and_logs_in(self):
        self.assertRedirects(self.signup(), reverse("pages:level"))
        user = User.objects.get(username="tester")
        self.assertNotEqual(user.password, PASSWORD)
        self.assertTrue(user.check_password(PASSWORD))
        self.assertEqual(int(self.client.session["_auth_user_id"]), user.pk)

    def test_duplicate_username_is_rejected(self):
        User.objects.create_user("tester", password=PASSWORD)
        self.assertContains(self.signup("TESTER"), "이미 사용 중인 아이디입니다.")
        self.assertEqual(User.objects.count(), 1)

    def test_bad_input_is_rejected(self):
        cases = [
            (("", PASSWORD, PASSWORD), "입력해 주세요"),
            (("a" * 31, PASSWORD, PASSWORD), "30자까지"),
            (("tester", PASSWORD, "other-pass-2026"), "서로 다릅니다"),
            (("tester", "12345678", "12345678"), "비밀번호"),
        ]
        for args, message in cases:
            with self.subTest(message=message):
                self.assertContains(self.signup(*args), message)
                self.assertFalse(User.objects.exists())

    def test_username_is_escaped_when_shown_again(self):
        html = self.signup('"><script>', PASSWORD, "other-pass-2026").content.decode()
        self.assertNotIn('"><script>', html)


class LoginTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user("tester", password=PASSWORD)

    def test_login_screen_uses_site_layout(self):
        res = self.client.get(reverse("login"))
        self.assertTemplateUsed(res, "accounts/login.html")
        self.assertTemplateUsed(res, "pages/base.html")

    def test_login_goes_to_first_page(self):
        res = self.client.post(reverse("login"), {"username": "tester", "password": PASSWORD})
        self.assertRedirects(res, reverse("pages:index"))
        self.assertEqual(int(self.client.session["_auth_user_id"]), self.user.pk)

    def test_wrong_password_shows_message(self):
        res = self.client.post(reverse("login"), {"username": "tester", "password": "wrong"})
        self.assertContains(res, "아이디 또는 비밀번호가 맞지 않습니다.")
        self.assertNotIn("_auth_user_id", self.client.session)

    def test_logout_needs_post(self):
        self.client.force_login(self.user)
        self.client.get(reverse("logout"))
        self.assertIn("_auth_user_id", self.client.session)
        self.assertRedirects(self.client.post(reverse("logout")), reverse("pages:index"))
        self.assertNotIn("_auth_user_id", self.client.session)

    def test_first_page_changes_with_login_state(self):
        self.assertContains(self.client.get(reverse("pages:index")), reverse("login"))
        self.client.force_login(self.user)
        html = self.client.get(reverse("pages:index")).content.decode()
        self.assertIn(f'action="{reverse("logout")}"', html)
        self.assertIn("tester", html)


class CsrfTests(TestCase):
    def post_login(self, host, origin):
        client = Client(enforce_csrf_checks=True)
        client.get(reverse("login"), headers={"host": host})
        return client.post(
            reverse("login"),
            {"username": "x", "password": "y", "csrfmiddlewaretoken": client.cookies["csrftoken"].value},
            headers={"host": host, "origin": origin},
        )

    def test_temporary_public_address_can_post(self):
        with self.settings(ALLOWED_HOSTS=[".trycloudflare.com"]):
            self.assertEqual(self.post_login("abc.trycloudflare.com", "https://abc.trycloudflare.com").status_code, 200)

    def test_other_origin_is_blocked(self):
        with self.settings(ALLOWED_HOSTS=[".trycloudflare.com"]):
            self.assertEqual(self.post_login("abc.trycloudflare.com", "https://evil.example").status_code, 403)
