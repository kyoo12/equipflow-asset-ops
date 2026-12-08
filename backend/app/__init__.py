from typing import Any

from flask import Flask, jsonify

from app.config import Config
from app.extensions import configure_celery, db
from app.routes.api import api_bp
from app.services.errors import ApiError


def create_app(test_config: dict[str, Any] | None = None) -> Flask:
    flask_app = Flask(__name__)
    flask_app.config.from_object(Config)
    if test_config:
        flask_app.config.update(test_config)

    db_uri = flask_app.config.get("SQLALCHEMY_DATABASE_URI", "")
    if db_uri.startswith("sqlite"):
        raise RuntimeError("SQLite is forbidden in EquipFlow; MySQL 8.0 is required.")

    db.init_app(flask_app)
    configure_celery(flask_app)

    # Ensure task definitions are registered on celery_app
    import app.tasks  # noqa: F401

    flask_app.register_blueprint(api_bp)

    @flask_app.errorhandler(ApiError)
    def handle_api_error(exc: ApiError) -> tuple[object, int]:
        body, code = exc.to_response()
        return jsonify(body), code

    return flask_app
