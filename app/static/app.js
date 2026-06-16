const app = document.querySelector("#app");

const state = {
  login: null,
  sessionId: localStorage.getItem("tourdesk_session"),
  screen: "login",
  authMethod: "email",
  role: "client",
  tab: "overview",
  data: null,
  otpSent: false,
  devOtp: "",
};

const icons = {
  overview: "[]",
  people: "@",
  documents: "#",
  chat: ">",
  support: "!",
  itinerary: "*",
};

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(body.detail || "Something went wrong");
  }
  return body;
}

function render() {
  if (!state.sessionId || state.screen === "login") {
    renderLogin();
    return;
  }

  if (state.screen === "join") {
    renderJoin();
    return;
  }

  renderDashboard();
}

function renderLogin(error = "") {
  const needsOtp = state.authMethod === "email" || state.authMethod === "phone";
  app.innerHTML = `
    <section class="auth-shell">
      <aside class="brand-panel">
        <div class="brand-mark">TD</div>
        <div>
          <h1>TourDesk</h1>
          <p>Private tour operations for guides, agents, and clients.</p>
        </div>
      </aside>
      <section class="auth-card">
        <p class="eyebrow">Secure access</p>
        <h2>Login to your tour workspace</h2>
        <p class="muted">${needsOtp ? "Email and phone login require OTP verification." : "Continue with your Google account for this prototype."}</p>
        <div class="segmented">
          ${["email", "phone", "google"].map((method) => `
            <button class="segment ${state.authMethod === method ? "active" : ""}" data-method="${method}" type="button">
              ${method[0].toUpperCase() + method.slice(1)}
            </button>
          `).join("")}
        </div>
        <form id="loginForm">
          <div class="field">
            <label>Name</label>
            <input name="name" autocomplete="name" required />
          </div>
          <div class="field">
            <label>${state.authMethod === "phone" ? "Phone number" : state.authMethod === "google" ? "Google account" : "Email address"}</label>
            <input name="identity" autocomplete="${state.authMethod === "phone" ? "tel" : "email"}" required />
          </div>
          ${needsOtp ? `
            <button class="ghost-btn full" id="otpBtn" type="button">${state.otpSent ? "Resend OTP" : "Send OTP"}</button>
            ${state.devOtp ? `<div class="otp-note">Local test OTP: <strong>${escapeHtml(state.devOtp)}</strong></div>` : ""}
            <div class="field">
              <label>OTP</label>
              <input name="otp" inputmode="numeric" maxlength="6" ${state.otpSent ? "required" : "disabled"} />
            </div>
          ` : ""}
          <button class="primary-btn">${needsOtp ? "Verify and continue" : "Continue"}</button>
          ${error ? `<div class="error">${escapeHtml(error)}</div>` : ""}
        </form>
      </section>
    </section>
  `;

  document.querySelectorAll("[data-method]").forEach((button) => {
    button.addEventListener("click", () => {
      state.authMethod = button.dataset.method;
      state.otpSent = false;
      state.devOtp = "";
      renderLogin();
    });
  });

  document.querySelector("#otpBtn")?.addEventListener("click", async () => {
    const form = new FormData(document.querySelector("#loginForm"));
    try {
      const result = await api("/api/auth/request-otp", {
        method: "POST",
        body: JSON.stringify({
          method: state.authMethod,
          identity: form.get("identity"),
        }),
      });
      state.otpSent = true;
      state.devOtp = result.dev_otp;
      renderLogin();
    } catch (err) {
      renderLogin(err.message);
    }
  });

  document.querySelector("#loginForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (needsOtp && !state.otpSent) {
      renderLogin("Send OTP first.");
      return;
    }

    try {
      const result = await api("/api/login", {
        method: "POST",
        body: JSON.stringify({
          method: state.authMethod,
          name: form.get("name"),
          identity: form.get("identity"),
          otp: needsOtp ? form.get("otp") : null,
        }),
      });
      state.login = result.profile;
      state.sessionId = result.session_id;
      localStorage.setItem("tourdesk_session", state.sessionId);
      state.screen = "join";
      state.otpSent = false;
      state.devOtp = "";
      render();
    } catch (err) {
      renderLogin(err.message);
    }
  });
}

