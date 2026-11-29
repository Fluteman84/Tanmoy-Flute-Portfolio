/**
 * Environment-specific configuration for the Attendance backend.
 *
 * Notice:
 * - No Spreadsheet ID, private key, or secret is stored here.
 * - Those sensitive settings live inside Google Apps Script Properties.
 */
export function getAttendanceConfig() {
  const apiUrl = String(import.meta.env.VITE_ATTENDANCE_API_URL || "").trim();
  const googleClientId = String(import.meta.env.VITE_GOOGLE_CLIENT_ID || "").trim();

  return {
    apiUrl,
    googleClientId,
    isConfigured: Boolean(apiUrl && googleClientId),
  };
}
