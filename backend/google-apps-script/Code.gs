/**
 * Tanmoy Flute Classes — Attendance System Backend (Google Apps Script)
 *
 * Database: Private Google Spreadsheet with 3 sheets:
 *   1. Students          (student_id, student_name, created_at, active_status)
 *   2. AttendanceCycles  (cycle_id, student_id, cycle_number, started_at, completed_at, cycle_status)
 *   3. AttendanceRecords (record_id, cycle_id, student_id, class_number, attended, marked_at)
 *
 * Required Script Properties (Project Settings -> Script Properties):
 *   - SPREADSHEET_ID   : ID of your private Google Spreadsheet
 *   - AUTHORIZED_EMAIL : Your Google account email allowed to read/write attendance
 *   - GOOGLE_CLIENT_ID : OAuth 2.0 Web Client ID used by the frontend Google Sign-In
 */

const SHEET_SCHEMAS = {
  Students: ["student_id", "student_name", "created_at", "active_status"],
  AttendanceCycles: [
    "cycle_id",
    "student_id",
    "cycle_number",
    "started_at",
    "completed_at",
    "cycle_status",
  ],
  AttendanceRecords: [
    "record_id",
    "cycle_id",
    "student_id",
    "class_number",
    "attended",
    "marked_at",
  ],
};

const TOTAL_CLASSES_PER_CYCLE = 4;
const CYCLE_STATUS_ACTIVE = "ACTIVE";
const CYCLE_STATUS_COMPLETED = "COMPLETED";
const CYCLE_STATUS_INACTIVE = "INACTIVE";
const LOCK_TIMEOUT_MS = 15000;

/**
 * Safe health-check endpoint. Never exposes spreadsheet contents or credentials.
 */
function doGet() {
  return jsonResponse_({
    ok: true,
    service: "tanmoy-flute-attendance",
    authRequired: true,
    message: "Use authenticated POST requests to access attendance endpoints.",
  });
}

/**
 * Primary JSON API entrypoint.
 * Uses text/plain POST payloads from the browser to avoid CORS preflight failures
 * in Google Apps Script while enforcing strict Google ID Token verification.
 */
function doPost(e) {
  try {
    const request = parseRequestBody_(e);
    const config = getConfig_();
    const authUser = verifyTeacherAuth_(request.idToken, config);
    const action = String(request.action || "").trim();

    switch (action) {
      case "listStudents":
        return jsonResponse_({
          ok: true,
          teacherEmail: authUser.email,
          students: listActiveStudents_(config.spreadsheetId),
        });

      case "addStudent":
        return jsonResponse_({
          ok: true,
          student: addStudent_(config.spreadsheetId, request.studentName),
        });

      case "markAttendance":
        return jsonResponse_({
          ok: true,
          student: markAttendance_(
            config.spreadsheetId,
            request.studentId,
            request.cycleId,
            request.classNumber,
          ),
        });

      case "renewCycle":
        return jsonResponse_({
          ok: true,
          student: renewCycle_(
            config.spreadsheetId,
            request.studentId,
            request.expectedCycleId,
          ),
        });

      case "getStudentHistory":
        return jsonResponse_({
          ok: true,
          history: getStudentHistory_(config.spreadsheetId, request.studentId),
        });

      case "deleteStudent":
        return jsonResponse_({
          ok: true,
          deleted: deleteStudent_(config.spreadsheetId, request.studentId),
        });

      default:
        throw apiError_(400, "UNKNOWN_ACTION", "Unsupported API action.");
    }
  } catch (err) {
    return handleError_(err);
  }
}

/**
 * One-time setup helper. Run this manually inside the Apps Script editor
 * to initialize all required sheets and header columns in the configured spreadsheet.
 */
