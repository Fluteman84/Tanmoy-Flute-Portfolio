import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  Loader2,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { Dialog } from "radix-ui";
import { getAttendanceConfig } from "./attendance-config";
import { AttendanceApiError, createAttendanceApi } from "./attendance-api";
import {
  clearStoredIdToken,
  getTokenProfile,
  isTokenValid,
  loadGoogleIdentityScript,
  readStoredIdToken,
  signOutGoogle,
  storeIdToken,
} from "./google-auth";

const TOTAL_SLOTS = 4;

function normalizeSlots(cycle) {
  const byNumber = new Map();
  if (cycle && Array.isArray(cycle.slots)) {
    for (const slot of cycle.slots) {
      const num = Number(slot.classNumber);
      if (num >= 1 && num <= TOTAL_SLOTS && !byNumber.has(num)) {
        byNumber.set(num, {
          recordId: slot.recordId || null,
          classNumber: num,
          attended: Boolean(slot.attended),
          markedAt: slot.markedAt || null,
        });
      }
    }
  }

  return Array.from({ length: TOTAL_SLOTS }, (_, idx) => {
    const classNumber = idx + 1;
    return (
      byNumber.get(classNumber) || {
        recordId: null,
        classNumber,
        attended: false,
        markedAt: null,
      }
    );
  });
}

