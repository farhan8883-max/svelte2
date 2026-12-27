// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAnalytics } from "firebase/analytics";
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
  apiKey: "AIzaSyCINNs9KrtChZL0-vrEV-LsgkOl06K6X3Y",
  authDomain: "chat-real-time-e0b3a.firebaseapp.com",
  projectId: "chat-real-time-e0b3a",
  storageBucket: "chat-real-time-e0b3a.firebasestorage.app",
  messagingSenderId: "364016782788",
  appId: "1:364016782788:web:e2c5e6ebb3099a20436891",
  measurementId: "G-YXVRZ4BL3V"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const analytics = getAnalytics(app);