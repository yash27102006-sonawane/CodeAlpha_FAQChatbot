document.addEventListener("DOMContentLoaded", () => {
  const sidebar = document.getElementById("sidebar");
  const sidebarBackdrop = document.getElementById("sidebar-backdrop");
  const openSidebarBtn = document.getElementById("open-sidebar-btn");
  const closeSidebarBtn = document.getElementById("close-sidebar-btn");

  const newChatBtn = document.getElementById("new-chat-btn");
  const clearChatBtn = document.getElementById("clear-chat-btn");
  const navButtons = document.querySelectorAll(".nav-item");
  const assistantView = document.getElementById("assistant-view");
  const kbView = document.getElementById("knowledge-base-view");
  const historyList = document.getElementById("chat-history-list");

  const chatMessages = document.getElementById("chat-messages");
  const chatForm = document.getElementById("chat-form");
  const userInput = document.getElementById("user-input");
  const sendBtn = document.getElementById("send-btn");

  const kbSearchInput = document.getElementById("kb-search-input");
  const kbCategoryPills = document.querySelectorAll(".kb-filter-pill");
  const kbCards = document.querySelectorAll(".kb-card");
  const kbEmptyState = document.getElementById("kb-empty-state");
  const kbAskButtons = document.querySelectorAll(".kb-ask-btn");

  const SESSIONS_KEY = "faq_ai_sessions_v1";
  const ACTIVE_SESSION_KEY = "faq_ai_active_session_v1";

  const WELCOME_TEXT =
    "Hello! I am the CodeAlpha Internship FAQ Assistant. Ask me anything about CodeAlpha, internship domains, applications, tasks, project submissions, GitHub, LinkedIn, or certificates.";

  let isWaiting = false;
  let sessions = [];
  let activeSessionId = null;
  let activeSpeechBtn = null;
  let selectedCategory = "all";

  function getCurrentTime() {
    return new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  function createSessionObject() {
    return {
      id: `conv_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      title: "New Conversation",
      messages: [
        {
          sender: "bot",
          text: WELCOME_TEXT,
          options: { timestamp: getCurrentTime() },
        },
      ],
    };
  }

  function loadSessions() {
    try {
      const parsed = JSON.parse(sessionStorage.getItem(SESSIONS_KEY) || "[]");
      if (Array.isArray(parsed) && parsed.length > 0) {
        sessions = parsed;
      } else {
        sessions = [createSessionObject()];
      }
      const savedActive = sessionStorage.getItem(ACTIVE_SESSION_KEY);
      activeSessionId = sessions.some((s) => s.id === savedActive)
        ? savedActive
        : sessions[0].id;
    } catch {
      sessions = [createSessionObject()];
      activeSessionId = sessions[0].id;
    }
  }

  function persistSessions() {
    try {
      sessionStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions));
      sessionStorage.setItem(ACTIVE_SESSION_KEY, activeSessionId);
    } catch {
      // Ignore storage quota errors
    }
  }

  function getActiveSession() {
    return sessions.find((s) => s.id === activeSessionId) || sessions[0];
  }

  function scrollToBottom() {
    chatMessages.scrollTop = chatMessages.scrollHeight;
  }

  function stopSpeaking() {
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    if (activeSpeechBtn) {
      activeSpeechBtn.classList.remove("active-speak");
      const label = activeSpeechBtn.querySelector("span");
      if (label) {
        label.textContent = "Speak";
      }
      activeSpeechBtn = null;
    }
  }

  async function copyAnswerText(text, btn) {
    const label = btn.querySelector("span");
    try {
      let copied = false;
      if (navigator.clipboard && window.isSecureContext) {
        try {
          await navigator.clipboard.writeText(text);
          copied = true;
        } catch {
          copied = false;
        }
      }
      if (!copied) {
        const temp = document.createElement("textarea");
        temp.value = text;
        temp.style.position = "fixed";
        temp.style.opacity = "0";
        document.body.appendChild(temp);
        temp.select();
        copied = document.execCommand("copy");
        temp.remove();
      }
      if (copied && label) {
        label.textContent = "Copied";
        setTimeout(() => {
          label.textContent = "Copy";
        }, 1800);
      }
    } catch {
      if (label) {
        label.textContent = "Failed";
        setTimeout(() => {
          label.textContent = "Copy";
        }, 1800);
      }
    }
  }

  function toggleSpeakAnswer(text, btn) {
    if (!("speechSynthesis" in window)) {
      const label = btn.querySelector("span");
      if (label) {
        label.textContent = "Unsupported";
        setTimeout(() => {
          label.textContent = "Speak";
        }, 1800);
      }
      return;
    }

    if (activeSpeechBtn === btn) {
      stopSpeaking();
      return;
    }

    stopSpeaking();

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "en-US";
    utterance.rate = 1;

    activeSpeechBtn = btn;
    btn.classList.add("active-speak");
    const label = btn.querySelector("span");
    if (label) {
      label.textContent = "Stop";
    }

    utterance.onend = () => stopSpeaking();
    utterance.onerror = () => stopSpeaking();

    window.speechSynthesis.speak(utterance);
  }

  function renderMessageBubble(sender, text, options = {}) {
    const row = document.createElement("div");
    row.className = `message-row ${sender}`;

    const avatar = document.createElement("div");
    avatar.className = "msg-avatar";
    avatar.setAttribute("aria-hidden", "true");
    avatar.textContent = sender === "user" ? "You" : "AI";

    const bubble = document.createElement("div");
    bubble.className = "message-bubble";

    const content = document.createElement("p");
    content.textContent = text;
    bubble.appendChild(content);

    if (sender === "bot" && options.matched && options.matchedQuestion) {
      const ref = document.createElement("div");
      ref.className = "matched-ref";
      ref.textContent = `Matched FAQ: "${options.matchedQuestion}"`;
      bubble.appendChild(ref);
    }

    const footer = document.createElement("div");
    footer.className = "message-footer";

    const meta = document.createElement("div");
    meta.className = "message-meta";

    if (sender === "bot" && options.matched && options.category) {
      const categoryPill = document.createElement("span");
      categoryPill.className = "meta-pill";
      categoryPill.textContent = options.category;
      meta.appendChild(categoryPill);
    }

    if (sender === "bot" && typeof options.confidence === "number" && options.confidence > 0) {
      const scoreSpan = document.createElement("span");
      scoreSpan.textContent = `Match: ${Math.round(options.confidence * 100)}%`;
      meta.appendChild(scoreSpan);
    }

    const timeSpan = document.createElement("span");
    timeSpan.textContent = options.timestamp || getCurrentTime();
    meta.appendChild(timeSpan);
    footer.appendChild(meta);

    if (sender === "bot") {
      const actions = document.createElement("div");
      actions.className = "msg-actions";

      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "msg-action-btn";
      copyBtn.title = "Copy answer";
      copyBtn.innerHTML = `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect width="14" height="14" x="8" y="8" rx="2" ry="2"></rect>
          <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"></path>
        </svg>
        <span>Copy</span>
      `;
      copyBtn.addEventListener("click", () => copyAnswerText(text, copyBtn));

      const speakBtn = document.createElement("button");
      speakBtn.type = "button";
      speakBtn.className = "msg-action-btn";
      speakBtn.title = "Speak answer";
      speakBtn.innerHTML = `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
          <path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>
          <path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path>
        </svg>
        <span>Speak</span>
      `;
      speakBtn.addEventListener("click", () => toggleSpeakAnswer(text, speakBtn));

      actions.appendChild(copyBtn);
      actions.appendChild(speakBtn);
      footer.appendChild(actions);
    }

    bubble.appendChild(footer);
    row.appendChild(avatar);
    row.appendChild(bubble);

    chatMessages.appendChild(row);
    scrollToBottom();
  }

  function renderActiveConversation() {
    stopSpeaking();
    const session = getActiveSession();
    chatMessages.innerHTML = "";
    session.messages.forEach((msg) => {
      renderMessageBubble(msg.sender, msg.text, msg.options || {});
    });
  }

  function renderHistorySidebar() {
    historyList.innerHTML = "";
    const hasConversations = sessions.some((s) => s.messages.length > 1 || s.id === activeSessionId);

    if (!hasConversations) {
      const empty = document.createElement("div");
      empty.className = "history-empty";
      empty.textContent = "No conversations yet.";
      historyList.appendChild(empty);
      return;
    }

    sessions.forEach((session) => {
      const itemBtn = document.createElement("button");
      itemBtn.type = "button";
      itemBtn.className = `history-item${session.id === activeSessionId ? " active" : ""}`;
      itemBtn.title = session.title;
      itemBtn.innerHTML = `
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
        </svg>
      `;
      const titleSpan = document.createElement("span");
      titleSpan.className = "history-item-title";
      titleSpan.textContent = session.title;
      itemBtn.appendChild(titleSpan);

      itemBtn.addEventListener("click", () => {
        if (isWaiting) {
          return;
        }
        activeSessionId = session.id;
        persistSessions();
        switchView("assistant");
        renderActiveConversation();
        renderHistorySidebar();
        closeSidebar();
      });

      historyList.appendChild(itemBtn);
    });
  }

  function addMessageToSession(sender, text, options = {}) {
    const session = getActiveSession();
    const timestamp = getCurrentTime();
    const entryOptions = { ...options, timestamp };

    if (sender === "user" && session.title === "New Conversation") {
      session.title = text.length > 34 ? `${text.slice(0, 34)}...` : text;
    }

    session.messages.push({ sender, text, options: entryOptions });
    persistSessions();
    renderMessageBubble(sender, text, entryOptions);
    renderHistorySidebar();
  }

  function showLoadingIndicator() {
    const row = document.createElement("div");
    row.id = "loading-indicator";
    row.className = "message-row bot";

    const avatar = document.createElement("div");
    avatar.className = "msg-avatar";
    avatar.setAttribute("aria-hidden", "true");
    avatar.textContent = "AI";

    const bubble = document.createElement("div");
    bubble.className = "message-bubble";
    bubble.setAttribute("aria-label", "FAQ Assistant is typing");

    const dots = document.createElement("div");
    dots.className = "typing-dots";
    dots.innerHTML = "<span></span><span></span><span></span>";

    bubble.appendChild(dots);
    row.appendChild(avatar);
    row.appendChild(bubble);
    chatMessages.appendChild(row);
    scrollToBottom();
  }

  function removeLoadingIndicator() {
    const loader = document.getElementById("loading-indicator");
    if (loader) {
      loader.remove();
    }
  }

  function setBusyState(busy) {
    isWaiting = busy;
    sendBtn.disabled = busy;
    userInput.disabled = busy;
  }

  async function sendMessage(messageText) {
    const trimmed = messageText.trim();
    if (!trimmed || isWaiting) {
      return;
    }

    switchView("assistant");
    addMessageToSession("user", trimmed);
    userInput.value = "";
    setBusyState(true);
    showLoadingIndicator();

    try {
      const response = await fetch("/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ message: trimmed }),
      });

      const data = await response.json();
      removeLoadingIndicator();

      if (!response.ok) {
        addMessageToSession(
          "bot",
          data.error || "Sorry, something went wrong. Please try again."
        );
      } else {
        addMessageToSession("bot", data.reply, {
          matched: data.matched,
          matchedQuestion: data.matched_question,
          category: data.category,
          confidence: data.confidence,
        });
      }
    } catch {
      removeLoadingIndicator();
      addMessageToSession(
        "bot",
        "Unable to reach the server right now. Please make sure the Flask server is running."
      );
    } finally {
      setBusyState(false);
      userInput.focus();
    }
  }

  function startNewConversation() {
    if (isWaiting) {
      return;
    }
    const current = getActiveSession();
    // Reuse current session if it has no user messages yet
    if (current && current.messages.length <= 1) {
      switchView("assistant");
      closeSidebar();
      userInput.focus();
      return;
    }

    const fresh = createSessionObject();
    sessions.unshift(fresh);
    activeSessionId = fresh.id;
    persistSessions();
    switchView("assistant");
    renderActiveConversation();
    renderHistorySidebar();
    closeSidebar();
    userInput.focus();
  }

  function clearCurrentConversation() {
    if (isWaiting) {
      return;
    }
    stopSpeaking();
    const session = getActiveSession();
    session.title = "New Conversation";
    session.messages = [
      {
        sender: "bot",
        text: WELCOME_TEXT,
        options: { timestamp: getCurrentTime() },
      },
    ];
    persistSessions();
    renderActiveConversation();
    renderHistorySidebar();
    userInput.value = "";
    userInput.focus();
  }

  function switchView(viewName) {
    navButtons.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.view === viewName);
    });

    if (viewName === "knowledge-base") {
      assistantView.classList.remove("active");
      assistantView.hidden = true;
      kbView.hidden = false;
      kbView.classList.add("active");
    } else {
      kbView.classList.remove("active");
      kbView.hidden = true;
      assistantView.hidden = false;
      assistantView.classList.add("active");
    }
  }

  function filterKnowledgeBase() {
    const term = (kbSearchInput ? kbSearchInput.value : "").trim().toLowerCase();
    let visibleCount = 0;

    kbCards.forEach((card) => {
      const cat = card.getAttribute("data-category") || "";
      const haystack = card.getAttribute("data-search") || "";
      const matchesCat = selectedCategory === "all" || cat === selectedCategory;
      const matchesSearch = !term || haystack.includes(term);

      if (matchesCat && matchesSearch) {
        card.style.display = "flex";
        visibleCount += 1;
      } else {
        card.style.display = "none";
      }
    });

    if (kbEmptyState) {
      kbEmptyState.hidden = visibleCount > 0;
    }
  }

  function openSidebar() {
    sidebar.classList.add("open");
    sidebarBackdrop.classList.add("visible");
  }

  function closeSidebar() {
    sidebar.classList.remove("open");
    sidebarBackdrop.classList.remove("visible");
  }

  // Event Bindings
  chatForm.addEventListener("submit", (event) => {
    event.preventDefault();
    sendMessage(userInput.value);
  });

  userInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      sendMessage(userInput.value);
    }
  });

  newChatBtn.addEventListener("click", startNewConversation);
  clearChatBtn.addEventListener("click", clearCurrentConversation);

  navButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      switchView(btn.dataset.view);
      closeSidebar();
    });
  });

  if (kbSearchInput) {
    kbSearchInput.addEventListener("input", filterKnowledgeBase);
  }

  kbCategoryPills.forEach((pill) => {
    pill.addEventListener("click", () => {
      kbCategoryPills.forEach((p) => p.classList.remove("active"));
      pill.classList.add("active");
      selectedCategory = pill.getAttribute("data-category") || "all";
      filterKnowledgeBase();
    });
  });

  kbAskButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const question = btn.getAttribute("data-question");
      if (question) {
        sendMessage(question);
      }
    });
  });

  if (openSidebarBtn) {
    openSidebarBtn.addEventListener("click", openSidebar);
  }
  if (closeSidebarBtn) {
    closeSidebarBtn.addEventListener("click", closeSidebar);
  }
  if (sidebarBackdrop) {
    sidebarBackdrop.addEventListener("click", closeSidebar);
  }

  // Initialize dashboard
  loadSessions();
  renderActiveConversation();
  renderHistorySidebar();
});
