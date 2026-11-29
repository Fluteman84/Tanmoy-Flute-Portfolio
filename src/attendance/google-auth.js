const SESSION_STORAGE_KEY = "tfc_attendance_auth_v1";
const GSI_SCRIPT_SRC = "https://accounts.google.com/gsi/client";
const EXPIRY_BUFFER_MS = 15_000;

let gsiLoadPromise = null;

export function decodeJwtPayload(token) {
  try {
    const parts = String(token || "").split(".");
    if (parts.length !== 3) return null;
    const base64Url = parts[1];
    const base64 = base64Url.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=");
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const json = new TextDecoder().decode(bytes);
    return JSON.parse(json);
  } catch {
    return null;
  }
}

export function isTokenValid(token) {
  if (!token) return false;
  const payload = decodeJwtPayload(token);
  if (!payload || !payload.exp) return false;
  return Number(payload.exp) * 1000 > Date.now() + EXPIRY_BUFFER_MS;
}

export function getTokenProfile(token) {
  const payload = decodeJwtPayload(token);
  if (!payload) return null;
  return {
    email: String(payload.email || ""),
    name: String(payload.name || payload.email || ""),
    picture: String(payload.picture || ""),
    exp: Number(payload.exp || 0),
  };
}

export function readStoredIdToken() {
  try {
    const token = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!token || !isTokenValid(token)) {
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
      return "";
    }
    return token;
  } catch {
    return "";
  }
}

export function storeIdToken(token) {
  try {
    if (token && isTokenValid(token)) {
      window.sessionStorage.setItem(SESSION_STORAGE_KEY, token);
    } else {
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
    }
  } catch {
    // Ignore storage unavailability; in-memory state remains active.
  }
}

export function clearStoredIdToken() {
  try {
    window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage unavailability.
  }
}

export function loadGoogleIdentityScript() {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Google Sign-In requires a browser environment."));
  }
  if (window.google?.accounts?.id) {
    return Promise.resolve(window.google.accounts.id);
  }
  if (gsiLoadPromise) {
    return gsiLoadPromise;
  }

  gsiLoadPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${GSI_SCRIPT_SRC}"]`);
    if (existing) {
      existing.addEventListener("load", () => {
        if (window.google?.accounts?.id) {
          resolve(window.google.accounts.id);
        } else {
          gsiLoadPromise = null;
          reject(new Error("Google Sign-In failed to initialize."));
        }
      });
      existing.addEventListener("error", () => {
        gsiLoadPromise = null;
        reject(new Error("Unable to load Google Sign-In script."));
      });
      return;
    }

    const script = document.createElement("script");
    script.src = GSI_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      if (window.google?.accounts?.id) {
        resolve(window.google.accounts.id);
      } else {
        gsiLoadPromise = null;
        reject(new Error("Google Sign-In SDK loaded without identity client."));
      }
    };
    script.onerror = () => {
      gsiLoadPromise = null;
      reject(new Error("Unable to load Google Sign-In. Check your internet connection."));
    };
    document.head.appendChild(script);
  });

  return gsiLoadPromise;
}

export function signOutGoogle() {
  clearStoredIdToken();
  try {
    window.google?.accounts?.id?.disableAutoSelect();
  } catch {
    // Ignore if GSI SDK is not loaded.
  }
}