function setupDatabase() {
  const props = PropertiesService.getScriptProperties();
  const spreadsheetId = String(props.getProperty("SPREADSHEET_ID") || "").trim();
  if (!spreadsheetId) {
    throw new Error(
      "Missing Script Property SPREADSHEET_ID. Add it in Project Settings -> Script Properties first.",
    );
  }

  const ss = SpreadsheetApp.openById(spreadsheetId);
  Object.keys(SHEET_SCHEMAS).forEach(function (sheetName) {
    const expectedHeaders = SHEET_SCHEMAS[sheetName];
    let sheet = ss.getSheetByName(sheetName);
    if (!sheet) {
      sheet = ss.insertSheet(sheetName);
    }

    const lastRow = sheet.getLastRow();
    if (lastRow === 0) {
      sheet.appendRow(expectedHeaders);
    } else {
      const existingHeaders = sheet
        .getRange(1, 1, 1, expectedHeaders.length)
        .getValues()[0]
        .map(function (h) {
          return String(h || "").trim();
        });
      const headersMatch = expectedHeaders.every(function (col, idx) {
        return existingHeaders[idx] === col;
      });
      if (!headersMatch) {
        throw new Error(
          "Sheet '" +
            sheetName +
            "' has unexpected header columns. Expected: " +
            expectedHeaders.join(", "),
        );
      }
    }

    sheet.setFrozenRows(1);
    sheet
      .getRange(1, 1, 1, expectedHeaders.length)
      .setFontWeight("bold");
  });

  return "Database setup verified for Students, AttendanceCycles, and AttendanceRecords.";
}

/* ==========================================================================
   Configuration & Authentication
   ========================================================================== */

function getConfig_() {
  const props = PropertiesService.getScriptProperties();
  const spreadsheetId = String(props.getProperty("SPREADSHEET_ID") || "").trim();
  const authorizedEmail = String(props.getProperty("AUTHORIZED_EMAIL") || "")
    .trim()
    .toLowerCase();
  const googleClientId = String(props.getProperty("GOOGLE_CLIENT_ID") || "").trim();

  if (!spreadsheetId || !authorizedEmail || !googleClientId) {
    throw apiError_(
      500,
      "BACKEND_MISCONFIGURED",
      "Backend Script Properties (SPREADSHEET_ID, AUTHORIZED_EMAIL, GOOGLE_CLIENT_ID) are incomplete.",
    );
  }

  return {
    spreadsheetId: spreadsheetId,
    authorizedEmail: authorizedEmail,
    googleClientId: googleClientId,
  };
}

function verifyTeacherAuth_(idToken, config) {
  const token = String(idToken || "").trim();
  if (!token) {
    throw apiError_(401, "UNAUTHORIZED", "Sign in with your authorized Google account.");
  }

  const verifyUrl =
    "https://oauth2.googleapis.com/tokeninfo?id_token=" + encodeURIComponent(token);
  const response = UrlFetchApp.fetch(verifyUrl, { muteHttpExceptions: true });
  if (response.getResponseCode() !== 200) {
    throw apiError_(
      401,
      "UNAUTHORIZED",
      "Your Google sign-in session is invalid or has expired. Please sign in again.",
    );
  }

  let tokenInfo;
  try {
    tokenInfo = JSON.parse(response.getContentText());
  } catch (e) {
    throw apiError_(401, "UNAUTHORIZED", "Unable to verify Google identity token.");
  }

  const validIssuer =
    tokenInfo.iss === "https://accounts.google.com" ||
    tokenInfo.iss === "accounts.google.com";
  if (!validIssuer) {
    throw apiError_(401, "UNAUTHORIZED", "Invalid token issuer.");
  }

  if (String(tokenInfo.aud || "").trim() !== config.googleClientId) {
    throw apiError_(403, "FORBIDDEN", "Token audience does not match this application.");
  }

  const emailVerified =
    tokenInfo.email_verified === true ||
    String(tokenInfo.email_verified || "").toLowerCase() === "true";
  if (!emailVerified) {
    throw apiError_(403, "FORBIDDEN", "Google account email is not verified.");
  }

  const expMs = Number(tokenInfo.exp || 0) * 1000;
  if (!Number.isFinite(expMs) || expMs <= Date.now()) {
    throw apiError_(401, "UNAUTHORIZED", "Google session expired. Please sign in again.");
  }

  const tokenEmail = String(tokenInfo.email || "").trim().toLowerCase();
  if (!tokenEmail || tokenEmail !== config.authorizedEmail) {
    throw apiError_(
      403,
      "FORBIDDEN",
      "Unauthorized access: this Google account does not have permission.",
    );
  }

  return { email: tokenEmail, sub: String(tokenInfo.sub || "") };
}

