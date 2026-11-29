const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const crypto = require("node:crypto");

const ROOT = path.resolve(__dirname, "..");

function createFakeSpreadsheetApp(options = {}) {
  const sheetsByName = new Map();
  let failOnAppendSheet = options.failOnAppendSheet || null;
  let failAfterCount = options.failAfterCount || 0;
  let appendCalls = 0;

  function makeSheet(name) {
    const grid = [];

    const sheetObj = {
      getName: () => name,
      getLastRow: () => grid.length,
      setFrozenRows: () => {},
      appendRow(values) {
        appendCalls++;
        if (failOnAppendSheet === name && appendCalls >= failAfterCount) {
          throw new Error(`Simulated write failure on ${name}`);
        }
        grid.push([...values]);
      },
      deleteRow(rowNumber) {
        grid.splice(rowNumber - 1, 1);
      },
      getDataRange() {
        return {
          getValues: () => grid.map((row) => [...row]),
        };
      },
      getRange(row, col, numRows = 1, numCols = 1) {
        return {
          getValues() {
            const out = [];
            for (let r = 0; r < numRows; r++) {
              const rowData = grid[row - 1 + r] || [];
              const slice = [];
              for (let c = 0; c < numCols; c++) {
                slice.push(rowData[col - 1 + c] ?? "");
              }
              out.push(slice);
            }
            return out;
          },
          setValue(val) {
            while (grid.length < row) grid.push([]);
            while (grid[row - 1].length < col) grid[row - 1].push("");
            grid[row - 1][col - 1] = val;
          },
          setFontWeight() {},
        };
      },
    };
    return sheetObj;
  }

  return {
    _sheets: sheetsByName,
    _setFailOnAppend(sheetName, afterCount) {
      failOnAppendSheet = sheetName;
      failAfterCount = afterCount;
      appendCalls = 0;
    },
    _clearFailures() {
      failOnAppendSheet = null;
      failAfterCount = 0;
      appendCalls = 0;
    },
    SpreadsheetApp: {
      openById(id) {
        assert.equal(id, "sheet_private_123");
        return {
          getSheetByName: (name) => sheetsByName.get(name) || null,
          insertSheet: (name) => {
            const s = makeSheet(name);
            sheetsByName.set(name, s);
            return s;
          },
        };
      },
      flush() {},
    },
  };
}

function loadAppsScriptBackend({
  authorizedEmail = "teacher@tanmoyflute.example",
  googleClientId = "test-client-id.apps.googleusercontent.com",
  tokenMap = {},
  spreadsheetOptions = {},
} = {}) {
  const code = fs.readFileSync(
    path.join(ROOT, "backend/google-apps-script/Code.gs"),
    "utf8",
  );

  const fakeSheets = createFakeSpreadsheetApp(spreadsheetOptions);
  const lockState = { locked: false, acquisitions: 0, releases: 0 };

  const scriptProps = new Map([
    ["SPREADSHEET_ID", "sheet_private_123"],
    ["AUTHORIZED_EMAIL", authorizedEmail],
    ["GOOGLE_CLIENT_ID", googleClientId],
  ]);

  const context = {
    console,
    Date,
    Math,
    JSON,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Error,
    encodeURIComponent,
    SpreadsheetApp: fakeSheets.SpreadsheetApp,
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (scriptProps.has(k) ? scriptProps.get(k) : null),
      }),
    },
    LockService: {
      getScriptLock: () => ({
        tryLock() {
          if (lockState.locked) return false;
          lockState.locked = true;
          lockState.acquisitions++;
          return true;
        },
        releaseLock() {
          lockState.locked = false;
          lockState.releases++;
        },
      }),
    },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
    },
    UrlFetchApp: {
      fetch(url) {
        const prefix = "https://oauth2.googleapis.com/tokeninfo?id_token=";
        const token = decodeURIComponent(url.slice(prefix.length));
        const info = tokenMap[token];
        if (!info) {
          return {
            getResponseCode: () => 400,
            getContentText: () => JSON.stringify({ error_description: "Invalid Value" }),
          };
        }
        return {
          getResponseCode: () => 200,
          getContentText: () => JSON.stringify(info),
        };
      },
    },
    ContentService: {
      MimeType: { JSON: "application/json" },
      createTextOutput(text) {
        return {
          _text: text,
          _mimeType: "",
          setMimeType(mt) {
            this._mimeType = mt;
            return this;
          },
          getContent() {
            return this._text;
          },
        };
      },
    },
  };

  vm.createContext(context);
  vm.runInContext(code, context);

  function callPost(payload) {
    const out = context.doPost({
      postData: { contents: JSON.stringify(payload) },
    });
    return JSON.parse(out.getContent());
  }

  function callGet() {
    const out = context.doGet({});
    return JSON.parse(out.getContent());
  }

  return { context, fakeSheets, lockState, scriptProps, callPost, callGet };
}

