import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  onSnapshot,
  query,
  orderBy
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const cfg = window.OFFICE_FIREBASE_CONFIG || {};
const isConfigured = Boolean(cfg.apiKey && cfg.projectId && cfg.authDomain);

const authView = document.getElementById("auth-view");
const appView = document.getElementById("app-view");
const loginForm = document.getElementById("login-form");
const loginEmail = document.getElementById("login-email");
const loginPassword = document.getElementById("login-password");
const loginBtn = document.getElementById("login-btn");
const authError = document.getElementById("auth-error");
const configWarning = document.getElementById("config-warning");
const currentUserEl = document.getElementById("current-user");
const logoutBtn = document.getElementById("logout-btn");
const refreshBtn = document.getElementById("refresh-btn");
const connDot = document.getElementById("conn-dot");
const staffSyncEl = document.getElementById("staff-sync");
const showDoneToggle = document.getElementById("show-done-toggle");
const doneCol = document.getElementById("done-col");
const reportsListEl = document.getElementById("reports-list");

const STATUS_LABELS = {
  working: "출근 중",
  idle: "대기 중",
  off: "퇴근"
};

const OWNER_LABELS = {
  bora: "보라",
  chalttogi: "찰떡이",
  gyuseong: "규성 님"
};

let state = {
  staff: new Map(),
  tasks: [],
  reports: [],
  authorFilter: "all",
  showDone: false
};

let unsubscribers = [];

