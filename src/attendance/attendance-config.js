/**
 * Environment-specific configuration for the Attendance backend.
 *
 * Notice:
 * - No Spreadsheet ID, private key, or secret is stored here.
 * - Those sensitive settings live inside Google Apps Script Properties.
 */

// Default production endpoint & client ID for Tanmoy Flute Classes
const DEFAULT_API_URL =
  "https://script.google.com/macros/s/AKfycbw1pHmz_RiCx8wCGyr6hyR_2HW8nmarFotm_8Wr2vidrWZmSTAvqtnPZD0OggBWo3Gwxg/exec";
const DEFAULT_GOOGLE_CLIENT_ID =
  "875198903565-ue0e0ebo9hs5u8jjlonh285es2isdc3d.apps.googleusercontent.com";

export function getAttendanceConfig() {
  const apiUrl = String(
    import.meta.env.VITE_ATTENDANCE_API_URL || DEFAULT_API_URL
  ).trim();
  const googleClientId = String(
    import.meta.env.VITE_GOOGLE_CLIENT_ID || DEFAULT_GOOGLE_CLIENT_ID
  ).trim();

  return {
    apiUrl,
    googleClientId,
    isConfigured: Boolean(apiUrl && googleClientId),
  };
}
