"""ASGI 입구: 비동기 서버용 실행 입구. 지금 배포는 WSGI(wsgi.py)를 쓴다."""
import os

from django.core.asgi import get_asgi_application

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "stocknote.settings")

application = get_asgi_application()
