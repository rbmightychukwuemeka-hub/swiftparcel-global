import { auth, db } from "./firebase-config.js";
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import {
  collection,
  doc,
  getDocs,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  writeBatch
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";

const STATUS_OPTIONS = [
  "Order Received",
  "Package Picked Up",
  "In Transit",
  "Arrived at Sorting Facility",
  "Customs Clearance",
  "Out for Delivery",
  "Delivered",
  "Delivery Failed",
  "On Hold"
];
const ADMIN_EMAIL = "admin@swiftparcel.com";
const loginPanel = document.querySelector("#login-panel");
const loginForm = document.querySelector("#login-form");
const loginMessage = document.querySelector("#login-message");
const dashboard = document.querySelector("#admin-dashboard");
const createForm = document.querySelector("#shipment-form");
const createMessage = document.querySelector("#create-message");
const shipmentsList = document.querySelector("#shipments-list");
const statusSelect = createForm.elements.status;

function setBusy(button, busy) {
  button.disabled = busy;
  button.classList.toggle("is-loading", busy);
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function timestampToDate(value) {
  if (!value) return null;
  const date = value.toDate ? value.toDate() : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatDate(value) {
  const date = timestampToDate(value);
  return date ? new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" }).format(date) : "Not available";
}

function populateStatusOptions(select, selectedValue = "") {
  select.replaceChildren(...STATUS_OPTIONS.map((status) => {
    const option = document.createElement("option");
    option.value = status;
    option.textContent = status;
    option.selected = status === selectedValue;
    return option;
  }));
}

populateStatusOptions(statusSelect);

function displayAdmin(user) {
  loginPanel.hidden = Boolean(user);
  dashboard.hidden = !user;
  if (user) {
    document.querySelector("#admin-welcome").textContent = `Signed in as ${user.email || "administrator"}`;
  }
}

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    displayAdmin(null);
    return;
  }
  try {
    const token = await user.getIdTokenResult(true);
    if (token.claims.admin !== true && user.email?.toLowerCase() !== ADMIN_EMAIL) {
      await signOut(auth);
      displayAdmin(null);
      loginMessage.textContent = "This account is not authorized as a shipment administrator.";
      return;
    }
    loginMessage.textContent = "";
    displayAdmin(user);
    await loadShipments();
  } catch (error) {
    console.error("Admin access check failed:", error);
    loginMessage.textContent = "Unable to verify administrator access. Please try again.";
    await signOut(auth);
    displayAdmin(null);
  }
});

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  loginMessage.textContent = "";
  if (!loginForm.reportValidity()) return;
  const button = loginForm.querySelector('button[type="submit"]');
  setBusy(button, true);
  try {
    await signInWithEmailAndPassword(auth, loginForm.elements.email.value.trim(), loginForm.elements.password.value);
  } catch (error) {
    console.error("Admin sign-in failed:", error);
    loginMessage.textContent = error.code === "auth/invalid-credential"
      ? "The email or password is incorrect."
      : "Sign-in failed. Check your details and try again.";
  } finally {
    setBusy(button, false);
  }
});

document.querySelector("#sign-out").addEventListener("click", async () => {
  try {
    await signOut(auth);
  } catch (error) {
    console.error("Sign-out failed:", error);
    alert("Could not sign out. Please try again.");
  }
});

function makeTrackingId() {
  const digits = new Uint32Array(1);
  crypto.getRandomValues(digits);
  return `SPG${String(digits[0] % 1000000).padStart(6, "0")}`;
}

createForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  createMessage.textContent = "";
  if (!createForm.reportValidity()) return;
  const values = Object.fromEntries(new FormData(createForm).entries());
  values.senderName = values.senderName.trim();
  values.senderCountry = values.senderCountry.trim();
  values.receiverName = values.receiverName.trim();
  values.receiverCountry = values.receiverCountry.trim();
  values.receiverEmail = values.receiverEmail.trim();
  values.receiverPhone = values.receiverPhone.trim();
  values.packageDescription = values.packageDescription.trim();
  values.currentLocation = values.currentLocation.trim();
  values.note = values.note.trim();
  if (new Date(`${values.estimatedDelivery}T00:00:00`) < new Date(new Date().toDateString())) {
    createMessage.textContent = "Estimated delivery must be today or a future date.";
    return;
  }

  const button = createForm.querySelector('button[type="submit"]');
  setBusy(button, true);
  try {
    let createdId = "";
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const trackingId = makeTrackingId();
      const shipmentRef = doc(db, "shipments", trackingId);
      const privateRef = doc(db, "shipment_private", trackingId);
      try {
        await runTransaction(db, async (transaction) => {
          const [existing, existingPrivate] = await Promise.all([
            transaction.get(shipmentRef),
            transaction.get(privateRef)
          ]);
          if (existing.exists() || existingPrivate.exists()) throw new Error("TRACKING_ID_COLLISION");
          transaction.set(shipmentRef, {
            trackingId,
            senderCountry: values.senderCountry,
            receiverCountry: values.receiverCountry,
            status: values.status,
            currentLocation: values.currentLocation,
            estimatedDelivery: values.estimatedDelivery,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            history: [{
              status: values.status,
              location: values.currentLocation,
              note: values.note || "Shipment created",
              timestamp: new Date()
            }]
          });
          transaction.set(privateRef, {
            senderName: values.senderName,
            receiverName: values.receiverName,
            receiverEmail: values.receiverEmail,
            receiverPhone: values.receiverPhone,
            packageDescription: values.packageDescription,
            emailSentForStatus: ""
          });
        });
        createdId = trackingId;
        break;
      } catch (error) {
        if (error.message !== "TRACKING_ID_COLLISION") throw error;
      }
    }
    if (!createdId) throw new Error("Could not generate an available tracking ID. Please try again.");
    createForm.reset();
    populateStatusOptions(statusSelect);
    createMessage.textContent = `Shipment ${createdId} created successfully.`;
    await loadShipments();
  } catch (error) {
    console.error("Shipment creation failed:", error);
    createMessage.textContent = error.message.includes("available tracking ID")
      ? error.message
      : "Shipment could not be created. Check your connection and permissions, then try again.";
  } finally {
    setBusy(button, false);
  }
});

async function loadShipments() {
  shipmentsList.innerHTML = '<div class="loading-card"><span class="spinner spinner-large" aria-hidden="true"></span><p>Loading shipments…</p></div>';
  try {
    const shipmentsQuery = query(collection(db, "shipments"), orderBy("createdAt", "desc"));
    const [snapshot, privateSnapshot] = await Promise.all([
      getDocs(shipmentsQuery),
      getDocs(collection(db, "shipment_private"))
    ]);
    if (snapshot.empty) {
      shipmentsList.innerHTML = '<div class="empty-state"><span class="service-icon icon-cyan"><svg viewBox="0 0 24 24" fill="none" role="img" aria-label="No shipments"><path d="m3.5 7.5 8.5-4 8.5 4v9l-8.5 4-8.5-4v-9Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="m3.8 7.7 8.2 4 8.2-4M12 11.8v8.4" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg></span><h3>No shipments yet</h3><p>Create a shipment above to get started.</p></div>';
      return;
    }
    const privateById = new Map(privateSnapshot.docs.map((entry) => [entry.id, entry.data()]));
    const records = snapshot.docs.map((shipmentDoc) => {
      const privateShipment = privateById.get(shipmentDoc.id);
      if (!privateShipment) throw new Error(`Private details are missing for ${shipmentDoc.id}.`);
      return createShipmentCard(shipmentDoc.id, shipmentDoc.data(), privateShipment);
    });
    shipmentsList.replaceChildren(...records);
  } catch (error) {
    console.error("Shipment list failed:", error);
    shipmentsList.innerHTML = `<div class="notice-card error-card"><div><h3>Could not load shipments</h3><p>${escapeHtml(error.message || "Confirm the account has admin access and the Firestore rules are published, then refresh.")}</p></div></div>`;
  }
}