/* ==========================================================================
   Core Domain Operations
   ========================================================================== */

function listActiveStudents_(spreadsheetId) {
  const db = openDatabase_(spreadsheetId);
  const studentsData = readTable_(db.students);
  const cyclesData = readTable_(db.cycles);
  const recordsData = readTable_(db.records);

  const recordsByCycleId = groupRecordsByCycle_(recordsData.rows);
  const activeCycleByStudentId = indexActiveCycles_(cyclesData.rows);

  const students = [];
  for (let i = 0; i < studentsData.rows.length; i++) {
    const row = studentsData.rows[i];
    if (!isStudentActive_(row.active_status)) continue;

    const studentId = String(row.student_id || "").trim();
    if (!studentId) continue;

    const activeCycle = activeCycleByStudentId[studentId] || null;
    students.push(formatStudentDto_(row, activeCycle, recordsByCycleId));
  }

  return students;
}

function addStudent_(spreadsheetId, rawName) {
  const cleanName = sanitizeStudentName_(rawName);
  if (!cleanName) {
    throw apiError_(400, "INVALID_NAME", "Candidate name is required.");
  }
  if (cleanName.length > 100) {
    throw apiError_(400, "INVALID_NAME", "Candidate name must be 100 characters or fewer.");
  }

  return withScriptLock_(function () {
    const db = openDatabase_(spreadsheetId);
    const studentsData = readTable_(db.students);
    const normalizedNew = normalizeNameKey_(cleanName);

    for (let i = 0; i < studentsData.rows.length; i++) {
      const existing = studentsData.rows[i];
      if (!isStudentActive_(existing.active_status)) continue;
      if (normalizeNameKey_(existing.student_name) === normalizedNew) {
        throw apiError_(
          409,
          "DUPLICATE_STUDENT",
          "A candidate named '" + cleanName + "' already exists.",
        );
      }
    }

    const nowIso = new Date().toISOString();
    const studentId = generateId_("stu");
    const cycleId = generateId_("cyc");

    const studentRecord = {
      student_id: studentId,
      student_name: cleanName,
      created_at: nowIso,
      active_status: true,
    };

    const cycleRecord = {
      cycle_id: cycleId,
      student_id: studentId,
      cycle_number: 1,
      started_at: nowIso,
      completed_at: "",
      cycle_status: CYCLE_STATUS_ACTIVE,
    };

    const attendanceRows = buildEmptyCycleRecords_(cycleId, studentId);

    const rollbackState = {
      studentAppended: false,
      cycleAppended: false,
      recordsAppendedCount: 0,
    };

    try {
      appendRowFromObject_(db.students, studentsData.headers, studentRecord);
      rollbackState.studentAppended = true;

      const cyclesData = readTable_(db.cycles);
      appendRowFromObject_(db.cycles, cyclesData.headers, cycleRecord);
      rollbackState.cycleAppended = true;

      const recordsData = readTable_(db.records);
      for (let j = 0; j < attendanceRows.length; j++) {
        appendRowFromObject_(db.records, recordsData.headers, attendanceRows[j]);
        rollbackState.recordsAppendedCount++;
      }

      SpreadsheetApp.flush();
    } catch (writeErr) {
      cleanupPartialAppend_(db.records, rollbackState.recordsAppendedCount);
      if (rollbackState.cycleAppended) cleanupPartialAppend_(db.cycles, 1);
      if (rollbackState.studentAppended) cleanupPartialAppend_(db.students, 1);
      throw writeErr;
    }

    const recordsByCycleId = {};
    recordsByCycleId[cycleId] = attendanceRows;
    return formatStudentDto_(studentRecord, cycleRecord, recordsByCycleId);
  });
}

