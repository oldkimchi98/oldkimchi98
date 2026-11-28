"""WSGI 입구: 배포 서버(PythonAnywhere, gunicorn 등)가 이 파일의 application을 불러 Django를 실행한다."""
import os

from django.core.wsgi import get_wsgi_application

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "stocknote.settings")

application = get_wsgi_application()
