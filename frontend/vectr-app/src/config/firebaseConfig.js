import { initializeApp } from 'firebase/app';
import { getAuth, inMemoryPersistence, setPersistence, signOut, GoogleAuthProvider, GithubAuthProvider } from 'firebase/auth';

const firebaseConfig = {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY || "",
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || "vectropensource.firebaseapp.com",
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || "vectropensource",
    appId: import.meta.env.VITE_FIREBASE_APP_ID || "1:4433724287:web:9bdcf19c7a1f479b9d504a"
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
// Let the SDK locate an existing persisted user, then migrate it out of storage.
export const oauthReady = setPersistence(auth, inMemoryPersistence);
oauthReady.catch(() => {}); // OAuth entry points report initialization failures.

export async function clearOAuthSession() {
    try {
        await oauthReady;
    } finally {
        await signOut(auth);
    }
}

export const googleProvider = new GoogleAuthProvider();
export const githubProvider = new GithubAuthProvider();
export default app;
