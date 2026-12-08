import os


def get_database_url() -> str:
    url = os.environ.get(
        "DATABASE_URL",
        "mysql+pymysql://equipflow:equipflow_dev@mysql:3306/equipflow?charset=utf8mb4",
    )
    if url.startswith("sqlite"):
        raise RuntimeError("SQLite is forbidden in EquipFlow; configure a MySQL 8.0 URL.")
    return url


def get_test_database_url() -> str:
    url = os.environ.get(
        "TEST_DATABASE_URL",
        "mysql+pymysql://equipflow:equipflow_dev@mysql:3306/equipflow_test?charset=utf8mb4",
    )
    if url.startswith("sqlite"):
        raise RuntimeError("SQLite is forbidden in EquipFlow; configure a MySQL 8.0 TEST_DATABASE_URL.")
    return url


class Config:
    SQLALCHEMY_DATABASE_URI = get_database_url()
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    SQLALCHEMY_ENGINE_OPTIONS = {
        "pool_pre_ping": True,
        "pool_recycle": 1800,
        "isolation_level": "READ COMMITTED",
    }
    CELERY_BROKER_URL = os.environ.get("CELERY_BROKER_URL", "redis://redis:6379/0")
    CELERY_RESULT_BACKEND = os.environ.get("CELERY_RESULT_BACKEND", "redis://redis:6379/1")
    REDIS_URL = os.environ.get("REDIS_URL", "redis://redis:6379/0")
    INTERNAL_API_BASE_URL = os.environ.get("INTERNAL_API_BASE_URL", "http://api:5000")
    GEMINI_API_KEY = os.environ.get("GEMINI_API_KEY", "").strip()
    GEMINI_MODEL = os.environ.get("GEMINI_MODEL", "gemini-2.5-flash").strip() or "gemini-2.5-flash"
