from typing import Any


class ApiError(Exception):
    def __init__(
        self,
        message: str,
        status_code: int = 400,
        extra: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.extra = extra or {}

    def to_response(self) -> tuple[dict[str, Any], int]:
        body: dict[str, Any] = {"error": self.message}
        body.update(self.extra)
        return body, self.status_code
