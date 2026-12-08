from decimal import Decimal
import logging
import time

from sqlalchemy import func, select, text
from sqlalchemy.exc import OperationalError

from app.extensions import db
from app.models import Asset, Customer, utcnow_naive

logger = logging.getLogger(__name__)

SEED_CUSTOMERS = [
    {
        "company_name": "Lichtwerk Studio Amsterdam B.V.",
        "contact_name": "Sander Vermeer",
        "contact_email": "ops@lichtwerk-studio.nl",
        "country_code": "NL",
        "vat_number": "NL862491032B01",
        "hubspot_contact_id": "hs-cnt-nl-101",
        "hubspot_deal_id": "hs-deal-nl-5001",
        "portal_access_token": "ef_portal_nl_lichtwerk_2026",
        "crm_sync_status": "SYNCED",
    },
    {
        "company_name": "KinoKraft Technik GmbH",
        "contact_name": "Katrin Weber",
        "contact_email": "disposition@kinokraft-berlin.de",
        "country_code": "DE",
        "vat_number": "DE319482756",
        "hubspot_contact_id": "hs-cnt-de-202",
        "hubspot_deal_id": "hs-deal-de-5002",
        "portal_access_token": "ef_portal_de_kinokraft_2026",
        "crm_sync_status": "SYNCED",
    },
    {
        "company_name": "Atelier Lumiere Bruxelles SRL",
        "contact_name": "Lucas Peeters",
        "contact_email": "production@atelier-lumiere.be",
        "country_code": "BE",
        "vat_number": "BE0748921634",
        "hubspot_contact_id": "hs-cnt-be-303",
        "hubspot_deal_id": "hs-deal-be-5003",
        "portal_access_token": "ef_portal_be_lumiere_2026",
        "crm_sync_status": "SYNCED",
    },
]

SEED_ASSETS = [
    {
        "asset_tag": "EF-OPT-001",
        "serial_number": "ARRI-SP-88412",
        "sku_code": "OPT-ARRI-SP35",
        "name": "ARRI Signature Prime 35mm T1.8",
        "category": "OPTICS",
        "daily_rate_eur": Decimal("420.00"),
        "condition_status": "READY",
        "warehouse_zone": "A1-OPTICS",
    },
    {
        "asset_tag": "EF-OPT-002",
        "serial_number": "ZEISS-CP3-77219",
        "sku_code": "OPT-ZEISS-CP85",
        "name": "Zeiss Supreme Prime 85mm T1.5",
        "category": "OPTICS",
        "daily_rate_eur": Decimal("380.00"),
        "condition_status": "READY",
        "warehouse_zone": "A1-OPTICS",
    },
    {
        "asset_tag": "EF-LGT-001",
        "serial_number": "SKYP-X21-4401",
        "sku_code": "LGT-ARRI-X21",
        "name": "ARRI SkyPanel X21 LED Softlight",
        "category": "LIGHTING",
        "daily_rate_eur": Decimal("310.00"),
        "condition_status": "READY",
        "warehouse_zone": "B2-LIGHTING",
    },
    {
        "asset_tag": "EF-LGT-002",
        "serial_number": "ASTERA-T8-9914",
        "sku_code": "LGT-AST-TITAN8",
        "name": "Astera Titan Tube 8-Light Kit",
        "category": "LIGHTING",
        "daily_rate_eur": Decimal("240.00"),
        "condition_status": "READY",
        "warehouse_zone": "B2-LIGHTING",
    },
    {
        "asset_tag": "EF-PWR-001",
        "serial_number": "ECFLOW-PRO-5120",
        "sku_code": "PWR-EF-3600W",
        "name": "EcoFlow Delta Pro 3.6kWh Stage Pack",
        "category": "POWER",
        "daily_rate_eur": Decimal("185.00"),
        "condition_status": "READY",
        "warehouse_zone": "C1-POWER",
    },
    {
        "asset_tag": "EF-PWR-002",
        "serial_number": "IND-DIST-63A08",
        "sku_code": "PWR-DIST-63A",
        "name": "3-Phase 63A CEE Touring Distro Rack",
        "category": "POWER",
        "daily_rate_eur": Decimal("145.00"),
        "condition_status": "READY",
        "warehouse_zone": "C1-POWER",
    },
    {
        "asset_tag": "EF-MSR-001",
        "serial_number": "LEICA-BLK-3609",
        "sku_code": "MSR-LEICA-BLK360",
        "name": "Leica BLK360 G2 LiDAR Scanner",
        "category": "MEASUREMENT",
        "daily_rate_eur": Decimal("520.00"),
        "condition_status": "READY",
        "warehouse_zone": "D1-LAB",
    },
    {
        "asset_tag": "EF-RIG-001",
        "serial_number": "RONIN-2P-3094",
        "sku_code": "RIG-DJI-RONIN2",
        "name": "DJI Ronin 2 Pro 3-Axis Stabilizer Rig",
        "category": "RIGGING",
        "daily_rate_eur": Decimal("290.00"),
        "condition_status": "READY",
        "warehouse_zone": "E1-RIGGING",
    },
]