test("Apps Script backend: setupDatabase, authentication, CRUD, cycle renewal, history & rollback", () => {
  const futureExp = Math.floor(Date.now() / 1000) + 3600;
  const pastExp = Math.floor(Date.now() / 1000) - 60;

  const env = loadAppsScriptBackend({
    tokenMap: {
      valid_teacher_token: {
        iss: "https://accounts.google.com",
        aud: "test-client-id.apps.googleusercontent.com",
        sub: "sub-teacher",
        email: "teacher@tanmoyflute.example",
        email_verified: "true",
        exp: String(futureExp),
      },
      other_user_token: {
        iss: "https://accounts.google.com",
        aud: "test-client-id.apps.googleusercontent.com",
        sub: "sub-other",
        email: "intruder@gmail.com",
        email_verified: "true",
        exp: String(futureExp),
      },
      wrong_aud_token: {
        iss: "https://accounts.google.com",
        aud: "different-client.apps.googleusercontent.com",
        sub: "sub-teacher",
        email: "teacher@tanmoyflute.example",
        email_verified: "true",
        exp: String(futureExp),
      },
      expired_token: {
        iss: "https://accounts.google.com",
        aud: "test-client-id.apps.googleusercontent.com",
        sub: "sub-teacher",
        email: "teacher@tanmoyflute.example",
        email_verified: "true",
        exp: String(pastExp),
      },
    },
  });

  // 1. doGet exposes zero student data or spreadsheet ID
  const health = env.callGet();
  assert.equal(health.ok, true);
  assert.equal(health.authRequired, true);
  assert.equal("students" in health, false);

  // 2. setupDatabase initializes 3 sheets with exact headers
  const setupMsg = env.context.setupDatabase();
  assert.match(setupMsg, /Students, AttendanceCycles, and AttendanceRecords/);

  const studentsSheet = env.fakeSheets._sheets.get("Students").getDataRange().getValues();
  const cyclesSheet = env.fakeSheets._sheets.get("AttendanceCycles").getDataRange().getValues();
  const recordsSheet = env.fakeSheets._sheets.get("AttendanceRecords").getDataRange().getValues();
  assert.deepEqual(studentsSheet[0], ["student_id", "student_name", "created_at", "active_status"]);
  assert.deepEqual(cyclesSheet[0], ["cycle_id", "student_id", "cycle_number", "started_at", "completed_at", "cycle_status"]);
  assert.deepEqual(recordsSheet[0], ["record_id", "cycle_id", "student_id", "class_number", "attended", "marked_at"]);

  // 3. Reject unauthorized callers before reading/writing
  assert.equal(env.callPost({ action: "listStudents" }).code, "UNAUTHORIZED");
  assert.equal(env.callPost({ action: "listStudents", idToken: "bad_token" }).code, "UNAUTHORIZED");
  assert.equal(env.callPost({ action: "listStudents", idToken: "expired_token" }).code, "UNAUTHORIZED");
  assert.equal(env.callPost({ action: "listStudents", idToken: "wrong_aud_token" }).code, "FORBIDDEN");
  assert.equal(env.callPost({ action: "listStudents", idToken: "other_user_token" }).code, "FORBIDDEN");

  // 4. Add two candidates & prevent duplicates
  const addAarav = env.callPost({
    action: "addStudent",
    idToken: "valid_teacher_token",
    studentName: "  Aarav   Sen ",
  });
  assert.equal(addAarav.ok, true);
  assert.equal(addAarav.student.studentName, "Aarav Sen");
  assert.match(addAarav.student.studentId, /^stu_/);
  assert.equal(addAarav.student.currentCycle.cycleNumber, 1);
  assert.equal(addAarav.student.currentCycle.slots.length, 4);
  assert.deepEqual(
    addAarav.student.currentCycle.slots.map((s) => [s.classNumber, s.attended]),
    [
      [1, false],
      [2, false],
      [3, false],
      [4, false],
    ],
  );

  const dupRes = env.callPost({
    action: "addStudent",
    idToken: "valid_teacher_token",
    studentName: "aarav sen",
  });
  assert.equal(dupRes.ok, false);
  assert.equal(dupRes.code, "DUPLICATE_STUDENT");

  const addMeera = env.callPost({
    action: "addStudent",
    idToken: "valid_teacher_token",
    studentName: "Meera Das",
  });
  assert.equal(addMeera.ok, true);

  // 5. Mark classes 1 and 2 for Aarav, validate invalid class numbers & duplicate completion
  const invalidClass = env.callPost({
    action: "markAttendance",
    idToken: "valid_teacher_token",
    studentId: addAarav.student.studentId,
    cycleId: addAarav.student.currentCycle.cycleId,
    classNumber: 5,
  });
  assert.equal(invalidClass.ok, false);
  assert.equal(invalidClass.code, "INVALID_CLASS_NUMBER");

  const mark1 = env.callPost({
    action: "markAttendance",
    idToken: "valid_teacher_token",
    studentId: addAarav.student.studentId,
    cycleId: addAarav.student.currentCycle.cycleId,
    classNumber: 1,
  });
  assert.equal(mark1.ok, true);
  assert.equal(mark1.student.currentCycle.slots[0].attended, true);
  assert.equal(mark1.student.currentCycle.slots[1].attended, false);

  const dupMark1 = env.callPost({
    action: "markAttendance",
    idToken: "valid_teacher_token",
    studentId: addAarav.student.studentId,
    cycleId: addAarav.student.currentCycle.cycleId,
    classNumber: 1,
  });
  assert.equal(dupMark1.ok, false);
  assert.equal(dupMark1.code, "ALREADY_COMPLETED");

  // Mark class 2 for Meera as well to verify cross-student isolation during renewal
  const markMeera1 = env.callPost({
    action: "markAttendance",
    idToken: "valid_teacher_token",
    studentId: addMeera.student.studentId,
    cycleId: addMeera.student.currentCycle.cycleId,
    classNumber: 1,
  });
  assert.equal(markMeera1.ok, true);

  // Verify boolean TRUE/FALSE in underlying AttendanceRecords sheet
  const rawRecs = env.fakeSheets._sheets.get("AttendanceRecords").getDataRange().getValues();
  const aaravSlot1Raw = rawRecs.find(
    (r, i) => i > 0 && r[2] === addAarav.student.studentId && r[3] === 1,
  );
  const aaravSlot2Raw = rawRecs.find(
    (r, i) => i > 0 && r[2] === addAarav.student.studentId && r[3] === 2,
  );
  assert.strictEqual(aaravSlot1Raw[4], true);
  assert.strictEqual(aaravSlot2Raw[4], false);

  // 6. Renew Aarav ONLY -> Cycle 1 preserved as COMPLETED, Cycle 2 ACTIVE with 4 FALSE slots, Meera unaffected
  const oldAaravCycleId = addAarav.student.currentCycle.cycleId;
  const renewAarav = env.callPost({
    action: "renewCycle",
    idToken: "valid_teacher_token",
    studentId: addAarav.student.studentId,
    expectedCycleId: oldAaravCycleId,
  });
  assert.equal(renewAarav.ok, true);
  assert.equal(renewAarav.student.currentCycle.cycleNumber, 2);
  assert.notEqual(renewAarav.student.currentCycle.cycleId, oldAaravCycleId);
  assert.deepEqual(
    renewAarav.student.currentCycle.slots.map((s) => s.attended),
    [false, false, false, false],
  );

  // Stale cycleId rejection
  const staleMark = env.callPost({
    action: "markAttendance",
    idToken: "valid_teacher_token",
    studentId: addAarav.student.studentId,
    cycleId: oldAaravCycleId,
    classNumber: 2,
  });
  assert.equal(staleMark.ok, false);
  assert.equal(staleMark.code, "CYCLE_MISMATCH");

  // Verify Meera stayed on Cycle 1 with slot 1 still completed
  const listed = env.callPost({
    action: "listStudents",
    idToken: "valid_teacher_token",
  });
  assert.equal(listed.ok, true);
  const meeraListed = listed.students.find((s) => s.studentId === addMeera.student.studentId);
  assert.equal(meeraListed.currentCycle.cycleNumber, 1);
  assert.equal(meeraListed.currentCycle.slots[0].attended, true);

  // Verify Aarav's history retains Cycle 1 completed + Cycle 2 active
  const historyRes = env.callPost({
    action: "getStudentHistory",
    idToken: "valid_teacher_token",
    studentId: addAarav.student.studentId,
  });
  assert.equal(historyRes.ok, true);
  assert.equal(historyRes.history.cycles.length, 2);
  assert.equal(historyRes.history.cycles[0].cycleNumber, 2);
  assert.equal(historyRes.history.cycles[0].cycleStatus, "ACTIVE");
  assert.equal(historyRes.history.cycles[1].cycleNumber, 1);
  assert.equal(historyRes.history.cycles[1].cycleStatus, "COMPLETED");
  assert.equal(historyRes.history.cycles[1].slots[0].attended, true);
  assert.equal(historyRes.history.cycles[1].slots[1].attended, false);

  // 7. Rollback check: simulate mid-renewal failure on AttendanceRecords write
  const cycle2Id = renewAarav.student.currentCycle.cycleId;
  env.fakeSheets._setFailOnAppend("AttendanceRecords", 2);
  const failedRenew = env.callPost({
    action: "renewCycle",
    idToken: "valid_teacher_token",
    studentId: addAarav.student.studentId,
    expectedCycleId: cycle2Id,
  });
  assert.equal(failedRenew.ok, false);
  env.fakeSheets._clearFailures();

  // Confirm Cycle 2 was restored as ACTIVE and no Cycle 3 was orphaned
  const afterRollback = env.callPost({
    action: "getStudentHistory",
    idToken: "valid_teacher_token",
    studentId: addAarav.student.studentId,
  });
  assert.equal(afterRollback.history.cycles.length, 2);
  assert.equal(afterRollback.history.cycles[0].cycleId, cycle2Id);
  assert.equal(afterRollback.history.cycles[0].cycleStatus, "ACTIVE");

  // 8. Soft-delete Aarav using stable student_id -> Meera unaffected, historical cycles/records preserved
  const missingDelete = env.callPost({
    action: "deleteStudent",
    idToken: "valid_teacher_token",
    studentId: "",
  });
  assert.equal(missingDelete.ok, false);
  assert.equal(missingDelete.code, "INVALID_REQUEST");

  const deleteAarav = env.callPost({
    action: "deleteStudent",
    idToken: "valid_teacher_token",
    studentId: addAarav.student.studentId,
  });
  assert.equal(deleteAarav.ok, true);
  assert.equal(deleteAarav.deleted.studentId, addAarav.student.studentId);
  assert.equal(deleteAarav.deleted.activeStatus, false);

  // Deleted candidate no longer appears in active list; Meera stays active
  const afterDeleteList = env.callPost({
    action: "listStudents",
    idToken: "valid_teacher_token",
  });
  assert.equal(afterDeleteList.students.length, 1);
  assert.equal(afterDeleteList.students[0].studentId, addMeera.student.studentId);

  // Historical completed cycles & records remain preserved in database
  const aaravHistoryAfterDelete = env.callPost({
    action: "getStudentHistory",
    idToken: "valid_teacher_token",
    studentId: addAarav.student.studentId,
  });
  assert.equal(aaravHistoryAfterDelete.ok, true);
  assert.equal(aaravHistoryAfterDelete.history.activeStatus, false);
  assert.equal(aaravHistoryAfterDelete.history.cycles.length, 2);
  assert.equal(aaravHistoryAfterDelete.history.cycles[0].cycleStatus, "INACTIVE");
  assert.equal(aaravHistoryAfterDelete.history.cycles[1].cycleStatus, "COMPLETED");
  assert.equal(aaravHistoryAfterDelete.history.cycles[1].slots[0].attended, true);

  // Deleting already-deleted candidate returns STUDENT_NOT_FOUND
  const repeatDelete = env.callPost({
    action: "deleteStudent",
    idToken: "valid_teacher_token",
    studentId: addAarav.student.studentId,
  });
  assert.equal(repeatDelete.ok, false);
  assert.equal(repeatDelete.code, "STUDENT_NOT_FOUND");

  // Confirm every lock acquisition was paired with release
  assert.equal(env.lockState.acquisitions, env.lockState.releases);
  assert.equal(env.lockState.locked, false);
});

