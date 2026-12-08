from concurrent.futures import ThreadPoolExecutor
import threading

from flask import Flask
from flask.testing import FlaskClient


def _booking_payload(
    customer_id: int = 1,
    asset_ids: list[int] | None = None,
    start_date: str = "2026-06-10",
    end_date: str = "2026-06-12",
) -> dict:
    return {
        "customerId": customer_id,
        "assetIds": asset_ids if asset_ids is not None else [1],
        "startDate": start_date,
        "endDate": end_date,
        "dispatchSlot": "MORNING_08_12",
        "returnSlot": "AFTERNOON_12_16",
        "siteCity": "Amsterdam",
        "sitePostcode": "1011AB",
        "notes": "Stage shoot",
    }


def test_duplicate_and_invalid_asset_ids_rejected_400(client: FlaskClient) -> None:
    res_dup = client.post(
        "/api/v1/bookings",
        json=_booking_payload(asset_ids=[1, 1]),
    )
    assert res_dup.status_code == 400

    res_empty = client.post(
        "/api/v1/bookings",
        json=_booking_payload(asset_ids=[]),
    )
    assert res_empty.status_code == 400

    res_dates = client.post(
        "/api/v1/bookings",
        json=_booking_payload(start_date="2026-06-15", end_date="2026-06-10"),
    )
    assert res_dates.status_code == 400


def test_date_range_overlap_returns_409_with_conflicting_tag(client: FlaskClient) -> None:
    first = client.post(
        "/api/v1/bookings",
        json=_booking_payload(asset_ids=[1, 2], start_date="2026-07-01", end_date="2026-07-05"),
    )
    assert first.status_code == 201
    first_data = first.get_json()
    # 5 days * (420 + 380) = 4000.00
    assert first_data["totalAmountEur"] == 4000.0

    overlap = client.post(
        "/api/v1/bookings",
        json=_booking_payload(
            customer_id=2,
            asset_ids=[2, 3],
            start_date="2026-07-04",
            end_date="2026-07-08",
        ),
    )
    assert overlap.status_code == 409
    err = overlap.get_json()
    assert "EF-OPT-002" in err["conflictingAssetTags"]


def test_non_overlapping_future_booking_allowed_when_out_on_rental(
    client: FlaskClient,
) -> None:
    res = client.post(
        "/api/v1/bookings",
        json=_booking_payload(asset_ids=[1], start_date="2026-08-01", end_date="2026-08-03"),
    )
    assert res.status_code == 201
    booking_id = res.get_json()["id"]

    tr = client.post(
        f"/api/v1/bookings/{booking_id}/transition",
        json={"targetStatus": "DISPATCHED"},
    )
    assert tr.status_code == 200

    # Asset 1 is now OUT_ON_RENTAL, but must still be bookable for future non-overlapping dates
    future = client.post(
        "/api/v1/bookings",
        json=_booking_payload(
            customer_id=2,
            asset_ids=[1],
            start_date="2026-08-10",
            end_date="2026-08-12",
        ),
    )
    assert future.status_code == 201

    avail_busy = client.get(
        "/api/v1/assets?availableFrom=2026-08-02&availableTo=2026-08-02"
    )
    assert avail_busy.status_code == 200
    asset1_busy = next(a for a in avail_busy.get_json()["items"] if a["id"] == 1)
    assert asset1_busy["conditionStatus"] == "OUT_ON_RENTAL"
    assert asset1_busy["isAvailableForRange"] is False

    avail_free = client.get(
        "/api/v1/assets?availableFrom=2026-08-20&availableTo=2026-08-22&onlyAvailable=true"
    )
    assert avail_free.status_code == 200
    assert any(a["id"] == 1 for a in avail_free.get_json()["items"])


def test_concurrent_double_booking_prevented_by_for_update(app: Flask) -> None:
    barrier = threading.Barrier(2)

    def attempt_booking(customer_id: int) -> int:
        with app.app_context():
            local_client = app.test_client()
            barrier.wait(timeout=5)
            resp = local_client.post(
                "/api/v1/bookings",
                json=_booking_payload(
                    customer_id=customer_id,
                    asset_ids=[1, 2],
                    start_date="2026-09-01",
                    end_date="2026-09-04",
                ),
            )
            return resp.status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        f1 = pool.submit(attempt_booking, 1)
        f2 = pool.submit(attempt_booking, 2)
        statuses = sorted([f1.result(timeout=15), f2.result(timeout=15)])

    assert statuses == [201, 409]
