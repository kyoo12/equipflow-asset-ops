from app import create_app
from app.extensions import celery_app

app = create_app()

__all__ = ["app", "celery_app"]
