# SwiftParcel Global

A mobile-first, static parcel tracking website for GitHub Pages. The pages use Firebase Authentication and Cloud Firestore directly; shipment-status email is sent by a scheduled GitHub Actions workflow through Resend.

## What is included

- `index.html` — public landing page and tracking search
- `track.html` — public lookup for one exact tracking document ID
- `admin.html` — administrator sign-in, shipment creation, updates, listing, and deletion
- `firebase-config.js` — browser Firebase settings (replace the example values)
- `firestore.rules` — public single-document tracking reads; admin-only shipment listing and private-data access
- `.github/workflows/email-bot.yml` and `scripts/send_emails.py` — scheduled email bot

## 1. Create a Firebase project

1. Open [Firebase Console](https://console.firebase.google.com/) and create a project.
2. In **Build → Firestore Database**, create a database. Choose a location appropriate for your users.
3. In **Build → Authentication → Sign-in method**, enable **Email/Password**.
4. In **Project settings → General → Your apps**, add a Web app. Copy its Firebase configuration.
5. In **Authentication → Settings → Authorized domains**, add `swiftparcelglobal.online` after the domain is connected.

## 2. Add the Firebase web config and Firestore rules

1. Replace the example values in `firebase-config.js` with the Web app config from Firebase Console. These browser config values identify the Firebase project; they are not service-account credentials or API secrets.
2. In **Firestore Database → Rules**, paste the contents of `firestore.rules` and publish them. Alternatively, deploy the same rules using the Firebase CLI.
3. The rules allow the public to fetch a single, non-sensitive tracking document by its document ID, but prevent public collection listing and all public writes. Recipient contacts and package descriptions are in the `shipment_private` collection and are admin-only. Admin access requires Firebase Authentication and either the `admin: true` custom claim or the exact allowlisted email `admin@swiftparcel.com`.

### Administrator access

1. Create your admin account in **Authentication → Users → Add user**.
2. The signed-in `admin@swiftparcel.com` account is allowlisted in both `admin.js` and `firestore.rules`, so no custom claim is needed for it. To authorize another account, grant its UID the `admin: true` custom claim with the Firebase Admin SDK. Run this one-time command on a trusted computer with Node.js. Do not put an Admin SDK service-account key in this website or commit it to Git:

   ```sh
   npm install firebase-admin
   export GOOGLE_APPLICATION_CREDENTIALS="/absolute/path/to/your-service-account.json"
   node --input-type=module -e 'import { initializeApp, applicationDefault } from "firebase-admin/app"; import { getAuth } from "firebase-admin/auth"; initializeApp({ credential: applicationDefault() }); const uid = process.argv[1]; if (!uid) throw new Error("Pass the admin user UID"); await getAuth().setCustomUserClaims(uid, { admin: true }); console.log(`Admin claim set for ${uid}`);' YOUR_ADMIN_USER_UID
   ```

3. After publishing the Firestore rules, sign in on `admin.html` with the allowlisted account. For accounts authorized by custom claim, sign out and sign in again so the refreshed ID token contains the claim. Any other authenticated account is rejected by both the page and Firestore rules.

## 3. Publish the site with GitHub Pages

1. Push the repository to GitHub. In **Settings → Pages**, choose **Deploy from a branch**, select `main` and the `/ (root)` folder, then save.
2. Wait for the Pages deployment to finish. The site is plain HTML, CSS, and JavaScript; there is no build step.
3. In the Pages settings, enter `swiftparcelglobal.online` as the custom domain and enable **Enforce HTTPS** after DNS verification.
4. At your domain's DNS provider, add the records GitHub Pages currently lists for your domain. For an apex domain this is usually four `A` records pointing to GitHub Pages IPs; add the `www` `CNAME` if you want that hostname too. DNS values can change, so use the values shown in GitHub's Pages documentation and wait for DNS to propagate.
5. In Firebase Authentication's **Authorized domains**, add the exact hostnames used by the site.

## 4. Configure the email bot

1. Verify `swiftparcelglobal.online` as a sending domain in [Resend](https://resend.com/domains) and ensure `noreply@swiftparcelglobal.online` is allowed to send.
2. In **GitHub → Settings → Secrets and variables → Actions**, add:
   - `RESEND_API_KEY` — your Resend API key.
   - `FIREBASE_SERVICE_ACCOUNT` — the complete JSON contents of a dedicated Firebase service-account key. Create the account/key in Google Cloud IAM, grant only the Firestore access needed by this email job, and keep the JSON private. Never commit it.
3. The workflow runs every 15 minutes and can also be started in **Actions → Send shipment status emails → Run workflow**. GitHub scheduled runs may be delayed during busy periods.
4. Replace `PUT_MY_USA_WHATSAPP_NUMBER_HERE` in the website files and `scripts/send_emails.py` with your WhatsApp number in international digits-only format (no `+`, spaces, or punctuation).

The email worker scans public tracking documents and checks the corresponding private document. It sends only when the status differs from the private document's `emailSentForStatus` and `receiverEmail` is present. It updates that private field only after Resend accepts the message. As with any email API, a failure between successful send and the Firestore write can result in a retry on the next run.

## 5. Try a shipment

Create a shipment in `admin.html` after setting up the admin claim. The generated document ID is also the tracking number, and the admin form creates matching public and private documents. To test the public page, create a shipment with ID `SPG123456` in `admin.html`, then open:

`https://swiftparcelglobal.online/track.html?id=SPG123456`

The public tracker does not include demo data; the tracking ID must exist in the Firestore `shipments` collection.

## Firestore document shape

Both collections use the tracking ID as document ID, for example `SPG847291`.

Public tracking collection: `shipments`. Only fields needed for tracking belong here, because anyone with the exact ID can read this document:

```text
trackingId: string
senderCountry: string
receiverCountry: string
status: string
currentLocation: string
estimatedDelivery: "YYYY-MM-DD"
createdAt: Firestore timestamp
updatedAt: Firestore timestamp
history: [{ status, location, note, timestamp }]
```

Admin-only collection: `shipment_private`. Do not copy these fields into `shipments`:

```text
senderName: string
receiverName: string
receiverEmail: string
receiverPhone: string
packageDescription: string
emailSentForStatus: string
```

The admin page creates, updates, and deletes the related documents together. If adding a shipment manually, create both documents with the same tracking ID.

Status values: Order Received, Package Picked Up, In Transit, Arrived at Sorting Facility, Customs Clearance, Out for Delivery, Delivered, Delivery Failed, On Hold.