function markAttendance_(spreadsheetId, rawStudentId, rawCycleId, rawClassNumber) {
  const studentId = String(rawStudentId || "").trim();
  const cycleId = String(rawCycleId || "").trim();
  const classNumber = parseClassNumber_(rawClassNumber);

  if (!studentId || !cycleId) {
    throw apiError_(400, "INVALID_REQUEST", "Student ID and cycle ID are required.");
  }
  if (!classNumber) {
    throw apiError_(
      400,
      "INVALID_CLASS_NUMBER",
      "Class number must be an integer between 1 and 4.",
    );
  }

  return withScriptLock_(function () {
    const db = openDatabase_(spreadsheetId);
    const studentsData = readTable_(db.students);
    const cyclesData = readTable_(db.cycles);
    const recordsData = readTable_(db.records);

    const studentRow = findActiveStudent_(studentsData.rows, studentId);
    if (!studentRow) {
      throw apiError_(404, "STUDENT_NOT_FOUND", "Active candidate not found.");
    }

    const activeCycle = findActiveCycleForStudent_(cyclesData.rows, studentId);
    if (!activeCycle) {
      throw apiError_(
        409,
        "NO_ACTIVE_CYCLE",
        "Candidate has no active attendance cycle.",
      );
    }

    if (String(activeCycle.cycle_id || "").trim() !== cycleId) {
      throw apiError_(
        409,
        "CYCLE_MISMATCH",
        "Attendance cycle has changed. Refreshing the latest records.",
      );
    }

    const matchingRecords = recordsData.rows.filter(function (rec) {
      return (
        String(rec.cycle_id || "").trim() === cycleId &&
        String(rec.student_id || "").trim() === studentId &&
        Number(rec.class_number) === classNumber
      );
    });

    if (matchingRecords.length > 1) {
      throw apiError_(
        409,
        "DUPLICATE_RECORD",
        "Duplicate attendance record detected for class " + classNumber + ".",
      );
    }

    const nowIso = new Date().toISOString();
    let updatedRecord;

    if (matchingRecords.length === 1) {
      const target = matchingRecords[0];
      if (toBoolean_(target.attended)) {
        throw apiError_(
          409,
          "ALREADY_COMPLETED",
          "Class " + classNumber + " is already marked completed.",
        );
      }

      target.attended = true;
      target.marked_at = nowIso;
      updateRowCells_(db.records, recordsData.colIndexMap, target._rowNumber, {
        attended: true,
        marked_at: nowIso,
      });
      updatedRecord = target;
    } else {
      updatedRecord = {
        record_id: generateId_("rec"),
        cycle_id: cycleId,
        student_id: studentId,
        class_number: classNumber,
        attended: true,
        marked_at: nowIso,
      };
      appendRowFromObject_(db.records, recordsData.headers, updatedRecord);
      recordsData.rows.push(updatedRecord);
    }

    SpreadsheetApp.flush();

    const recordsByCycleId = groupRecordsByCycle_(recordsData.rows);
    return formatStudentDto_(studentRow, activeCycle, recordsByCycleId);
  });
}