test("Frontend Attendance API client: sends text/plain POST and handles auth/network errors", async () => {
  const { createAttendanceApi, AttendanceApiError } = await import(
    "../src/attendance/attendance-api.js"
  );

  let capturedRequest = null;
  const api = createAttendanceApi({
    apiUrl: "https://script.google.com/macros/s/demo/exec",
    getIdToken: () => "jwt_token_123",
    fetchImpl: async (url, opts) => {
      capturedRequest = { url, opts };
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          students: [
            {
              studentId: "stu_1",
              studentName: "Riya",
              currentCycle: {
                cycleId: "cyc_1",
                cycleNumber: 1,
                slots: [
                  { classNumber: 1, attended: true },
                  { classNumber: 2, attended: false },
                  { classNumber: 3, attended: false },
                  { classNumber: 4, attended: false },
                ],
              },
            },
          ],
        }),
      };
    },
  });

  const students = await api.listStudents();
  assert.equal(students.length, 1);
  assert.equal(capturedRequest.opts.method, "POST");
  assert.equal(
    capturedRequest.opts.headers["Content-Type"],
    "text/plain;charset=utf-8",
  );
  assert.deepEqual(JSON.parse(capturedRequest.opts.body), {
    action: "listStudents",
    idToken: "jwt_token_123",
  });

  // Missing token fails before fetch
  const unauthApi = createAttendanceApi({
    apiUrl: "https://script.google.com/macros/s/demo/exec",
    getIdToken: () => "",
    fetchImpl: async () => {
      throw new Error("Should not have called fetch");
    },
  });
  await assert.rejects(
    () => unauthApi.listStudents(),
    (err) => err instanceof AttendanceApiError && err.code === "UNAUTHORIZED",
  );

  // deleteStudent sends correct action & studentId
  let deletePayload = null;
  const deleteApi = createAttendanceApi({
    apiUrl: "https://script.google.com/macros/s/demo/exec",
    getIdToken: () => "jwt_token_123",
    fetchImpl: async (_url, opts) => {
      deletePayload = JSON.parse(opts.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          deleted: { studentId: "stu_1", studentName: "Riya", activeStatus: false },
        }),
      };
    },
  });
  const deletedRes = await deleteApi.deleteStudent("stu_1");
  assert.equal(deletedRes.studentId, "stu_1");
  assert.deepEqual(deletePayload, {
    action: "deleteStudent",
    idToken: "jwt_token_123",
    studentId: "stu_1",
  });

  // Network error yields AttendanceApiError
  const networkFailApi = createAttendanceApi({
    apiUrl: "https://script.google.com/macros/s/demo/exec",
    getIdToken: () => "jwt_token_123",
    fetchImpl: async () => {
      throw new TypeError("Failed to fetch");
    },
  });
  await assert.rejects(
    () => networkFailApi.markAttendance({ studentId: "stu_1", cycleId: "cyc_1", classNumber: 2 }),
    (err) => err instanceof AttendanceApiError && err.code === "NETWORK_ERROR",
  );
});