function renderJoin(error = "") {
  app.innerHTML = `
    <section class="auth-shell">
      <aside class="brand-panel">
        <div class="brand-mark">TD</div>
        <div>
          <h1>Join group</h1>
          <p>Guides can create a group ID. Clients can join after the guide creates it.</p>
        </div>
      </aside>
      <section class="auth-card">
        <p class="eyebrow">Role setup</p>
        <h2>Are you a client or a guide?</h2>
        <div class="role-grid">
          <button class="role-card ${state.role === "client" ? "active" : ""}" data-role="client" type="button">Client</button>
          <button class="role-card ${state.role === "guide" ? "active" : ""}" data-role="guide" type="button">Guide</button>
        </div>
        <form id="joinForm">
          <div class="field">
            <label>Group ID</label>
            <input name="group_id" required />
          </div>
          <button class="primary-btn">${state.role === "guide" ? "Create / enter group" : "Enter tour group"}</button>
          ${error ? `<div class="error">${escapeHtml(error)}</div>` : ""}
        </form>
      </section>
    </section>
  `;

  document.querySelectorAll("[data-role]").forEach((button) => {
    button.addEventListener("click", () => {
      state.role = button.dataset.role;
      renderJoin();
    });
  });

  document.querySelector("#joinForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      state.data = await api("/api/join", {
        method: "POST",
        body: JSON.stringify({
          session_id: state.sessionId,
          role: state.role,
          group_id: form.get("group_id"),
          profile: state.login,
        }),
      });
      state.screen = "dashboard";
      render();
    } catch (err) {
      renderJoin(err.message);
    }
  });
}

async function refresh() {
  state.data = await api(`/api/state/${state.sessionId}`);
  renderDashboard();
}

function renderDashboard() {
  const data = state.data;
  const user = data.user;
  const nav = [
    ["overview", "Overview"],
    ["people", user.role === "guide" ? "Clients" : "Guide"],
    ["documents", "Documents"],
    ["chat", "Chat"],
    ["support", "Support"],
    ["itinerary", "Plan"],
  ];

  app.innerHTML = `
    <section class="shell">
      <aside class="sidebar">
        <div class="side-brand">
          <div class="brand-mark">TD</div>
          <div>
            <strong>TourDesk</strong>
            <div class="muted">${escapeHtml(data.group.id)}</div>
          </div>
        </div>
        <nav class="nav">
          ${nav.map(([id, label]) => `
            <button class="${state.tab === id ? "active" : ""}" data-tab="${id}">
              <span>${icons[id]}</span><span>${label}</span>
            </button>
          `).join("")}
        </nav>
      </aside>
      <section class="main">
        <header class="topbar">
          <div>
            <p class="eyebrow">${escapeHtml(data.group.destination)}</p>
            <h2>${escapeHtml(data.group.name)}</h2>
          </div>
          <div class="top-actions">
            <button class="ghost-btn" id="refreshBtn">Refresh</button>
            <button class="icon-btn" id="logoutBtn" title="Logout">X</button>
            <div class="avatar orange">${escapeHtml(user.avatar)}</div>
          </div>
        </header>
        ${renderTab()}
      </section>
    </section>
  `;

  document.querySelectorAll("[data-tab]").forEach((button) => {
    button.addEventListener("click", () => {
      state.tab = button.dataset.tab;
      renderDashboard();
    });
  });
  document.querySelector("#logoutBtn").addEventListener("click", () => {
    localStorage.removeItem("tourdesk_session");
    Object.assign(state, {
      sessionId: null,
      data: null,
      login: null,
      screen: "login",
      tab: "overview",
      otpSent: false,
      devOtp: "",
    });
    render();
  });
  document.querySelector("#refreshBtn").addEventListener("click", refresh);
  attachTabHandlers();
}