def wait_for_database(max_attempts: int = 30) -> None:
    delay = 1.0
    for attempt in range(1, max_attempts + 1):
        try:
            db.session.execute(text("SELECT 1"))
            db.session.commit()
            return
        except OperationalError as exc:
            db.session.rollback()
            if attempt == max_attempts:
                raise RuntimeError(
                    f"MySQL unreachable after {max_attempts} attempts: {exc}"
                ) from exc
            logger.info("Waiting for MySQL (attempt %d/%d)...", attempt, max_attempts)
            time.sleep(delay)
            delay = min(delay * 1.5, 5.0)


def seed_reference_catalog() -> None:
    now = utcnow_naive()
    customer_count = db.session.scalar(select(func.count()).select_from(Customer)) or 0
    if customer_count == 0:
        for row in SEED_CUSTOMERS:
            db.session.add(
                Customer(
                    **row,
                    last_synced_at=now,
                    created_at=now,
                )
            )

    asset_count = db.session.scalar(select(func.count()).select_from(Asset)) or 0
    if asset_count == 0:
        for row in SEED_ASSETS:
            db.session.add(
                Asset(
                    **row,
                    maintenance_note=None,
                    updated_at=now,
                )
            )

    db.session.commit()


def apply_idempotent_schema_upgrades() -> None:
    token_collation = db.session.scalar(
        text(
            """
            SELECT COLLATION_NAME
            FROM INFORMATION_SCHEMA.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE()
              AND TABLE_NAME = 'customers'
              AND COLUMN_NAME = 'portal_access_token'
            """
        )
    )
    if token_collation is not None and token_collation != "utf8mb4_bin":
        logger.info(
            "Upgrading customers.portal_access_token collation from %s to utf8mb4_bin",
            token_collation,
        )
        db.session.execute(
            text(
                "ALTER TABLE customers MODIFY portal_access_token "
                "VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL"
            )
        )
        db.session.commit()

    idx_exists = (
        db.session.scalar(
            text(
                """
                SELECT COUNT(*)
                FROM INFORMATION_SCHEMA.STATISTICS
                WHERE TABLE_SCHEMA = DATABASE()
                  AND TABLE_NAME = 'integration_sync_logs'
                  AND INDEX_NAME = 'idx_sync_entity_id_created'
                """
            )
        )
        or 0
    )
    if int(idx_exists) == 0:
        logger.info("Creating idx_sync_entity_id_created on integration_sync_logs")
        db.session.execute(
            text(
                "CREATE INDEX idx_sync_entity_id_created "
                "ON integration_sync_logs (entity_id, created_at)"
            )
        )
        db.session.commit()


def run_bootstrap() -> None:
    from app import create_app

    flask_app = create_app()
    with flask_app.app_context():
        wait_for_database()
        db.create_all()
        apply_idempotent_schema_upgrades()
        seed_reference_catalog()
        logger.info("EquipFlow bootstrap complete.")


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    run_bootstrap()