test("Website integration & design requirements verification", () => {
  const attendanceHtml = fs.readFileSync(path.join(ROOT, "attendance.html"), "utf8");
  const headerJsx = fs.readFileSync(path.join(ROOT, "src/components/header.jsx"), "utf8");
  const viteConfig = fs.readFileSync(path.join(ROOT, "vite.config.mjs"), "utf8");
  const attendanceCss = fs.readFileSync(path.join(ROOT, "css/attendance.css"), "utf8");
  const workspaceJsx = fs.readFileSync(
    path.join(ROOT, "src/attendance/attendance-workspace.jsx"),
    "utf8",
  );

  // Entry & navigation integration
  assert.ok(attendanceHtml.includes('class="notes-page attendance-page"'));
  assert.ok(attendanceHtml.includes("Cormorant+Garamond"));
  assert.ok(attendanceHtml.includes("Manrope"));
  assert.ok(headerJsx.includes('["attendance.html"'));
  assert.ok(viteConfig.includes('attendance: "attendance.html"'));

  // No MirAr or Music Academy branding
  assert.equal(/mirar|music academy/i.test(workspaceJsx), false);
  assert.equal(/mirar|music academy/i.test(attendanceHtml), false);

  // Required headings & no subtitle under Attendance
  assert.ok(workspaceJsx.includes("Tanmoy <span>Flute Classes</span>"));
  assert.ok(workspaceJsx.includes('<h2 id="attendanceHeading">Attendance</h2>'));
  assert.ok(workspaceJsx.includes('className="attendance-heading-accent"'));

  // 4-slot single-row responsive CSS
  assert.ok(attendanceCss.includes("grid-template-columns: repeat(4, minmax(0, 1fr))"));
  assert.ok(attendanceCss.includes("@media (max-width: 720px)"));
  assert.ok(attendanceCss.includes("@media (max-width: 480px)"));
});