function normalizeNameForCompare(name) {
  return String(name || "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function AttendanceWorkspace() {
  const config = useMemo(() => getAttendanceConfig(), []);

  const [idToken, setIdToken] = useState(() => readStoredIdToken());
  const idTokenRef = useRef(idToken);
  idTokenRef.current = idToken;

  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState("");
  const [unauthorizedNotice, setUnauthorizedNotice] = useState("");
  const googleBtnHostRef = useRef(null);

  const [students, setStudents] = useState([]);
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [loadError, setLoadError] = useState("");

  const [searchQuery, setSearchQuery] = useState("");
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [newCandidateName, setNewCandidateName] = useState("");
  const [addFormError, setAddFormError] = useState("");
  const [addingCandidate, setAddingCandidate] = useState(false);
  const addBtnRef = useRef(null);
  const addInputRef = useRef(null);

  // Track individual slot mutations: `${studentId}:${classNumber}`
  const [savingSlotKey, setSavingSlotKey] = useState("");
  // Track individual cycle renewal confirmation & in-flight state
  const [renewTarget, setRenewTarget] = useState(null);
  const [renewingStudentId, setRenewingStudentId] = useState("");
  // Track individual candidate deletion confirmation & in-flight state
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deletingStudentId, setDeletingStudentId] = useState("");
  const [deleteError, setDeleteError] = useState("");

  // Subtle toast notification
  const [toast, setToast] = useState(null);
  const toastTimerRef = useRef(null);

  const showToast = useCallback((message, variant = "success") => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ message, variant });
    const duration = variant === "error" ? 4500 : 2800;
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, duration);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const api = useMemo(
    () =>
      createAttendanceApi({
        apiUrl: config.apiUrl,
        getIdToken: () => {
          const token = idTokenRef.current;
          return isTokenValid(token) ? token : "";
        },
      }),
    [config.apiUrl],
  );

  const handleAuthFailure = useCallback(
    (err) => {
      clearStoredIdToken();
      idTokenRef.current = "";
      setIdToken("");
      setStudents([]);
      setRenewTarget(null);
      setDeleteTarget(null);
      setDeleteError("");
      const isForbidden = err?.code === "FORBIDDEN" || err?.status === 403;
      const msg =
        err?.message ||
        (isForbidden
          ? "Unauthorized access: this Google account is not permitted."
          : "Your session expired. Please sign in again.");
      if (isForbidden) {
        setUnauthorizedNotice(msg);
      }
      showToast(msg, "error");
    },
    [showToast],
  );

  const fetchStudents = useCallback(async () => {
    if (!config.isConfigured || !isTokenValid(idTokenRef.current)) return;

    setLoadingStudents(true);
    setLoadError("");
    try {
      const list = await api.listStudents();
      setStudents(list);
      setUnauthorizedNotice("");
    } catch (err) {
      if (err instanceof AttendanceApiError && (err.code === "UNAUTHORIZED" || err.code === "FORBIDDEN")) {
        handleAuthFailure(err);
        return;
      }
      const msg = err?.message || "Unable to load attendance records.";
      setLoadError(msg);
      showToast(msg, "error");
    } finally {
      setLoadingStudents(false);
    }
  }, [api, config.isConfigured, handleAuthFailure, showToast]);

  // Load attendance records whenever an authenticated token becomes active
  useEffect(() => {
    if (!config.isConfigured) return;
    if (!idToken || !isTokenValid(idToken)) {
      if (idToken) {
        clearStoredIdToken();
        setIdToken("");
      }
      return;
    }
    fetchStudents();
  }, [config.isConfigured, fetchStudents, idToken]);

  // Initialize Google Identity Services when signed out
  useEffect(() => {
    if (!config.isConfigured || idToken) return;

    let cancelled = false;
    setAuthError("");

    loadGoogleIdentityScript()
      .then((gsi) => {
        if (cancelled) return;
        gsi.initialize({
          client_id: config.googleClientId,
          callback: (response) => {
            const credential = response?.credential;
            if (!credential || !isTokenValid(credential)) {
              setAuthError("Could not obtain a valid Google sign-in token.");
              return;
            }
            setUnauthorizedNotice("");
            setAuthError("");
            storeIdToken(credential);
            idTokenRef.current = credential;
            setIdToken(credential);
          },
          auto_select: false,
          cancel_on_tap_outside: true,
        });

        if (googleBtnHostRef.current) {
          googleBtnHostRef.current.innerHTML = "";
          gsi.renderButton(googleBtnHostRef.current, {
            type: "standard",
            theme: "filled_black",
            size: "large",
            text: "signin_with",
            shape: "pill",
            logo_alignment: "left",
          });
        }
        setAuthReady(true);
      })
      .catch((err) => {
        if (cancelled) return;
        setAuthError(err?.message || "Failed to initialize Google Sign-In.");
      });

    return () => {
      cancelled = true;
    };
  }, [config.googleClientId, config.isConfigured, idToken]);

  // Focus input when Add form opens
  useEffect(() => {
    if (isAddOpen) {
      addInputRef.current?.focus();
    }
  }, [isAddOpen]);

  const filteredStudents = useMemo(() => {
    const query = normalizeNameForCompare(searchQuery);
    if (!query) return students;
    return students.filter((student) =>
      normalizeNameForCompare(student.studentName).includes(query),
    );
  }, [searchQuery, students]);

  const userProfile = useMemo(() => (idToken ? getTokenProfile(idToken) : null), [idToken]);

  function handleSignOut() {
    signOutGoogle();
    idTokenRef.current = "";
    setIdToken("");
    setStudents([]);
    setSearchQuery("");
    setIsAddOpen(false);
    setRenewTarget(null);
    setDeleteTarget(null);
    setDeleteError("");
    setUnauthorizedNotice("");
    showToast("Signed out.", "success");
  }

  function toggleAddForm() {
    setIsAddOpen((prev) => {
      const next = !prev;
      setAddFormError("");
      if (!next) {
        setNewCandidateName("");
      }
      return next;
    });
  }

  async function handleAddCandidateSubmit(event) {
    event.preventDefault();
    if (addingCandidate) return;

    const cleanName = newCandidateName.replace(/\s+/g, " ").trim();
    if (!cleanName) {
      setAddFormError("Please enter the candidate's name.");
      addInputRef.current?.focus();
      return;
    }

    const normalized = normalizeNameForCompare(cleanName);
    const duplicate = students.some(
      (s) => normalizeNameForCompare(s.studentName) === normalized,
    );
    if (duplicate) {
      setAddFormError(`"${cleanName}" is already in the list.`);
      addInputRef.current?.focus();
      return;
    }

    setAddingCandidate(true);
    setAddFormError("");
    try {
      const createdStudent = await api.addStudent(cleanName);
      setStudents((prev) => [...prev, createdStudent]);
      setNewCandidateName("");
      setIsAddOpen(false);
      showToast(`Added ${createdStudent.studentName}.`, "success");
      addBtnRef.current?.focus();
    } catch (err) {
      if (err instanceof AttendanceApiError && (err.code === "UNAUTHORIZED" || err.code === "FORBIDDEN")) {
        handleAuthFailure(err);
        return;
      }
      const msg = err?.message || "Failed to add candidate.";
      setAddFormError(msg);
      showToast(msg, "error");
    } finally {
      setAddingCandidate(false);
    }
  }

  async function handleMarkSlot(student, classNumber) {
    const cycleId = student.currentCycle?.cycleId;
    if (!cycleId) {
      showToast("Candidate does not have an active cycle.", "error");
      return;
    }

    const slotKey = `${student.studentId}:${classNumber}`;
    if (savingSlotKey || renewingStudentId || deletingStudentId) return;

    const previousStudents = students;
    setSavingSlotKey(slotKey);

    try {
      const updatedStudent = await api.markAttendance({
        studentId: student.studentId,
        cycleId,
        classNumber,
      });

      setStudents((prev) =>
        prev.map((item) =>
          item.studentId === updatedStudent.studentId ? updatedStudent : item,
        ),
      );
      showToast(
        `Class ${classNumber} saved for ${updatedStudent.studentName}.`,
        "success",
      );
    } catch (err) {
      setStudents(previousStudents);

      if (err instanceof AttendanceApiError && (err.code === "UNAUTHORIZED" || err.code === "FORBIDDEN")) {
        handleAuthFailure(err);
        return;
      }
      if (err instanceof AttendanceApiError && err.code === "CYCLE_MISMATCH") {
        showToast(err.message, "error");
        fetchStudents();
        return;
      }
      showToast(
        err?.message || "Failed to save attendance. Previous state restored.",
        "error",
      );
    } finally {
      setSavingSlotKey("");
    }
  }

  async function handleConfirmRenew() {
    if (!renewTarget || renewingStudentId || deletingStudentId) return;

    const target = renewTarget;
    const previousStudents = students;
    setRenewingStudentId(target.studentId);

    try {
      const renewedStudent = await api.renewCycle({
        studentId: target.studentId,
        expectedCycleId: target.currentCycle?.cycleId || "",
      });

      setStudents((prev) =>
        prev.map((item) =>
          item.studentId === renewedStudent.studentId ? renewedStudent : item,
        ),
      );
      setRenewTarget(null);
      showToast(`Attendance renewed for ${renewedStudent.studentName}.`, "success");
    } catch (err) {
      setStudents(previousStudents);

      if (err instanceof AttendanceApiError && (err.code === "UNAUTHORIZED" || err.code === "FORBIDDEN")) {
        handleAuthFailure(err);
        return;
      }
      if (err instanceof AttendanceApiError && err.code === "CYCLE_MISMATCH") {
        setRenewTarget(null);
        showToast(err.message, "error");
        fetchStudents();
        return;
      }
      showToast(
        err?.message || "Unable to renew attendance cycle. Previous state preserved.",
        "error",
      );
    } finally {
      setRenewingStudentId("");
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget || deletingStudentId || renewingStudentId) return;

    const target = deleteTarget;
    setDeletingStudentId(target.studentId);
    setDeleteError("");

    try {
      await api.deleteStudent(target.studentId);
      setStudents((prev) =>
        prev.filter((item) => item.studentId !== target.studentId),
      );
      setDeleteTarget(null);
      showToast(`Deleted ${target.studentName}.`, "success");
    } catch (err) {
      if (err instanceof AttendanceApiError && (err.code === "UNAUTHORIZED" || err.code === "FORBIDDEN")) {
        handleAuthFailure(err);
        return;
      }
      const msg =
        err?.message || "Failed to delete candidate. Candidate was kept in the list.";
      setDeleteError(msg);
      showToast(msg, "error");
    } finally {
      setDeletingStudentId("");
    }
  }

  return (
    <main className="notes-main attendance-main">
      <div className="attendance-shell">
        <header className="attendance-hero">
          <h1 className="attendance-brand-title">
            Tanmoy <span>Flute Classes</span>
          </h1>
          <div className="attendance-flourish" aria-hidden="true">
            <span className="flourish-line" />
            <span className="flourish-diamond" />
            <span className="flourish-line" />
          </div>
        </header>

        <section aria-labelledby="attendanceHeading">
          <div className="attendance-heading-bar">
            <div className="attendance-heading-group">
              <span className="attendance-heading-accent" aria-hidden="true" />
              <h2 id="attendanceHeading">Attendance</h2>
            </div>

            {idToken && config.isConfigured && (
              <button
                type="button"
                className="attendance-signout-btn"
                onClick={handleSignOut}
                title={userProfile?.email ? `Signed in as ${userProfile.email}` : "Sign out"}
                aria-label="Sign out"
              >
                <LogOut size={14} aria-hidden="true" />
                <span>Sign out</span>
              </button>
            )}
          </div>

          {!config.isConfigured ? (
            <div className="attendance-state-card" role="status">
              <AlertCircle className="state-icon" size={26} aria-hidden="true" />
              <h3>Backend setup required</h3>
              <p>
                Configure <code>VITE_ATTENDANCE_API_URL</code> and{" "}
                <code>VITE_GOOGLE_CLIENT_ID</code> in <code>.env.local</code>{" "}
                following the Google Sheets setup guide to connect your private
                attendance spreadsheet.
              </p>
            </div>
          ) : !idToken ? (
            <div className="attendance-auth-card">
              <ShieldCheck className="state-icon" size={28} aria-hidden="true" />
              <h3>Teacher Sign-In Required</h3>
              <p>
                Sign in with your authorized Google account to view and mark
                student attendance.
              </p>
              {unauthorizedNotice && (
                <p className="attendance-inline-error" role="alert">
                  {unauthorizedNotice}
                </p>
              )}
              {authError && (
                <p className="attendance-inline-error" role="alert">
                  {authError}
                </p>
              )}
              <div
                ref={googleBtnHostRef}
                className="google-signin-host"
                aria-busy={!authReady && !authError}
              />
              {!authReady && !authError && (
                <p className="auth-loading-hint">Loading Google Sign-In...</p>
              )}
            </div>
          ) : (
            <>
              <div className="attendance-toolbar">
                <div className="attendance-search-box">
                  <Search className="attendance-search-icon" size={16} aria-hidden="true" />
                  <label className="sr-only" htmlFor="candidateSearchInput">
                    Search candidates
                  </label>
                  <input
                    id="candidateSearchInput"
                    type="search"
                    className="attendance-search-input"
                    placeholder="Search candidates..."
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      className="attendance-search-clear"
                      onClick={() => setSearchQuery("")}
                      aria-label="Clear candidate search"
                    >
                      <X size={15} aria-hidden="true" />
                    </button>
                  )}
                </div>

                <button
                  ref={addBtnRef}
                  type="button"
                  className="attendance-add-btn"
                  onClick={toggleAddForm}
                  aria-expanded={isAddOpen}
                  aria-controls="addCandidatePanel"
                >
                  <Plus size={16} aria-hidden="true" />
                  <span>Add</span>
                </button>
              </div>

              {isAddOpen && (
                <form
                  id="addCandidatePanel"
                  className="add-candidate-form"
                  onSubmit={handleAddCandidateSubmit}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      setIsAddOpen(false);
                      setAddFormError("");
                      addBtnRef.current?.focus();
                    }
                  }}
                  noValidate
                >
                  <div className="add-form-row">
                    <label className="sr-only" htmlFor="newCandidateInput">
                      Candidate name
                    </label>
                    <input
                      ref={addInputRef}
                      id="newCandidateInput"
                      type="text"
                      className="add-candidate-input"
                      placeholder="Candidate full name"
                      maxLength={100}
                      value={newCandidateName}
                      disabled={addingCandidate}
                      onChange={(event) => {
                        setNewCandidateName(event.target.value);
                        if (addFormError) setAddFormError("");
                      }}
                    />
                    <div className="add-form-actions">
                      <button
                        type="submit"
                        className="add-submit-btn"
                        disabled={addingCandidate}
                      >
                        {addingCandidate ? "Saving..." : "Save"}
                      </button>
                      <button
                        type="button"
                        className="add-cancel-btn"
                        disabled={addingCandidate}
                        onClick={() => {
                          setIsAddOpen(false);
                          setNewCandidateName("");
                          setAddFormError("");
                          addBtnRef.current?.focus();
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                  {addFormError && (
                    <p className="attendance-inline-error" role="alert">
                      {addFormError}
                    </p>
                  )}
                </form>
              )}

              {loadingStudents ? (
                <div className="candidate-grid" aria-busy="true" aria-label="Loading candidates">
                  {[0, 1, 2, 3].map((idx) => (
                    <div key={idx} className="candidate-card candidate-skeleton" aria-hidden="true">
                      <div className="skeleton-line" />
                      <div className="skeleton-slots">
                        <span />
                        <span />
                        <span />
                        <span />
                      </div>
                    </div>
                  ))}
                </div>
              ) : loadError && students.length === 0 ? (
                <div className="attendance-state-card" role="alert">
                  <AlertCircle className="state-icon" size={26} aria-hidden="true" />
                  <h3>Could not load attendance</h3>
                  <p>{loadError}</p>
                  <button
                    type="button"
                    className="attendance-retry-btn"
                    onClick={fetchStudents}
                  >
                    Try Again
                  </button>
                </div>
              ) : filteredStudents.length === 0 ? (
                <div className="attendance-state-card" role="status">
                  <p className="attendance-empty-msg">
                    {students.length === 0
                      ? "No candidates added yet. Tap + Add to register your first student."
                      : `No candidates match "${searchQuery.trim()}".`}
                  </p>
                </div>
              ) : (
                <div className="candidate-grid">
                  {filteredStudents.map((student) => {
                    const slots = normalizeSlots(student.currentCycle);
                    const isRenewingThis = renewingStudentId === student.studentId;
                    const isDeletingThis = deletingStudentId === student.studentId;
                    const isMutating =
                      Boolean(savingSlotKey) ||
                      Boolean(renewingStudentId) ||
                      Boolean(deletingStudentId);

                    return (
                      <article
                        key={student.studentId}
                        className="candidate-card"
                        data-student-id={student.studentId}
                      >
                        <div className="candidate-card-header">
                          <h3 className="candidate-name">{student.studentName}</h3>
                          <div className="candidate-card-actions">
                            <button
                              type="button"
                              className="candidate-renew-btn"
                              onClick={() => setRenewTarget(student)}
                              disabled={isMutating}
                              aria-label={`Reset attendance cycle for ${student.studentName}`}
                              title={`Reset cycle for ${student.studentName}`}
                            >
                              <RefreshCw
                                size={16}
                                className={isRenewingThis ? "spin-icon" : undefined}
                                aria-hidden="true"
                              />
                            </button>
                            <button
                              type="button"
                              className="candidate-delete-btn"
                              onClick={() => {
                                setDeleteError("");
                                setDeleteTarget(student);
                              }}
                              disabled={isMutating}
                              aria-label={`Delete ${student.studentName}`}
                              title={`Delete ${student.studentName}`}
                            >
                              {isDeletingThis ? (
                                <Loader2
                                  size={16}
                                  className="spin-icon"
                                  aria-hidden="true"
                                />
                              ) : (
                                <Trash2 size={16} aria-hidden="true" />
                              )}
                            </button>
                          </div>
                        </div>

                        <div
                          className="attendance-slots"
                          role="group"
                          aria-label={`Attendance slots for ${student.studentName}`}
                        >
                          {slots.map((slot) => {
                            const slotKey = `${student.studentId}:${slot.classNumber}`;
                            const isSavingThis = savingSlotKey === slotKey;

                            if (slot.attended) {
                              return (
                                <button
                                  key={slot.classNumber}
                                  type="button"
                                  className="attendance-slot is-completed"
                                  disabled
                                  aria-label={`Class ${slot.classNumber} completed for ${student.studentName}`}
                                >
                                  <Check size={20} strokeWidth={2.75} aria-hidden="true" />
                                </button>
                              );
                            }

                            return (
                              <button
                                key={slot.classNumber}
                                type="button"
                                className={`attendance-slot is-pending${
                                  isSavingThis ? " is-saving" : ""
                                }`}
                                disabled={isMutating}
                                aria-busy={isSavingThis}
                                aria-label={`Mark class ${slot.classNumber} completed for ${student.studentName}`}
                                onClick={() => handleMarkSlot(student, slot.classNumber)}
                              >
                                {isSavingThis ? (
                                  <Loader2
                                    size={18}
                                    className="spin-icon"
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <span>{slot.classNumber}</span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </section>
      </div>

      <Dialog.Root
        open={Boolean(renewTarget)}
        onOpenChange={(open) => {
          if (!open && !renewingStudentId) {
            setRenewTarget(null);
          }
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="attendance-dialog-overlay" />
          <Dialog.Content
            className="attendance-dialog-content"
            onEscapeKeyDown={(event) => {
              if (renewingStudentId) event.preventDefault();
            }}
            onPointerDownOutside={(event) => {
              if (renewingStudentId) event.preventDefault();
            }}
          >
            <Dialog.Title className="attendance-dialog-title">
              Confirm Attendance Cycle Reset
            </Dialog.Title>
            <Dialog.Description className="attendance-dialog-desc">
              Start a new 4-class attendance cycle for{" "}
              <strong>{renewTarget?.studentName}</strong>? All four slots will
              reset to pending while their previous attendance cycle remains
              saved in history.
            </Dialog.Description>
            <div className="attendance-dialog-actions">
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="dialog-cancel-btn"
                  disabled={Boolean(renewingStudentId)}
                >
                  Cancel
                </button>
              </Dialog.Close>
              <button
                type="button"
                className="dialog-confirm-btn"
                disabled={Boolean(renewingStudentId)}
                onClick={handleConfirmRenew}
              >
                {renewingStudentId ? "Updating..." : "Confirm"}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open && !deletingStudentId) {
            setDeleteTarget(null);
            setDeleteError("");
          }
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="attendance-dialog-overlay" />
          <Dialog.Content
            className="attendance-dialog-content is-destructive-dialog"
            onEscapeKeyDown={(event) => {
              if (deletingStudentId) event.preventDefault();
            }}
            onPointerDownOutside={(event) => {
              if (deletingStudentId) event.preventDefault();
            }}
          >
            <Dialog.Title className="attendance-dialog-title">
              Delete Candidate
            </Dialog.Title>
            <Dialog.Description className="attendance-dialog-desc">
              Remove <strong>{deleteTarget?.studentName}</strong> from the
              attendance list? Deleting this candidate will remove their
              attendance information from active tracking.
            </Dialog.Description>
            {deleteError && (
              <p className="attendance-inline-error" role="alert">
                {deleteError}
              </p>
            )}
            <div className="attendance-dialog-actions">
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="dialog-cancel-btn"
                  disabled={Boolean(deletingStudentId)}
                >
                  Cancel
                </button>
              </Dialog.Close>
              <button
                type="button"
                className="dialog-delete-btn"
                disabled={Boolean(deletingStudentId)}
                onClick={handleConfirmDelete}
              >
                {deletingStudentId ? "Deleting..." : "Delete"}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <div
        className={`attendance-toast${toast ? " is-visible" : ""}${
          toast?.variant === "error" ? " is-error" : ""
        }`}
        role={toast?.variant === "error" ? "alert" : "status"}
        aria-live="polite"
      >
        {toast?.message}
      </div>
    </main>
  );
}
