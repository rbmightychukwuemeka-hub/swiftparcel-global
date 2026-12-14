import { db } from "./firebase-config.js";
import {
  doc,
  getDoc
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";

const form = document.querySelector("#track-form");
const input = document.querySelector("#track-id");
const error = document.querySelector("#search-error");
const result = document.querySelector("#tracking-result");
const submitButton = form.querySelector('button[type="submit"]');
const trackingPattern = /^SPG\d{6}$/;

function setLoading(loading) {
  submitButton.disabled = loading;
  submitButton.classList.toggle("is-loading", loading);
  input.disabled = loading;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function formatDate(value, options = { year: "numeric", month: "long", day: "numeric" }) {
  if (!value) return "Not available";
  const date = value.toDate ? value.toDate() : new Date(value);
  return Number.isNaN(date.getTime()) ? "Not available" : new Intl.DateTimeFormat(undefined, options).format(date);
}

function showNotFound() {
  result.innerHTML = '<div class="notice-card not-found"><span class="notice-icon"><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.7"/><path d="M9.7 9a2.4 2.4 0 1 1 4.2 1.6c-1.1 1.1-1.9 1.4-1.9 3" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="12" cy="17" r=".9" fill="currentColor"/></svg></span><div><h2>Tracking ID not found</h2><p>Check the number and try again. Tracking IDs start with SPG followed by 6 digits.</p></div></div>';
}

function renderShipment(shipment, trackingId) {
  const history = Array.isArray(shipment.history) ? [...shipment.history] : [];
  history.sort((a, b) => {
    const aTime = a.timestamp?.toMillis ? a.timestamp.toMillis() : new Date(a.timestamp || 0).getTime();
    const bTime = b.timestamp?.toMillis ? b.timestamp.toMillis() : new Date(b.timestamp || 0).getTime();
    return bTime - aTime;
  });
  const timeline = history.length
    ? history.map((entry, index) => {
      const timestamp = entry.timestamp?.toDate ? entry.timestamp.toDate() : new Date(entry.timestamp || "");
      const validTime = !Number.isNaN(timestamp.getTime());
      const date = validTime ? formatDate(timestamp) : "Time pending";
      const time = validTime ? formatDate(timestamp, { hour: "numeric", minute: "2-digit", timeZoneName: "short" }) : "";
      return `<li class="timeline-item ${index === 0 ? "timeline-current" : ""}"><span class="timeline-marker" aria-hidden="true"></span><div class="timeline-content"><div class="timeline-title-row"><h3>${escapeHtml(entry.status || "Shipment update")}</h3><span>${escapeHtml(date)}${time ? ` · ${escapeHtml(time)}` : ""}</span></div><p>${escapeHtml(entry.location || "Location unavailable")}</p>${entry.note ? `<p class="timeline-note">${escapeHtml(entry.note)}</p>` : ""}</div></li>`;
    }).join("")
    : '<li class="timeline-item"><span class="timeline-marker" aria-hidden="true"></span><div class="timeline-content"><h3>Shipment created</h3><p>Shipment history is not available yet.</p></div></li>';

  result.innerHTML = `
    <article class="shipment-card">
      <div class="shipment-card-heading"><div><p class="eyebrow eyebrow-dark">TRACKING NUMBER</p><h2>${escapeHtml(trackingId)}</h2></div><span class="status-pill result-status">${escapeHtml(shipment.status || "Status unavailable")}</span></div>
      <div class="shipment-route">
        <div class="route-stop"><span class="route-label">SENDER</span><strong>${escapeHtml(shipment.senderCountry || "Not available")}</strong></div>
        <span class="route-arrow">→</span>
        <div class="route-stop"><span class="route-label">RECIPIENT</span><strong>${escapeHtml(shipment.receiverCountry || "Not available")}</strong></div>
      </div>
      <div class="shipment-details"><div><span class="route-label">CURRENT LOCATION</span><strong>${escapeHtml(shipment.currentLocation || "Not available")}</strong></div><div><span class="route-label">ESTIMATED DELIVERY</span><strong>${escapeHtml(formatDate(shipment.estimatedDelivery))}</strong></div></div>
      <div class="timeline-heading"><p class="eyebrow eyebrow-dark">SHIPMENT JOURNEY</p><h2>Tracking history</h2></div>
      <ol class="timeline">${timeline}</ol>
    </article>`;
}

async function lookup(rawId, updateUrl = true) {
  const trackingId = rawId.trim().toUpperCase();
  error.textContent = "";
  result.replaceChildren();
  if (!trackingPattern.test(trackingId)) {
    error.textContent = "Enter a valid tracking number in the format SPG123456.";
    input.focus();
    return;
  }
  if (updateUrl) history.replaceState(null, "", `track.html?id=${encodeURIComponent(trackingId)}`);
  setLoading(true);
  result.innerHTML = '<div class="loading-card"><span class="spinner spinner-large" aria-hidden="true"></span><p>Looking up your shipment…</p></div>';
  try {
    const shipmentSnapshot = await getDoc(doc(db, "shipments", trackingId));
    if (!shipmentSnapshot.exists()) {
      showNotFound();
      return;
    }
    renderShipment(shipmentSnapshot.data(), trackingId);
  } catch (requestError) {
    console.error("Shipment lookup failed:", requestError);
    result.innerHTML = '<div class="notice-card error-card"><span class="notice-icon"><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3 22 20H2L12 3Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M12 9v5m0 3h.01" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></span><div><h2>We couldn’t load this shipment</h2><p>Please try again in a moment. If the problem continues, contact <a href="mailto:support@swiftparcelglobal.online">support@swiftparcelglobal.online</a>.</p></div></div>';
  } finally {
    setLoading(false);
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  void lookup(input.value);
});

const initialId = new URLSearchParams(location.search).get("id");
if (initialId) {
  input.value = initialId;
  void lookup(initialId, false);
}
