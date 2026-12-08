from flask.testing import FlaskClient

NL_TOKEN = "ef_portal_nl_lichtwerk_2026"
DE_TOKEN = "ef_portal_de_kinokraft_2026"


def test_portal_requires_valid_token_401(client: FlaskClient) -> None:
    missing = client.get("/api/v1/portal/overview")
    assert missing.status_code == 401

    invalid = client.get(
        "/api/v1/portal/overview",
        headers={"X-Portal-Token": "invalid_token_xyz"},
    )
    assert invalid.status_code == 401

    uppercase = client.get(
        "/api/v1/portal/overview",
        headers={"X-Portal-Token": NL_TOKEN.upper()},
    )
    assert uppercase.status_code == 401


def test_portal_scoping_and_idor_block_403_404(client: FlaskClient) -> None:
    # Create NL booking via portal, ignoring spoofed customerId
    nl_res = client.post(
        "/api/v1/portal/bookings",
        headers={"X-Portal-Token": NL_TOKEN},
        json={
            "customerId": 2,  # Must be ignored server-side
            "assetIds": [1],
            "startDate": "2026-11-10",
            "endDate": "2026-11-12",
            "dispatchSlot": "MORNING_08_12",
            "returnSlot": "AFTERNOON_12_16",
            "siteCity": "Amsterdam",
            "sitePostcode": "1012JS",
        },
    )
    assert nl_res.status_code == 201
    nl_booking = nl_res.get_json()
    assert nl_booking["customerId"] == 1

    # DE studio overview must NOT see NL booking
    de_overview = client.get(
        "/api/v1/portal/overview",
        headers={"X-Portal-Token": DE_TOKEN},
    )
    assert de_overview.status_code == 200
    assert de_overview.get_json()["customer"]["countryCode"] == "DE"
    assert de_overview.get_json()["bookings"] == []

    # DE studio attempting triage on NL's booking -> 403 Forbidden
    idor_attempt = client.post(
        "/api/v1/portal/triage",
        headers={"X-Portal-Token": DE_TOKEN},
        json={
            "bookingId": nl_booking["id"],
            "rawMessage": "Extend rental by 2 days",
        },
    )
    assert idor_attempt.status_code == 403

    # Non-existent booking -> 404
    missing_booking = client.post(
        "/api/v1/portal/triage",
        headers={"X-Portal-Token": DE_TOKEN},
        json={
            "bookingId": "00000000-0000-0000-0000-000000000000",
            "rawMessage": "Extend rental by 2 days",
        },
    )
    assert missing_booking.status_code == 404

    # NL studio submitting own triage -> 202
    own_triage = client.post(
        "/api/v1/portal/triage",
        headers={"X-Portal-Token": NL_TOKEN},
        json={
            "bookingId": nl_booking["id"],
            "rawMessage": "Please extend rental by 2 extra days",
        },
    )
    assert own_triage.status_code == 202
    assert own_triage.get_json()["sourceChannel"] == "CLIENT_PORTAL"
