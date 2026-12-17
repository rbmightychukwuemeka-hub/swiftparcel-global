// Firebase project settings are public browser configuration, not API secrets.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyDH2hk06v-OzUwBFbisYHfne-Cdc0uUuos",
  authDomain: "swiftparcelglobal-8bba7.firebaseapp.com",
  projectId: "swiftparcelglobal-8bba7",
  storageBucket: "swiftparcelglobal-8bba7.firebasestorage.app",
  messagingSenderId: "693364803400",
  appId: "1:693364803400:web:59e23656e527df021bd57d",
  measurementId: "G-WWDRLVRTZJ"
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