function renewCycle_(spreadsheetId, rawStudentId, rawExpectedCycleId) {
  const studentId = String(rawStudentId || "").trim();
  const expectedCycleId = String(rawExpectedCycleId || "").trim();

  if (!studentId) {
    throw apiError_(400, "INVALID_REQUEST", "Student ID is required.");
  }

  return withScriptLock_(function () {
    const db = openDatabase_(spreadsheetId);
    const studentsData = readTable_(db.students);
    const cyclesData = readTable_(db.cycles);
    const recordsData = readTable_(db.records);

    const studentRow = findActiveStudent_(studentsData.rows, studentId);
    if (!studentRow) {
      throw apiError_(404, "STUDENT_NOT_FOUND", "Active candidate not found.");
    }

    const studentCycles = cyclesData.rows.filter(function (c) {
      return String(c.student_id || "").trim() === studentId;
    });

    const activeCycles = studentCycles.filter(function (c) {
      return String(c.cycle_status || "").trim().toUpperCase() === CYCLE_STATUS_ACTIVE;
    });

    let currentActiveCycle = null;
    if (activeCycles.length > 0) {
      activeCycles.sort(function (a, b) {
        return Number(b.cycle_number || 0) - Number(a.cycle_number || 0);
      });
      currentActiveCycle = activeCycles[0];
    }

    if (
      expectedCycleId &&
      currentActiveCycle &&
      String(currentActiveCycle.cycle_id || "").trim() !== expectedCycleId
    ) {
      throw apiError_(
        409,
        "CYCLE_MISMATCH",
        "This candidate's cycle has already changed. Refreshing latest records.",
      );
    }

    let maxCycleNumber = 0;
    for (let i = 0; i < studentCycles.length; i++) {
      const num = Number(studentCycles[i].cycle_number || 0);
      if (num > maxCycleNumber) maxCycleNumber = num;
    }

    const nowIso = new Date().toISOString();
    const nextCycleNumber = maxCycleNumber + 1;
    const newCycleId = generateId_("cyc");

    const newCycleRecord = {
      cycle_id: newCycleId,
      student_id: studentId,
      cycle_number: nextCycleNumber,
      started_at: nowIso,
      completed_at: "",
      cycle_status: CYCLE_STATUS_ACTIVE,
    };
    const newAttendanceRows = buildEmptyCycleRecords_(newCycleId, studentId);

    const previousSnapshots = activeCycles.map(function (cycle) {
      return {
        rowNumber: cycle._rowNumber,
        cycle_status: cycle.cycle_status,
        completed_at: cycle.completed_at,
      };
    });

    let newCycleAppended = false;
    let newRecordsAppendedCount = 0;

    try {
      for (let i = 0; i < activeCycles.length; i++) {
        updateRowCells_(db.cycles, cyclesData.colIndexMap, activeCycles[i]._rowNumber, {
          cycle_status: CYCLE_STATUS_COMPLETED,
          completed_at: nowIso,
        });
      }

      appendRowFromObject_(db.cycles, cyclesData.headers, newCycleRecord);
      newCycleAppended = true;

      for (let j = 0; j < newAttendanceRows.length; j++) {
        appendRowFromObject_(db.records, recordsData.headers, newAttendanceRows[j]);
        newRecordsAppendedCount++;
      }

      SpreadsheetApp.flush();
    } catch (writeErr) {
      cleanupPartialAppend_(db.records, newRecordsAppendedCount);
      if (newCycleAppended) cleanupPartialAppend_(db.cycles, 1);
      for (let k = 0; k < previousSnapshots.length; k++) {
        const snap = previousSnapshots[k];
        updateRowCells_(db.cycles, cyclesData.colIndexMap, snap.rowNumber, {
          cycle_status: snap.cycle_status,
          completed_at: snap.completed_at,
        });
      }
      SpreadsheetApp.flush();
      throw writeErr;
    }

    const recordsByCycleId = {};
    recordsByCycleId[newCycleId] = newAttendanceRows;
    return formatStudentDto_(studentRow, newCycleRecord, recordsByCycleId);
  });
}

function deleteStudent_(spreadsheetId, rawStudentId) {
  const studentId = String(rawStudentId || "").trim();
  if (!studentId) {
    throw apiError_(400, "INVALID_REQUEST", "Student ID is required.");
  }

  return withScriptLock_(function () {
    const db = openDatabase_(spreadsheetId);
    const studentsData = readTable_(db.students);
    const cyclesData = readTable_(db.cycles);

    const studentRow = findActiveStudent_(studentsData.rows, studentId);
    if (!studentRow) {
      throw apiError_(404, "STUDENT_NOT_FOUND", "Active candidate not found.");
    }

    const activeCycles = cyclesData.rows.filter(function (c) {
      return (
        String(c.student_id || "").trim() === studentId &&
        String(c.cycle_status || "").trim().toUpperCase() === CYCLE_STATUS_ACTIVE
      );
    });

    const nowIso = new Date().toISOString();
    const prevStudentStatus = studentRow.active_status;
    const prevCycleSnapshots = activeCycles.map(function (cycle) {
      return {
        rowNumber: cycle._rowNumber,
        cycle_status: cycle.cycle_status,
        completed_at: cycle.completed_at,
      };
    });

    try {
      updateRowCells_(db.students, studentsData.colIndexMap, studentRow._rowNumber, {
        active_status: false,
      });

      for (let i = 0; i < activeCycles.length; i++) {
        updateRowCells_(db.cycles, cyclesData.colIndexMap, activeCycles[i]._rowNumber, {
          cycle_status: CYCLE_STATUS_INACTIVE,
          completed_at: nowIso,
        });
      }

      SpreadsheetApp.flush();
    } catch (writeErr) {
      updateRowCells_(db.students, studentsData.colIndexMap, studentRow._rowNumber, {
        active_status: prevStudentStatus,
      });
      for (let k = 0; k < prevCycleSnapshots.length; k++) {
        const snap = prevCycleSnapshots[k];
        updateRowCells_(db.cycles, cyclesData.colIndexMap, snap.rowNumber, {
          cycle_status: snap.cycle_status,
          completed_at: snap.completed_at,
        });
      }
      SpreadsheetApp.flush();
      throw writeErr;
    }

    return {
      studentId: studentId,
      studentName: String(studentRow.student_name || "").trim(),
      activeStatus: false,
    };
  });
}