function formatTime(value) {
  if (!value) return "-";
  let date = null;
  if (typeof value?.toDate === "function") {
    date = value.toDate();
  } else if (typeof value === "string" || typeof value === "number") {
    date = new Date(value);
  }
  if (!date || Number.isNaN(date.getTime())) return String(value);

  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${month}/${day} ${hh}:${mm}`;
}

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text == null ? "" : String(text);
  return div.innerHTML;
}

function showError(msg) {
  authError.textContent = msg;
  authError.hidden = false;
}

function clearError() {
  authError.textContent = "";
  authError.hidden = true;
}

function renderStaff() {
  const lastReportByAuthor = { bora: null, chalttogi: null };
  for (const r of state.reports) {
    if (r.author && !lastReportByAuthor[r.author]) {
      lastReportByAuthor[r.author] = r.created_at;
    }
  }

  for (const id of ["bora", "chalttogi"]) {
    const card = document.querySelector(`[data-staff-id="${id}"]`);
    if (!card) continue;
    const data = state.staff.get(id);
    const badge = card.querySelector('[data-role="badge"]');
    const textEl = card.querySelector('[data-role="text"]');
    const updatedEl = card.querySelector('[data-role="updated"]');
    const lastReportEl = card.querySelector('[data-role="last-report"]');

    const status = data?.status && STATUS_LABELS[data.status] ? data.status : "off";
    badge.className = `status-badge status-${status}`;
    badge.textContent = STATUS_LABELS[status];
    textEl.textContent = data?.status_text || "아직 등록된 상태 메시지가 없어요.";
    updatedEl.textContent = formatTime(data?.updated_at);
    lastReportEl.textContent = formatTime(lastReportByAuthor[id]);
  }
}

function renderTasks() {
  const buckets = {
    todo: [],
    doing: [],
    waiting_decision: [],
    done: []
  };

  for (const task of state.tasks) {
    const key = buckets[task.status] ? task.status : "todo";
    buckets[key].push(task);
  }

  doneCol.hidden = !state.showDone;

  for (const status of Object.keys(buckets)) {
    const listEl = document.querySelector(`[data-list-for="${status}"]`);
    const countEl = document.querySelector(`[data-count-for="${status}"]`);
    if (!listEl || !countEl) continue;

    const items = buckets[status];
    countEl.textContent = String(items.length);

    if (items.length === 0) {
      listEl.innerHTML = `<p class="empty-state">비어 있어요</p>`;
      continue;
    }

    listEl.innerHTML = items
      .map((t) => {
        const owner = OWNER_LABELS[t.owner] ? t.owner : "bora";
        const ownerLabel = OWNER_LABELS[owner] || escapeHtml(t.owner || "-");
        const taskId = escapeHtml(t.id);
        return `
          <article class="task-card" data-task-id="${taskId}">
            <div class="task-top">
              <span class="owner-tag owner-${owner}">${ownerLabel}</span>
              <span class="task-time">${escapeHtml(formatTime(t.updated_at))}</span>
            </div>
            <h4 class="task-title">${escapeHtml(t.title || "(제목 없음)")}</h4>
            ${t.note ? `<p class="task-note">${escapeHtml(t.note)}</p>` : ""}
            <div class="task-actions">
              <select class="task-status-select" data-action="status" data-task-id="${taskId}" aria-label="상태 변경">
                <option value="todo"${t.status === "todo" ? " selected" : ""}>할 일</option>
                <option value="doing"${t.status === "doing" ? " selected" : ""}>진행 중</option>
                <option value="waiting_decision"${t.status === "waiting_decision" ? " selected" : ""}>결정 대기</option>
                <option value="done"${t.status === "done" ? " selected" : ""}>완료</option>
              </select>
              ${t.status !== "done" ? `<button type="button" class="task-btn-done" data-action="done" data-task-id="${taskId}">완료</button>` : ""}
              <button type="button" class="task-btn-del" data-action="delete" data-task-id="${taskId}" title="삭제">×</button>
            </div>
          </article>
        `;
      })
      .join("");
  }
}

function renderReports() {
  const filtered =
    state.authorFilter === "all"
      ? state.reports
      : state.reports.filter((r) => r.author === state.authorFilter);

  if (filtered.length === 0) {
    reportsListEl.innerHTML = `<p class="empty-state">아직 올라온 보고가 없어요.</p>`;
    return;
  }

  reportsListEl.innerHTML = filtered
    .map((r) => {
      const author = r.author === "chalttogi" ? "chalttogi" : "bora";
      const authorLabel = author === "chalttogi" ? "찰떡이" : "보라";
      return `
        <article class="report-card">
          <div class="report-head">
            <span class="owner-tag owner-${author}">${authorLabel}</span>
            <span class="task-time">${escapeHtml(formatTime(r.created_at))}</span>
          </div>
          <h3 class="report-title">${escapeHtml(r.title || "(제목 없음)")}</h3>
          <p class="report-body">${escapeHtml(r.body || "")}</p>
        </article>
      `;
    })
    .join("");
}

function renderAll() {
  renderStaff();
  renderTasks();
  renderReports();
}

function stopListeners() {
  for (const unsub of unsubscribers) {
    try {
      unsub();
    } catch {
      // ignore
    }
  }
  unsubscribers = [];
}

function startListeners(db) {
  stopListeners();
  connDot.classList.remove("offline");
  staffSyncEl.textContent = "실시간 동기화 연결됨";

  const onListenError = (err) => {
    connDot.classList.add("offline");
    staffSyncEl.textContent = `권한 또는 연결 오류: ${err.code || err.message}`;
  };

  unsubscribers.push(
    onSnapshot(
      collection(db, "staff"),
      (snap) => {
        const next = new Map();
        snap.forEach((doc) => {
          const data = doc.data();
          next.set(data.id || doc.id, { id: data.id || doc.id, ...data });
        });
        state.staff = next;
        staffSyncEl.textContent = `최근 반영 ${formatTime(new Date())}`;
        renderStaff();
      },
      onListenError
    )
  );

  unsubscribers.push(
    onSnapshot(
      query(collection(db, "tasks"), orderBy("updated_at", "desc")),
      (snap) => {
        state.tasks = snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
        renderTasks();
      },
      onListenError
    )
  );

  unsubscribers.push(
    onSnapshot(
      query(collection(db, "reports"), orderBy("created_at", "desc")),
      (snap) => {
        state.reports = snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
        renderStaff();
        renderReports();
      },
      onListenError
    )
  );
}

// 필터/토글 UI 이벤트
document.querySelectorAll("[data-author-filter]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("[data-author-filter]").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    state.authorFilter = btn.dataset.authorFilter || "all";
    renderReports();
  });
});

showDoneToggle.addEventListener("change", () => {
  state.showDone = showDoneToggle.checked;
  renderTasks();
});

if (!isConfigured) {
  configWarning.hidden = false;
  loginBtn.disabled = true;
} else {
  const app = initializeApp(cfg);
  const auth = getAuth(app);
  const db = getFirestore(app);

  loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearError();
    loginBtn.disabled = true;
    try {
      await signInWithEmailAndPassword(auth, loginEmail.value.trim(), loginPassword.value);
      loginPassword.value = "";
    } catch (err) {
      showError(`로그인에 실패했어요. (${err.code || err.message})`);
    } finally {
      loginBtn.disabled = false;
    }
  });

  logoutBtn.addEventListener("click", async () => {
    stopListeners();
    await signOut(auth);
  });

  const taskBoard = document.getElementById("task-board");
  if (taskBoard) {
    taskBoard.addEventListener("change", async (e) => {
      const sel = e.target.closest('select[data-action="status"]');
      if (!sel) return;
      const taskId = sel.dataset.taskId;
      const nextStatus = sel.value;
      try {
        await updateDoc(doc(db, "tasks", taskId), {
          status: nextStatus,
          updated_at: new Date().toISOString()
        });
        showQuickMsg("업무 상태를 변경했어요.");
      } catch (err) {
        showQuickMsg(`상태 변경 실패: ${err.code || err.message}`, true);
      }
    });

    taskBoard.addEventListener("click", async (e) => {
      const doneBtn = e.target.closest('button[data-action="done"]');
      if (doneBtn) {
        const taskId = doneBtn.dataset.taskId;
        try {
          await updateDoc(doc(db, "tasks", taskId), {
            status: "done",
            updated_at: new Date().toISOString()
          });
          showQuickMsg("업무를 완료로 옮겼어요.");
        } catch (err) {
          showQuickMsg(`완료 처리 실패: ${err.code || err.message}`, true);
        }
        return;
      }

      const delBtn = e.target.closest('button[data-action="delete"]');
      if (delBtn) {
        const taskId = delBtn.dataset.taskId;
        if (!window.confirm("이 업무를 삭제할까요?")) return;
        try {
          await deleteDoc(doc(db, "tasks", taskId));
          showQuickMsg("업무를 삭제했어요.");
        } catch (err) {
          showQuickMsg(`삭제 실패: ${err.code || err.message}`, true);
        }
      }
    });
  }

  refreshBtn.addEventListener("click", () => {
    if (auth.currentUser) startListeners(db);
  });

  const quickMsg = document.getElementById("quick-msg");
  const showQuickMsg = (msg, isError = false) => {
    if (!quickMsg) return;
    quickMsg.textContent = msg;
    quickMsg.className = isError ? "quick-msg is-error" : "quick-msg";
    quickMsg.hidden = false;
  };

  const staffForm = document.getElementById("staff-form");
  if (staffForm) {
    staffForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const id = document.getElementById("sf-id").value;
        const status = document.getElementById("sf-status").value;
        const status_text = document.getElementById("sf-text").value.trim();
        await setDoc(doc(db, "staff", id), {
          id,
          name: id === "chalttogi" ? "찰떡이" : "보라",
          status,
          status_text,
          updated_at: new Date().toISOString()
        });
        document.getElementById("sf-text").value = "";
        showQuickMsg(`${id === "chalttogi" ? "찰떡이" : "보라"} 상태가 저장됐어요.`);
      } catch (err) {
        showQuickMsg(`상태 저장 실패: ${err.code || err.message}`, true);
      }
    });
  }

  const taskForm = document.getElementById("task-form");
  if (taskForm) {
    taskForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const title = document.getElementById("tf-title").value.trim();
        const owner = document.getElementById("tf-owner").value;
        const status = document.getElementById("tf-status").value;
        const note = document.getElementById("tf-note").value.trim();
        await addDoc(collection(db, "tasks"), {
          title,
          owner,
          status,
          note,
          updated_at: new Date().toISOString()
        });
        document.getElementById("tf-title").value = "";
        document.getElementById("tf-note").value = "";
        showQuickMsg("업무가 등록됐어요.");
      } catch (err) {
        showQuickMsg(`업무 등록 실패: ${err.code || err.message}`, true);
      }
    });
  }

  const reportForm = document.getElementById("report-form");
  if (reportForm) {
    reportForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const author = document.getElementById("rf-author").value;
        const title = document.getElementById("rf-title").value.trim();
        const body = document.getElementById("rf-body").value.trim();
        await addDoc(collection(db, "reports"), {
          author,
          title,
          body,
          created_at: new Date().toISOString()
        });
        document.getElementById("rf-title").value = "";
        document.getElementById("rf-body").value = "";
        showQuickMsg("보고가 등록됐어요.");
      } catch (err) {
        showQuickMsg(`보고 등록 실패: ${err.code || err.message}`, true);
      }
    });
  }

  onAuthStateChanged(auth, (user) => {
    if (user) {
      currentUserEl.textContent = user.email || user.uid;
      authView.hidden = true;
      appView.hidden = false;
      startListeners(db);
      renderAll();
    } else {
      stopListeners();
      authView.hidden = false;
      appView.hidden = true;
    }
  });
}