function renderTab() {
  if (state.tab === "people") return renderPeople();
  if (state.tab === "documents") return renderDocuments();
  if (state.tab === "chat") return renderChat();
  if (state.tab === "support") return renderSupport();
  if (state.tab === "itinerary") return renderItinerary();
  return renderOverview();
}

function renderOverview() {
  const data = state.data;
  return `
    <div class="grid">
      ${metric("Clients", data.clients.length, "Active members in the group")}
      ${metric("Documents", data.documents.length, "Tickets, hotels, and vouchers")}
      ${metric("Support", data.tickets.length, "Company requests and complaints")}
      <section class="panel span-7">
        <h3>Today</h3>
        ${renderTimeline(data.itinerary)}
      </section>
      <section class="panel span-5">
        <h3>Emergency contacts</h3>
        <div class="list">
          ${data.emergency.map((item) => `
            <div class="item">
              <div class="item-main">
                <strong>${escapeHtml(item.label)}</strong>
                <span class="muted">${escapeHtml(item.value)}</span>
              </div>
            </div>
          `).join("")}
        </div>
      </section>
    </div>
  `;
}

function metric(title, value, text) {
  return `
    <section class="panel span-4 metric">
      <div>
        <p class="eyebrow">${title}</p>
        <strong>${value}</strong>
      </div>
      <span class="muted">${text}</span>
    </section>
  `;
}

function renderPeople() {
  const data = state.data;
  if (data.user.role === "client") {
    const guide = data.guide;
    return `
      <section class="panel span-12">
        <h3>Your tour guide</h3>
        <div class="list">
          ${guide ? `
            <div class="item">
              <div class="avatar">${escapeHtml(guide.avatar)}</div>
              <div class="item-main">
                <strong>${escapeHtml(guide.name)}</strong>
                <span class="muted">${escapeHtml(guide.phone || "Phone not added")}</span>
                <span class="muted">${escapeHtml(guide.identity)}</span>
              </div>
              <button class="ghost-btn" data-tab="chat">Message</button>
            </div>
          ` : `<p class="muted">No guide has joined this group yet.</p>`}
        </div>
      </section>
    `;
  }

  return `
    <section class="panel span-12">
      <h3>Logged-in clients</h3>
      <div class="list">
        ${data.clients.length ? data.clients.map((client) => `
          <div class="item">
            <div class="avatar">${escapeHtml(client.avatar)}</div>
            <div class="item-main">
              <strong>${escapeHtml(client.name)}</strong>
              <span class="muted">${escapeHtml(client.phone || client.identity)}</span>
            </div>
            <span class="pill">Client</span>
          </div>
        `).join("") : `<p class="muted">No clients have joined yet.</p>`}
      </div>
    </section>
  `;
}

function renderDocuments() {
  const data = state.data;
  return `
    <div class="grid">
      <section class="panel span-5">
        <h3>Add travel document</h3>
        <form id="documentForm" class="form-grid">
          <div class="field"><label>Title</label><input name="title" required /></div>
          <div class="field"><label>Category</label><select name="category"><option>Flight</option><option>Hotel</option><option>Train</option><option>Bus</option><option>ID Proof</option><option>Insurance</option></select></div>
          <div class="field wide"><label>Reference</label><input name="reference" required /></div>
          <div class="field wide"><label>Travel date</label><input name="travel_date" required /></div>
          <button class="primary-btn wide">Save document</button>
        </form>
      </section>
      <section class="panel span-7">
        <h3>Group documents</h3>
        <div class="list">
          ${data.documents.length ? data.documents.map((doc) => `
            <div class="item">
              <span class="pill">${escapeHtml(doc.category)}</span>
              <div class="item-main">
                <strong>${escapeHtml(doc.title)}</strong>
                <span class="muted">${escapeHtml(doc.reference)} - ${escapeHtml(doc.travel_date)} - ${escapeHtml(doc.owner_name)}</span>
              </div>
            </div>
          `).join("") : `<p class="muted">No documents added yet.</p>`}
        </div>
      </section>
    </div>
  `;
}