function getStudentHistory_(spreadsheetId, rawStudentId) {
  const studentId = String(rawStudentId || "").trim();
  if (!studentId) {
    throw apiError_(400, "INVALID_REQUEST", "Student ID is required.");
  }

  const db = openDatabase_(spreadsheetId);
  const studentsData = readTable_(db.students);
  const cyclesData = readTable_(db.cycles);
  const recordsData = readTable_(db.records);

  const studentRow = studentsData.rows.find(function (s) {
    return String(s.student_id || "").trim() === studentId;
  });
  if (!studentRow) {
    throw apiError_(404, "STUDENT_NOT_FOUND", "Candidate not found.");
  }

  const recordsByCycleId = groupRecordsByCycle_(recordsData.rows);
  const studentCycles = cyclesData.rows
    .filter(function (c) {
      return String(c.student_id || "").trim() === studentId;
    })
    .sort(function (a, b) {
      return Number(b.cycle_number || 0) - Number(a.cycle_number || 0);
    })
    .map(function (cycle) {
      return formatCycleDto_(cycle, recordsByCycleId[String(cycle.cycle_id || "").trim()] || []);
    });

  return {
    studentId: studentId,
    studentName: String(studentRow.student_name || "").trim(),
    activeStatus: isStudentActive_(studentRow.active_status),
    cycles: studentCycles,
  };
}

/* ==========================================================================
   Spreadsheet Access & Helpers
   ========================================================================== */

function openDatabase_(spreadsheetId) {
  const ss = SpreadsheetApp.openById(spreadsheetId);
  const students = ss.getSheetByName("Students");
  const cycles = ss.getSheetByName("AttendanceCycles");
  const records = ss.getSheetByName("AttendanceRecords");

  if (!students || !cycles || !records) {
    throw apiError_(
      500,
      "SCHEMA_MISSING",
      "Missing required sheets (Students, AttendanceCycles, AttendanceRecords). Run setupDatabase() in Apps Script.",
    );
  }

  return {
    students: students,
    cycles: cycles,
    records: records,
  };
}

function readTable_(sheet) {
  const values = sheet.getDataRange().getValues();
  if (!values || values.length === 0) {
    throw apiError_(500, "SCHEMA_EMPTY", "Sheet '" + sheet.getName() + "' has no header row.");
  }

  const headers = values[0].map(function (h) {
    return String(h || "").trim();
  });
  const required = SHEET_SCHEMAS[sheet.getName()] || [];
  for (let i = 0; i < required.length; i++) {
    if (headers.indexOf(required[i]) === -1) {
      throw apiError_(
        500,
        "SCHEMA_INVALID",
        "Sheet '" + sheet.getName() + "' is missing required column: " + required[i],
      );
    }
  }

  const colIndexMap = {};
  for (let c = 0; c < headers.length; c++) {
    if (headers[c]) {
      colIndexMap[headers[c]] = c + 1;
    }
  }

  const rows = [];
  for (let r = 1; r < values.length; r++) {
    const rawRow = values[r];
    const isEmpty = rawRow.every(function (cell) {
      return cell === "" || cell === null || cell === undefined;
    });
    if (isEmpty) continue;

    const obj = { _rowNumber: r + 1 };
    for (let c = 0; c < headers.length; c++) {
      if (headers[c]) {
        obj[headers[c]] = rawRow[c];
      }
    }
    rows.push(obj);
  }

  return {
    headers: headers,
    colIndexMap: colIndexMap,
    rows: rows,
  };
}

