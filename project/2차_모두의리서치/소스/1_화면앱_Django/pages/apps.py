"""pages 앱 기본 정보: settings.py의 INSTALLED_APPS에 "pages"로 등록된다."""
from django.apps import AppConfig


class PagesConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "pages"
