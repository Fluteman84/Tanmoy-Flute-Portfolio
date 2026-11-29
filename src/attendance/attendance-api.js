const DEFAULT_TIMEOUT_MS = 15_000;

export class AttendanceApiError extends Error {
  constructor(message, { code = "UNKNOWN_ERROR", status = 500 } = {}) {
    super(message);
    this.name = "AttendanceApiError";
    this.code = code;
    this.status = status;
  }
}

/**
 * Database-agnostic Attendance API client.
 * Speaks in normalized domain models (studentId, currentCycle, slots)
 * so the backend can later migrate from Google Apps Script / Sheets to Supabase
 * without modifying the UI components.
 */
export function createAttendanceApi({
  apiUrl,
  getIdToken,
  fetchImpl = typeof fetch !== "undefined" ? fetch.bind(globalThis) : null,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
  async function request(action, payload = {}) {
    if (!apiUrl) {
      throw new AttendanceApiError(
        "Attendance backend URL is not configured.",
        { code: "NOT_CONFIGURED", status: 500 },
      );
    }
    if (!fetchImpl) {
      throw new AttendanceApiError(
        "Fetch API is unavailable in this environment.",
        { code: "UNSUPPORTED_ENV", status: 500 },
      );
    }

    const idToken = typeof getIdToken === "function" ? getIdToken() : "";
    if (!idToken) {
      throw new AttendanceApiError(
        "Please sign in with your authorized Google account.",
        { code: "UNAUTHORIZED", status: 401 },
      );
    }

    const controller =
      typeof AbortController !== "undefined" ? new AbortController() : null;
    const timerId = controller
      ? setTimeout(() => controller.abort(), timeoutMs)
      : null;

    let response;
    try {
      // text/plain avoids CORS preflight OPTIONS requests, which Google Apps Script rejects.
      response = await fetchImpl(apiUrl, {
        method: "POST",
        headers: {
          "Content-Type": "text/plain;charset=utf-8",
        },
        redirect: "follow",
        body: JSON.stringify({
          action,
          idToken,
          ...payload,
        }),
        signal: controller?.signal,
      });
    } catch (err) {
      if (err && err.name === "AbortError") {
        throw new AttendanceApiError(
          "The server took too long to respond. Please try again.",
          { code: "TIMEOUT", status: 504 },
        );
      }
      throw new AttendanceApiError(
        "Network error while contacting the attendance server.",
        { code: "NETWORK_ERROR", status: 0 },
      );
    } finally {
      if (timerId !== null) clearTimeout(timerId);
    }

    let data;
    try {
      data = await response.json();
    } catch {
      throw new AttendanceApiError(
        "Received an invalid response from the backend. Verify Web App deployment permissions.",
        { code: "INVALID_RESPONSE", status: response.status || 502 },
      );
    }

    if (!response.ok || !data || data.ok !== true) {
      const code = (data && data.code) || (response.status === 401 ? "UNAUTHORIZED" : "BACKEND_ERROR");
      const status = (data && data.status) || response.status || 500;
      const message =
        (data && data.error) ||
        "Unable to complete the attendance request.";
      throw new AttendanceApiError(message, { code, status });
    }

    return data;
  }

  return {
    async listStudents() {
      const data = await request("listStudents");
      return Array.isArray(data.students) ? data.students : [];
    },

    async addStudent(studentName) {
      const data = await request("addStudent", { studentName });
      if (!data.student) {
        throw new AttendanceApiError("Missing student record in server response.", {
          code: "INVALID_RESPONSE",
          status: 502,
        });
      }
      return data.student;
    },

    async markAttendance({ studentId, cycleId, classNumber }) {
      const data = await request("markAttendance", {
        studentId,
        cycleId,
        classNumber,
      });
      if (!data.student) {
        throw new AttendanceApiError("Missing updated student record in server response.", {
          code: "INVALID_RESPONSE",
          status: 502,
        });
      }
      return data.student;
    },

    async renewCycle({ studentId, expectedCycleId }) {
      const data = await request("renewCycle", {
        studentId,
        expectedCycleId,
      });
      if (!data.student) {
        throw new AttendanceApiError("Missing renewed cycle record in server response.", {
          code: "INVALID_RESPONSE",
          status: 502,
        });
      }
      return data.student;
    },

    async getStudentHistory(studentId) {
      const data = await request("getStudentHistory", { studentId });
      return data.history;
    },

    async deleteStudent(studentId) {
      const data = await request("deleteStudent", { studentId });
      if (!data.deleted) {
        throw new AttendanceApiError("Missing deletion confirmation in server response.", {
          code: "INVALID_RESPONSE",
          status: 502,
        });
      }
      return data.deleted;
    },
  };
}
