from collections.abc import Generator
from typing import Any

import pytest
from flask import Flask
from flask.testing import FlaskClient
from sqlalchemy import text

from app import create_app
from app.bootstrap import seed_reference_catalog, wait_for_database
from app.config import get_test_database_url
from app.extensions import db
import app.tasks as tasks_module


@pytest.fixture(scope="session")
def app() -> Generator[Flask, None, None]:
    test_db_url = get_test_database_url()
    flask_app = create_app(
        {
            "TESTING": True,
            "SQLALCHEMY_DATABASE_URI": test_db_url,
            "GEMINI_API_KEY": "",
        }
    )
    with flask_app.app_context():
        wait_for_database()
        db.create_all()
    yield flask_app
    with flask_app.app_context():
        db.session.remove()
        db.engine.dispose()


def _reset_and_seed() -> None:
    db.session.remove()
    db.session.execute(text("SET FOREIGN_KEY_CHECKS = 0"))
    for table in (
        "integration_sync_logs",
        "triage_requests",
        "booking_items",
        "bookings",
        "assets",
        "customers",
    ):
        db.session.execute(text(f"TRUNCATE TABLE {table}"))
    db.session.execute(text("SET FOREIGN_KEY_CHECKS = 1"))
    db.session.commit()
    seed_reference_catalog()


@pytest.fixture(autouse=True)
def clean_db(app: Flask) -> Generator[None, None, None]:
    with app.app_context():
        _reset_and_seed()
    yield
    with app.app_context():
        db.session.remove()


@pytest.fixture(autouse=True)
def stub_celery_delay(monkeypatch: pytest.MonkeyPatch) -> list[dict[str, Any]]:
    """Prevent REST tests from enqueueing equipflow_test IDs onto live Docker Redis."""
    recorded: list[dict[str, Any]] = []

    def _make_stub(task_name: str):
        def _stub(*args: Any, **kwargs: Any) -> None:
            recorded.append({"task": task_name, "args": args, "kwargs": kwargs})

        return _stub

    for task_obj in (
        tasks_module.sync_booking_to_hubspot,
        tasks_module.sync_dispatch_slot,
        tasks_module.sync_invoice_and_payment,
        tasks_module.analyze_triage_exception,
    ):
        monkeypatch.setattr(task_obj, "delay", _make_stub(task_obj.name))

    return recorded


@pytest.fixture()
def client(app: Flask) -> FlaskClient:
    return app.test_client()