function renderChat() {
  const data = state.data;
  return `
    <section class="panel chat">
      <div class="messages" id="messages">
        ${data.messages.length ? data.messages.map((message) => `
          <div class="bubble ${message.user_id === data.user.id ? "mine" : ""}">
            <strong>${escapeHtml(message.sender_name)} - ${escapeHtml(message.sender_role)}</strong>
            ${escapeHtml(message.body)}
          </div>
        `).join("") : `<p class="muted">No messages yet.</p>`}
      </div>
      <form id="messageForm" class="chat-form">
        <input name="body" placeholder="Message the tour group" required />
        <button class="icon-btn" title="Send">Go</button>
      </form>
    </section>
  `;
}

function renderSupport() {
  const data = state.data;
  return `
    <div class="grid">
      <section class="panel span-5">
        <h3>Contact company</h3>
        <form id="supportForm" class="form-grid">
          <div class="field wide"><label>Subject</label><input name="subject" required /></div>
          <div class="field wide"><label>Priority</label><select name="priority"><option>low</option><option>medium</option><option>high</option><option>urgent</option></select></div>
          <div class="field wide"><label>Description</label><textarea name="description" required></textarea></div>
          <button class="primary-btn wide">Submit request</button>
        </form>
      </section>
      <section class="panel span-7">
        <h3>Requests</h3>
        <div class="list">
          ${data.tickets.length ? data.tickets.map((ticket) => `
            <div class="item">
              <span class="pill ${escapeHtml(ticket.priority)}">${escapeHtml(ticket.priority)}</span>
              <div class="item-main">
                <strong>${escapeHtml(ticket.subject)}</strong>
                <span class="muted">${escapeHtml(ticket.description)} - ${escapeHtml(ticket.owner_name)} - ${escapeHtml(ticket.status)}</span>
              </div>
            </div>
          `).join("") : `<p class="muted">No support requests yet.</p>`}
        </div>
      </section>
    </div>
  `;
}

function renderItinerary() {
  return `
    <section class="panel span-12">
      <h3>Tour plan</h3>
      ${renderTimeline(state.data.itinerary)}
    </section>
  `;
}

function renderTimeline(items) {
  return `
    <div class="timeline">
      ${items.map((item) => `
        <div class="timeline-item">
          <div class="time">${escapeHtml(item.time)}</div>
          <div class="item-main">
            <strong>${escapeHtml(item.title)}</strong>
            <span class="muted">${escapeHtml(item.place)}</span>
          </div>
        </div>
      `).join("")}
    </div>
  `;
}

function attachTabHandlers() {
  const documentForm = document.querySelector("#documentForm");
  if (documentForm) {
    documentForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      state.data = await api("/api/documents", {
        method: "POST",
        body: JSON.stringify({
          session_id: state.sessionId,
          title: form.get("title"),
          category: form.get("category"),
          reference: form.get("reference"),
          travel_date: form.get("travel_date"),
        }),
      });
      renderDashboard();
    });
  }

  const messageForm = document.querySelector("#messageForm");
  if (messageForm) {
    messageForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      state.data = await api("/api/messages", {
        method: "POST",
        body: JSON.stringify({ session_id: state.sessionId, body: form.get("body") }),
      });
      renderDashboard();
      document.querySelector("#messages")?.scrollTo(0, 999999);
    });
    document.querySelector("#messages")?.scrollTo(0, 999999);
  }

  const supportForm = document.querySelector("#supportForm");
  if (supportForm) {
    supportForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      state.data = await api("/api/support", {
        method: "POST",
        body: JSON.stringify({
          session_id: state.sessionId,
          subject: form.get("subject"),
          priority: form.get("priority"),
          description: form.get("description"),
        }),
      });
      renderDashboard();
    });
  }
}

async function boot() {
  if (!state.sessionId) {
    renderLogin();
    return;
  }

  try {
    state.data = await api(`/api/state/${state.sessionId}`);
    state.screen = "dashboard";
    renderDashboard();
  } catch {
    localStorage.removeItem("tourdesk_session");
    state.sessionId = null;
    state.screen = "login";
    renderLogin();
  }
}

boot();