function createShipmentCard(id, shipment, privateShipment) {
  const card = document.createElement("article");
  card.className = "shipment-admin-card";
  const title = document.createElement("div");
  title.className = "shipment-admin-summary";
  title.innerHTML = `<div><span class="route-label">TRACKING ID</span><h3>${escapeHtml(id)}</h3></div><span class="status-pill">${escapeHtml(shipment.status || "Unknown")}</span>`;
  const summary = document.createElement("p");
  summary.className = "admin-shipment-route";
  summary.textContent = `${shipment.senderCountry || "Unknown"} → ${shipment.receiverCountry || "Unknown"} · Delivery ${formatDate(shipment.estimatedDelivery)}`;
  const details = document.createElement("p");
  details.className = "admin-shipment-recipient";
  details.textContent = `${privateShipment.receiverName || "Recipient"} · ${privateShipment.receiverEmail || "No email"} · ${privateShipment.receiverPhone || "No phone"}`;
  const packageDetails = document.createElement("p");
  packageDetails.className = "admin-shipment-recipient";
  packageDetails.textContent = `Package: ${privateShipment.packageDescription || "Not provided"}`;
  const updateForm = document.createElement("form");
  updateForm.className = "admin-form shipment-update-form";
  updateForm.innerHTML = `
    <div class="form-grid">
      <label>Status<select name="status" required></select></label>
      <label>Current location<input name="location" type="text" required maxlength="120"></label>
      <label class="full-field">Update note<input name="note" type="text" maxlength="200" placeholder="Optional note for this milestone"></label>
    </div>
    <div class="shipment-actions"><button class="button button-navy" type="submit"><span class="button-label">Save update</span><span class="spinner button-spinner" aria-hidden="true"></span><span class="sr-only"> for ${escapeHtml(id)}</span></button><button class="button button-danger" type="button">Delete</button><span class="form-message" role="status"></span></div>`;
  populateStatusOptions(updateForm.elements.status, shipment.status);
  updateForm.elements.location.value = shipment.currentLocation || "";
  updateForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!updateForm.reportValidity()) return;
    const nextStatus = updateForm.elements.status.value;
    const nextLocation = updateForm.elements.location.value.trim();
    const note = updateForm.elements.note.value.trim();
    if (nextStatus === shipment.status && nextLocation === shipment.currentLocation) {
      updateForm.querySelector(".form-message").textContent = "Change the status or location before saving.";
      return;
    }
    const message = updateForm.querySelector(".form-message");
    const saveButton = updateForm.querySelector('button[type="submit"]');
    setBusy(saveButton, true);
    try {
      const shipmentRef = doc(db, "shipments", id);
      await runTransaction(db, async (transaction) => {
        const freshSnapshot = await transaction.get(shipmentRef);
        if (!freshSnapshot.exists()) throw new Error("Shipment no longer exists.");
        const freshShipment = freshSnapshot.data();
        transaction.update(shipmentRef, {
          status: nextStatus,
          currentLocation: nextLocation,
          updatedAt: serverTimestamp(),
          history: [...(Array.isArray(freshShipment.history) ? freshShipment.history : []), {
            status: nextStatus,
            location: nextLocation,
            note: note || "Shipment status updated",
            timestamp: new Date()
          }]
        });
      });
      await loadShipments();
    } catch (error) {
      console.error(`Shipment update failed for ${id}:`, error);
      message.textContent = "Update failed. Please try again.";
      setBusy(saveButton, false);
    }
  });
  updateForm.querySelector(".button-danger").addEventListener("click", async (event) => {
    if (!confirm(`Delete shipment ${id}? This cannot be undone.`)) return;
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, "shipments", id));
      batch.delete(doc(db, "shipment_private", id));
      await batch.commit();
      await loadShipments();
    } catch (error) {
      console.error(`Shipment deletion failed for ${id}:`, error);
      button.disabled = false;
      updateForm.querySelector(".form-message").textContent = "Delete failed. Please try again.";
    }
  });
  card.append(title, summary, details, packageDetails, updateForm);
  return card;
}

document.querySelector("#refresh-shipments").addEventListener("click", () => void loadShipments());
