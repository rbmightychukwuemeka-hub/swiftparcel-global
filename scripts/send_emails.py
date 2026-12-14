#!/usr/bin/env python3
"""Send one Resend email for each unsent shipment status."""

import html
import json
import logging
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

from google.cloud import firestore
from google.api_core.exceptions import GoogleAPICallError
from google.oauth2 import service_account

TRACKING_BASE_URL = "https://swiftparcelglobal.online/track.html?id="
WHATSAPP_URL = "https://wa.me/PUT_MY_USA_WHATSAPP_NUMBER_HERE"
FROM_ADDRESS = "SwiftParcel Global <noreply@swiftparcelglobal.online>"
RESEND_URL = "https://api.resend.com/emails"

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")


def send_email(api_key: str, shipment: dict) -> None:
    tracking_id = shipment["trackingId"]
    status = shipment["status"]
    location = shipment.get("currentLocation") or "Location update pending"
    tracking_url = TRACKING_BASE_URL + urllib.parse.quote(tracking_id, safe="")
    subject = f"Your parcel {tracking_id} is now {status}"
    text = (
        f"Your parcel status has been updated.\n\n"
        f"Tracking ID: {tracking_id}\n"
        f"Status: {status}\n"
        f"Location: {location}\n\n"
        f"Track your parcel: {tracking_url}\n"
        f"WhatsApp support: {WHATSAPP_URL}\n"
    )
    safe_tracking_id = html.escape(tracking_id)
    safe_status = html.escape(status)
    safe_location = html.escape(location)
    body = {
        "from": FROM_ADDRESS,
        "to": [shipment["receiverEmail"]],
        "subject": subject,
        "text": text,
        "html": (
            "<p>Your parcel status has been updated.</p>"
            f"<p><strong>Tracking ID:</strong> {safe_tracking_id}<br>"
            f"<strong>Status:</strong> {safe_status}<br>"
            f"<strong>Location:</strong> {safe_location}</p>"
            f'<p><a href="{html.escape(tracking_url, quote=True)}">Track your parcel</a></p>'
            f'<p><a href="{html.escape(WHATSAPP_URL, quote=True)}">WhatsApp support</a></p>'
        ),
    }
    request = urllib.request.Request(
        RESEND_URL,
        data=json.dumps(body).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            if not 200 <= response.status < 300:
                raise RuntimeError(f"Resend returned HTTP {response.status}")
    except urllib.error.HTTPError as error:
        detail = error.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"Resend returned HTTP {error.code}: {detail}") from error
    logging.info("Email sent for %s (%s)", tracking_id, status)


def main() -> int:
    raw_service_account = os.environ.get("FIREBASE_SERVICE_ACCOUNT")
    resend_api_key = os.environ.get("RESEND_API_KEY")
    if not raw_service_account or not resend_api_key:
        logging.error("FIREBASE_SERVICE_ACCOUNT and RESEND_API_KEY must be configured.")
        return 2
    try:
        service_account_info = json.loads(raw_service_account)
        credentials = service_account.Credentials.from_service_account_info(
            service_account_info,
            scopes=["https://www.googleapis.com/auth/datastore"],
        )
    except (json.JSONDecodeError, ValueError, KeyError) as error:
        logging.error("FIREBASE_SERVICE_ACCOUNT is not valid service-account JSON: %s", error)
        return 2

    database = firestore.Client(
        project=service_account_info.get("project_id"),
        credentials=credentials,
    )
    sent_count = 0
    failed_count = 0
    for snapshot in database.collection("shipments").stream():
        shipment = snapshot.to_dict() or {}
        tracking_id = shipment.get("trackingId") or snapshot.id
        status = shipment.get("status")
        private_ref = database.collection("shipment_private").document(snapshot.id)
        private_snapshot = private_ref.get()
        if not private_snapshot.exists:
            failed_count += 1
            logging.error("Private shipment details are missing for %s.", tracking_id)
            continue
        private_shipment = private_snapshot.to_dict() or {}
        receiver_email = private_shipment.get("receiverEmail")
        if not status or not receiver_email or status == private_shipment.get("emailSentForStatus"):
            continue
        shipment.update(private_shipment)
        shipment["trackingId"] = tracking_id
        try:
            send_email(resend_api_key, shipment)
        except (urllib.error.URLError, RuntimeError, KeyError) as error:
            failed_count += 1
            logging.error("Could not send status email for %s: %s", tracking_id, error)
            continue
        try:
            private_ref.update(
                {"emailSentForStatus": status}
            )
        except GoogleAPICallError:
            failed_count += 1
            logging.exception(
                "Email sent for %s, but Firestore could not record the sent status; "
                "the next run may send it again.",
                tracking_id,
            )
            continue
        sent_count += 1

    logging.info("Finished: %d email(s) sent, %d shipment(s) failed.", sent_count, failed_count)
    return 1 if failed_count else 0


if __name__ == "__main__":
    sys.exit(main())