function appendRowFromObject_(sheet, headers, obj) {
  const rowValues = headers.map(function (header) {
    return Object.prototype.hasOwnProperty.call(obj, header) ? obj[header] : "";
  });
  sheet.appendRow(rowValues);
}

function updateRowCells_(sheet, colIndexMap, rowNumber, updates) {
  Object.keys(updates).forEach(function (field) {
    const colIndex = colIndexMap[field];
    if (colIndex) {
      sheet.getRange(rowNumber, colIndex).setValue(updates[field]);
    }
  });
}

function cleanupPartialAppend_(sheet, count) {
  for (let i = 0; i < count; i++) {
    const lastRow = sheet.getLastRow();
    if (lastRow > 1) {
      sheet.deleteRow(lastRow);
    }
  }
}

function withScriptLock_(fn) {
  const lock = LockService.getScriptLock();
  const acquired = lock.tryLock(LOCK_TIMEOUT_MS);
  if (!acquired) {
    throw apiError_(
      503,
      "SERVER_BUSY",
      "Another attendance update is in progress. Please try again in a moment.",
    );
  }
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

/* ==========================================================================
   Formatting & Normalization
   ========================================================================== */

function buildEmptyCycleRecords_(cycleId, studentId) {
  const rows = [];
  for (let classNumber = 1; classNumber <= TOTAL_CLASSES_PER_CYCLE; classNumber++) {
    rows.push({
      record_id: generateId_("rec"),
      cycle_id: cycleId,
      student_id: studentId,
      class_number: classNumber,
      attended: false,
      marked_at: "",
    });
  }
  return rows;
}

function groupRecordsByCycle_(recordRows) {
  const map = {};
  for (let i = 0; i < recordRows.length; i++) {
    const rec = recordRows[i];
    const cid = String(rec.cycle_id || "").trim();
    if (!cid) continue;
    if (!map[cid]) map[cid] = [];
    map[cid].push(rec);
  }
  return map;
}

function indexActiveCycles_(cycleRows) {
  const map = {};
  for (let i = 0; i < cycleRows.length; i++) {
    const cycle = cycleRows[i];
    if (String(cycle.cycle_status || "").trim().toUpperCase() !== CYCLE_STATUS_ACTIVE) {
      continue;
    }
    const sid = String(cycle.student_id || "").trim();
    if (!sid) continue;
    if (!map[sid] || Number(cycle.cycle_number || 0) > Number(map[sid].cycle_number || 0)) {
      map[sid] = cycle;
    }
  }
  return map;
}

function findActiveStudent_(studentRows, studentId) {
  for (let i = 0; i < studentRows.length; i++) {
    const row = studentRows[i];
    if (
      String(row.student_id || "").trim() === studentId &&
      isStudentActive_(row.active_status)
    ) {
      return row;
    }
  }
  return null;
}

function findActiveCycleForStudent_(cycleRows, studentId) {
  let latest = null;
  for (let i = 0; i < cycleRows.length; i++) {
    const cycle = cycleRows[i];
    if (
      String(cycle.student_id || "").trim() === studentId &&
      String(cycle.cycle_status || "").trim().toUpperCase() === CYCLE_STATUS_ACTIVE
    ) {
      if (!latest || Number(cycle.cycle_number || 0) > Number(latest.cycle_number || 0)) {
        latest = cycle;
      }
    }
  }
  return latest;
}

function formatStudentDto_(studentRow, activeCycleRow, recordsByCycleId) {
  const cycleId = activeCycleRow ? String(activeCycleRow.cycle_id || "").trim() : "";
  const cycleRecords = cycleId ? recordsByCycleId[cycleId] || [] : [];

  return {
    studentId: String(studentRow.student_id || "").trim(),
    studentName: String(studentRow.student_name || "").trim(),
    createdAt: formatIsoDate_(studentRow.created_at),
    activeStatus: isStudentActive_(studentRow.active_status),
    currentCycle: activeCycleRow ? formatCycleDto_(activeCycleRow, cycleRecords) : null,
  };
}

function formatCycleDto_(cycleRow, rawRecords) {
  const byClass = {};
  for (let i = 0; i < rawRecords.length; i++) {
    const rec = rawRecords[i];
    const num = Number(rec.class_number);
    if (num >= 1 && num <= TOTAL_CLASSES_PER_CYCLE && !byClass[num]) {
      byClass[num] = rec;
    }
  }

  const slots = [];
  for (let classNum = 1; classNum <= TOTAL_CLASSES_PER_CYCLE; classNum++) {
    const rec = byClass[classNum];
    slots.push({
      recordId: rec ? String(rec.record_id || "").trim() : null,
      classNumber: classNum,
      attended: rec ? toBoolean_(rec.attended) : false,
      markedAt: rec && rec.marked_at ? formatIsoDate_(rec.marked_at) : null,
    });
  }

  return {
    cycleId: String(cycleRow.cycle_id || "").trim(),
    cycleNumber: Number(cycleRow.cycle_number || 1),
    startedAt: formatIsoDate_(cycleRow.started_at),
    completedAt: cycleRow.completed_at ? formatIsoDate_(cycleRow.completed_at) : null,
    cycleStatus: String(cycleRow.cycle_status || CYCLE_STATUS_ACTIVE).trim().toUpperCase(),
    slots: slots,
  };
}

function sanitizeStudentName_(raw) {
  return String(raw || "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeNameKey_(raw) {
  return sanitizeStudentName_(raw).toLowerCase();
}

function parseClassNumber_(raw) {
  if (typeof raw === "boolean" || raw === null || raw === undefined || raw === "") {
    return null;
  }
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > TOTAL_CLASSES_PER_CYCLE) {
    return null;
  }
  return n;
}

function isStudentActive_(val) {
  if (val === true || val === 1) return true;
  const str = String(val || "").trim().toUpperCase();
  return str === "TRUE" || str === "ACTIVE" || str === "YES";
}

function toBoolean_(val) {
  if (val === true || val === 1) return true;
  if (val === false || val === 0 || val === "" || val === null || val === undefined) {
    return false;
  }
  return String(val).trim().toUpperCase() === "TRUE";
}

function formatIsoDate_(val) {
  if (!val) return "";
  if (Object.prototype.toString.call(val) === "[object Date]") {
    return isNaN(val.getTime()) ? "" : val.toISOString();
  }
  return String(val);
}

function generateId_(prefix) {
  return prefix + "_" + Utilities.getUuid();
}

function parseRequestBody_(e) {
  if (!e || !e.postData || !e.postData.contents) {
    throw apiError_(400, "INVALID_BODY", "Missing JSON request payload.");
  }
  try {
    const parsed = JSON.parse(e.postData.contents);
    if (!parsed || typeof parsed !== "object") {
      throw new Error("Invalid JSON object");
    }
    return parsed;
  } catch (err) {
    throw apiError_(400, "INVALID_JSON", "Malformed JSON request payload.");
  }
}

function apiError_(status, code, message) {
  const err = new Error(message);
  err.httpStatus = status;
  err.errorCode = code;
  return err;
}

function handleError_(err) {
  const status = err && err.httpStatus ? err.httpStatus : 500;
  const code = err && err.errorCode ? err.errorCode : "INTERNAL_ERROR";
  const message =
    err && err.httpStatus
      ? err.message
      : "An unexpected backend error occurred. Please check the Apps Script logs.";

  return jsonResponse_({
    ok: false,
    status: status,
    code: code,
    error: message,
  });
}

function jsonResponse_(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(
    ContentService.MimeType.JSON,
  );
}
