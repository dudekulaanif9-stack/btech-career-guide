/* B.Tech Career Guide – frontend logic (vanilla ES6+) */
(function () {
  "use strict";

  const MAX_TITLE_LENGTH = 120;
  const REQUEST_TIMEOUT_MS = 90000;

  const MODES = {
    stream: {
      category: "Stream",
      kindLabel: "B.Tech Stream",
      noun: "stream",
      placeholderTitle: "Pick a stream to explore career roles",
      placeholderText: "Select your B.Tech stream from the list, or enter your own, to see the job roles it unlocks.",
      items: [
        "Computer Science and Engineering (CSE)",
        "Artificial Intelligence & Machine Learning (AI & ML)",
        "Data Science",
        "Electronics and Communication Engineering (ECE)",
        "Electrical and Electronics Engineering (EEE)",
        "Mechanical Engineering",
        "Civil Engineering",
        "Information Technology (IT)",
        "Aerospace Engineering",
        "Biotechnology",
        "Chemical Engineering",
        "Robotics & Automation"
      ]
    },
    role: {
      category: "Job Role",
      kindLabel: "Target Job Role",
      noun: "job role",
      placeholderTitle: "Pick a job role to begin",
      placeholderText: "Select a job role from the list, or enter your own, to get the step-by-step skill roadmap.",
      items: [
        "Full-Stack Developer",
        "Machine Learning Engineer",
        "Data Analyst",
        "Data Scientist",
        "Embedded Systems Engineer",
        "VLSI Design Engineer",
        "Cloud Engineer",
        "DevOps Engineer",
        "Cybersecurity Analyst",
        "Robotics Engineer",
        "Power Systems Engineer",
        "Structural Design Engineer"
      ]
    }
  };

  const state = {
    activeMode: "stream",
    loading: false,
    loadingMode: null,
    loadingType: null, // "roles" | "roadmap"
    pendingTitle: null,
    pdfBusy: false,
    modes: {
      stream: {
        query: "",
        selected: null,
        streamRoles: null, // { valid, stream, roles }
        selectedRoleTitle: null,
        roadmap: null,
        open: new Set()
      },
      role: {
        query: "",
        selected: null,
        roadmap: null,
        open: new Set()
      }
    }
  };

  class ApiError extends Error {}

  // ---- DOM helpers ------------------------------------------------------
  const $ = (id) => document.getElementById(id);

  function el(tag, options, children) {
    const node = document.createElement(tag);
    const opts = options || {};
    if (opts.className) node.className = opts.className;
    if (opts.text !== undefined) node.textContent = opts.text;
    if (opts.attrs) {
      Object.keys(opts.attrs).forEach((key) => node.setAttribute(key, opts.attrs[key]));
    }
    (children || []).forEach((child) => node.appendChild(child));
    return node;
  }

  const ui = {
    results: $("results"),
    alert: $("alert"),
    alertText: $("alert-text"),
    alertClose: $("alert-close"),
    placeholder: $("state-placeholder"),
    placeholderTitle: $("placeholder-title"),
    placeholderText: $("placeholder-text"),
    loading: $("state-loading"),
    loadingText: $("loading-text"),
    invalid: $("state-invalid"),
    invalidText: $("invalid-text"),
    roadmap: $("roadmap"),
    roadmapKind: $("roadmap-kind"),
    roadmapTitle: $("roadmap-title"),
    roadmapCount: $("roadmap-count"),
    skills: $("skills"),
    expandAll: $("expand-all"),
    collapseAll: $("collapse-all"),
    download: $("download-pdf"),
    tabs: Array.from(document.querySelectorAll(".tab")),
    panels: Array.from(document.querySelectorAll(".panel"))
  };

  // Dynamic container for Stream -> Job Roles view (injected above #roadmap)
  const rolesSection = el("section", { className: "stream-roles-view", attrs: { id: "stream-roles", hidden: "" } });
  ui.roadmap.parentNode.insertBefore(rolesSection, ui.roadmap);

  let renderedKey = null;

  // ---- Alerts -----------------------------------------------------------
  function showAlert(message) {
    ui.alertText.textContent = message;
    ui.alert.hidden = false;
  }

  function hideAlert() {
    ui.alert.hidden = true;
    ui.alertText.textContent = "";
  }

  // ---- Picker lists & unified search ------------------------------------
  function renderList(modeKey) {
    const cfg = MODES[modeKey];
    const m = state.modes[modeKey];
    const list = $("list-" + modeKey);
    const empty = $("empty-" + modeKey);
    const rawQuery = m.query.replace(/\s+/g, " ").trim();
    const query = rawQuery.toLowerCase();
    const matches = cfg.items.filter((item) => item.toLowerCase().includes(query));

    list.textContent = "";
    matches.forEach((item) => {
      const button = el("button", {
        className: "option-btn",
        text: item,
        attrs: { type: "button", "aria-pressed": String(m.selected === item) }
      });
      button.disabled = state.loading;
      button.addEventListener("click", () => {
        if (modeKey === "stream") {
          fetchStreamRoles(item);
        } else {
          generateRoadmap("role", item);
        }
      });
      list.appendChild(el("li", {}, [button]));
    });

    list.hidden = matches.length === 0;

    empty.textContent = "";
    if (matches.length === 0 && rawQuery) {
      const label = modeKey === "stream"
        ? "Search \"" + rawQuery + "\" as a custom B.Tech stream →"
        : "Generate roadmap for \"" + rawQuery + "\" →";
      const customBtn = el("button", {
        className: "custom-entry-btn",
        text: label,
        attrs: { type: "button" }
      });
      customBtn.disabled = state.loading;
      customBtn.addEventListener("click", () => {
        if (modeKey === "stream") {
          fetchStreamRoles(rawQuery);
        } else {
          generateRoadmap("role", rawQuery);
        }
      });
      empty.appendChild(customBtn);
      empty.hidden = false;
    } else {
      empty.hidden = true;
    }
  }

  function updateControls() {
    document.querySelectorAll(".option-btn, .custom-entry-btn").forEach((b) => {
      b.disabled = state.loading;
    });
    ui.download.disabled = state.loading || state.pdfBusy;
    ui.download.textContent = state.pdfBusy ? "Preparing PDF…" : "Download PDF";
  }

  // ---- Mode switching ---------------------------------------------------
  function setActiveMode(modeKey) {
    state.activeMode = modeKey;
    renderedKey = null;
    render();
  }

  function onTabKeydown(event) {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const keys = Object.keys(MODES);
    const index = keys.indexOf(state.activeMode);
    const next = keys[(index + (event.key === "ArrowRight" ? 1 : -1) + keys.length) % keys.length];
    setActiveMode(next);
    $("tab-" + next).focus();
  }

  // ---- Rendering --------------------------------------------------------
  function render() {
    const modeKey = state.activeMode;
    const cfg = MODES[modeKey];
    const m = state.modes[modeKey];

    ui.tabs.forEach((tab) => {
      const active = tab.dataset.mode === modeKey;
      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
    });
    ui.panels.forEach((panel) => { panel.hidden = panel.dataset.mode !== modeKey; });

    const loadingHere = state.loading && state.loadingMode === modeKey;
    const hasStreamRoles = modeKey === "stream" && Boolean(m.streamRoles);
    const roadmap = m.roadmap;
    const hasAnyContent = hasStreamRoles || Boolean(roadmap);

    ui.placeholderTitle.textContent = cfg.placeholderTitle;
    ui.placeholderText.textContent = cfg.placeholderText;
    ui.placeholder.hidden = loadingHere || hasAnyContent;

    ui.loading.hidden = !loadingHere;
    if (loadingHere) {
      ui.loadingText.textContent = state.loadingType === "roles"
        ? "Finding career job roles for “" + (state.pendingTitle || "this stream") + "”…"
        : "Building the skill roadmap for “" + (state.pendingTitle || "your selection") + "”…";
    } else {
      ui.loadingText.textContent = "";
    }

    // Invalid state (either invalid stream or invalid roadmap)
    const invalidStream = modeKey === "stream" && m.streamRoles && !m.streamRoles.valid && !roadmap;
    const invalidRoadmap = Boolean(roadmap && !roadmap.valid);
    ui.invalid.hidden = loadingHere || !(invalidStream || invalidRoadmap);
    if (invalidStream) {
      ui.invalidText.textContent =
        "“" + m.streamRoles.requested + "” doesn’t look like a valid B.Tech stream. Check the spelling or try a different stream.";
    } else if (invalidRoadmap) {
      ui.invalidText.textContent =
        "“" + roadmap.requested + "” doesn’t look like a valid " + cfg.noun + ". Check the spelling or try a different " + cfg.noun + ".";
    }

    // Stream -> Job Roles cards view
    const showRolesView = !loadingHere && modeKey === "stream" && m.streamRoles && m.streamRoles.valid && !roadmap;
    rolesSection.hidden = !showRolesView;
    if (showRolesView) {
      const key = "roles:" + m.streamRoles.stream;
      if (renderedKey !== key) {
        renderStreamRoles(m.streamRoles);
        renderedKey = key;
      }
    }

    // Roadmap view
    const showRoadmap = !loadingHere && Boolean(roadmap && roadmap.valid);
    ui.roadmap.hidden = !showRoadmap;
    if (showRoadmap) {
      const key = "roadmap:" + modeKey + ":" + roadmap.title + ":" + (m.selected || "");
      if (renderedKey !== key) {
        renderRoadmap(roadmap, m, cfg, modeKey);
        renderedKey = key;
      }
    }

    renderList("stream");
    renderList("role");
    updateControls();
  }

  function renderStreamRoles(data) {
    rolesSection.textContent = "";

    const mobileBack = el("button", {
      className: "mobile-back-btn",
      text: "← Back",
      attrs: { type: "button" }
    });
    mobileBack.addEventListener("click", () => {
      if (window.__mobileNav) {
        window.__mobileNav.goBackTo("stream-list");
      }
    });

    const isMobile = window.matchMedia("(max-width: 880px)").matches;
    const subtitleText = isMobile
      ? "Explore career opportunities in this stream"
      : data.roles.length + " career job roles unlocked by this stream — click any role to view its step-by-step skill roadmap";

    const header = el("div", { className: "roadmap-head" }, [
      el("div", {}, [
        el("p", { className: "roadmap-kind", text: "B.Tech Stream • Career Paths" }),
        el("h2", { className: "roadmap-title", text: data.stream }),
        el("p", { className: "muted", text: subtitleText })
      ])
    ]);

    const grid = el("div", { className: "roles-grid" });

    data.roles.forEach((role) => {
      const cardChildren = [];

      if (role.domain) {
        cardChildren.push(el("span", { className: "role-domain", text: role.domain }));
      }
      cardChildren.push(el("h3", { className: "role-card-title", text: role.role_title }));

      if (role.summary) {
        cardChildren.push(el("p", { className: "role-card-summary", text: role.summary }));
      }

      if (Array.isArray(role.key_skills) && role.key_skills.length > 0) {
        const tags = role.key_skills.map((sk) => el("span", { className: "resource-tag", text: sk }));
        cardChildren.push(el("div", { className: "resource-tags" }, tags));
      }

      const cta = el("button", {
        className: "btn btn-primary role-card-btn",
        text: "View Skill Roadmap →",
        attrs: { type: "button" }
      });
      cta.addEventListener("click", () => generateRoadmap("stream", role.role_title));
      cardChildren.push(cta);

      const card = el("article", { className: "role-card" }, cardChildren);
      grid.appendChild(card);
    });

    rolesSection.appendChild(mobileBack);
    rolesSection.appendChild(header);
    rolesSection.appendChild(grid);
  }

  function renderRoadmap(roadmap, m, cfg, modeKey) {
    const existingBack = ui.roadmap.querySelector(".back-to-roles-btn");
    if (existingBack) existingBack.remove();
    const existingMobileBack = ui.roadmap.querySelector(".mobile-back-btn");
    if (existingMobileBack) existingMobileBack.remove();

    if (modeKey === "stream" && m.streamRoles && m.streamRoles.valid) {
      const backBtn = el("button", {
        className: "btn btn-ghost back-to-roles-btn",
        text: "← Back",
        attrs: { type: "button" }
      });
      backBtn.addEventListener("click", () => {
        m.roadmap = null;
        m.selectedRoleTitle = null;
        renderedKey = null;
        render();
        if (window.__mobileNav) {
          window.__mobileNav.goBackTo("stream-roles");
        }
      });
      ui.roadmap.insertBefore(backBtn, ui.roadmap.firstChild);
      ui.roadmapKind.textContent = m.streamRoles.stream + "  •  Target Job Role";
    } else {
      const mobileBack = el("button", {
        className: "mobile-back-btn",
        text: "← Back",
        attrs: { type: "button" }
      });
      mobileBack.addEventListener("click", () => {
        if (window.__mobileNav) {
          window.__mobileNav.goBackTo("role-list");
        }
      });
      ui.roadmap.insertBefore(mobileBack, ui.roadmap.firstChild);
      ui.roadmapKind.textContent = cfg.kindLabel;
    }

    ui.roadmapTitle.textContent = roadmap.title;
    ui.roadmapCount.textContent =
      roadmap.skills.length + " skills, listed in a suggested learning order";
    ui.skills.textContent = "";

    roadmap.skills.forEach((skill, index) => {
      const bodyId = "skill-body-" + index;
      const head = el("button", {
        className: "skill-head",
        attrs: { type: "button", "aria-controls": bodyId, "aria-expanded": "false" }
      }, [
        el("span", { className: "skill-name", text: skill.skill_name }),
        el("span", { className: "chev", attrs: { "aria-hidden": "true" } })
      ]);

      const bodyChildren = [];

      if (skill.description) {
        bodyChildren.push(el("p", { className: "skill-desc", text: skill.description }));
      }

      const topicList = el("ul", { className: "topic-list" },
        skill.topics.map((topic) => el("li", { text: topic })));
      bodyChildren.push(topicList);

      if (Array.isArray(skill.resources) && skill.resources.length > 0) {
        const resTags = skill.resources.map((res) =>
          el("span", { className: "resource-tag", text: res })
        );
        bodyChildren.push(
          el("div", { className: "skill-resources" }, [
            el("span", { className: "resources-label", text: "Tools & Resources:" }),
            el("div", { className: "resource-tags" }, resTags)
          ])
        );
      }

      const body = el("div", { className: "skill-body", attrs: { id: bodyId } }, bodyChildren);
      body.hidden = true;

      const card = el("div", { className: "skill-card" }, [head, body]);
      const item = el("li", { className: "skill" }, [
        el("span", { className: "skill-node", text: String(index + 1), attrs: { "aria-hidden": "true" } }),
        card
      ]);

      head.addEventListener("click", () => {
        const open = body.hidden;
        setSkillOpen(item, head, body, open);
        if (open) m.open.add(index); else m.open.delete(index);
      });

      setSkillOpen(item, head, body, m.open.has(index));
      ui.skills.appendChild(item);
    });
  }

  function setSkillOpen(item, head, body, open) {
    body.hidden = !open;
    head.setAttribute("aria-expanded", String(open));
    item.classList.toggle("is-open", open);
  }

  function setAllSkills(open) {
    const m = state.modes[state.activeMode];
    if (!m.roadmap || !m.roadmap.valid) return;
    m.open = new Set();
    Array.from(ui.skills.children).forEach((item, index) => {
      const head = item.querySelector(".skill-head");
      const body = item.querySelector(".skill-body");
      setSkillOpen(item, head, body, open);
      if (open) m.open.add(index);
    });
  }

  // ---- API calls --------------------------------------------------------
  async function readJson(response) {
    try {
      return await response.json();
    } catch (err) {
      return null;
    }
  }

  function isValidRoadmapShape(data) {
    if (!data || typeof data.valid !== "boolean" || !Array.isArray(data.skills)) return false;
    if (!data.valid) return true;
    return data.skills.length > 0 && data.skills.every((s) =>
      s && typeof s.skill_name === "string" && Array.isArray(s.topics) &&
      s.topics.every((t) => typeof t === "string"));
  }

  function isValidRolesShape(data) {
    if (!data || typeof data.valid !== "boolean" || !Array.isArray(data.roles)) return false;
    if (!data.valid) return true;
    return data.roles.length > 0 && data.roles.every((r) => r && typeof r.role_title === "string");
  }

  function describeError(err) {
    if (err instanceof ApiError) return err.message;
    if (err && err.name === "AbortError") {
      return "The request took too long and was cancelled. Please try again.";
    }
    return "Could not reach the server. Check your connection and try again.";
  }

  function scrollResultsOnMobile() {
    if (window.matchMedia("(max-width: 880px)").matches) {
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      ui.results.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    }
  }

  async function fetchStreamRoles(rawStream) {
    if (state.loading) return;
    const stream = String(rawStream || "").replace(/\s+/g, " ").trim();

    if (!stream) {
      showAlert("Please enter a B.Tech stream first.");
      return;
    }
    if (stream.length > MAX_TITLE_LENGTH) {
      showAlert("Please keep the stream under " + MAX_TITLE_LENGTH + " characters.");
      return;
    }

    hideAlert();
    state.loading = true;
    state.loadingMode = "stream";
    state.loadingType = "roles";
    state.pendingTitle = stream;
    renderedKey = null;
    if (window.__mobileNav) {
      window.__mobileNav.setView("stream-roles");
    }
    render();
    scrollResultsOnMobile();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch("/api/stream-roles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stream: stream }),
        signal: controller.signal
      });
      const data = await readJson(response);
      if (!response.ok) {
        throw new ApiError((data && data.error) || "The request failed (status " + response.status + ").");
      }
      if (!isValidRolesShape(data)) {
        throw new ApiError("The server sent an unexpected response. Please try again.");
      }

      const m = state.modes.stream;
      m.selected = stream;
      m.roadmap = null;
      m.selectedRoleTitle = null;
      m.streamRoles = data.valid
        ? { valid: true, stream: data.stream, roles: data.roles }
        : { valid: false, requested: stream };
      renderedKey = null;
    } catch (err) {
      showAlert(describeError(err));
    } finally {
      clearTimeout(timer);
      state.loading = false;
      state.loadingMode = null;
      state.loadingType = null;
      state.pendingTitle = null;
      render();
    }
  }

  async function generateRoadmap(modeKey, rawTitle) {
    if (state.loading) return;
    const title = String(rawTitle || "").replace(/\s+/g, " ").trim();
    const cfg = MODES[modeKey];

    if (!title) {
      showAlert("Please enter a " + cfg.noun + " first.");
      return;
    }
    if (title.length > MAX_TITLE_LENGTH) {
      showAlert("Please keep the " + cfg.noun + " under " + MAX_TITLE_LENGTH + " characters.");
      return;
    }

    // Reuse existing roadmap when re-selecting the same standalone job role
    const existingModeState = state.modes[modeKey];
    if (
      modeKey === "role" &&
      existingModeState.selected === title &&
      existingModeState.roadmap &&
      existingModeState.roadmap.valid
    ) {
      hideAlert();
      if (window.__mobileNav) {
        window.__mobileNav.setView("role-track");
      }
      render();
      scrollResultsOnMobile();
      return;
    }

    hideAlert();
    state.loading = true;
    state.loadingMode = modeKey;
    state.loadingType = "roadmap";
    state.pendingTitle = title;
    renderedKey = null;
    if (window.__mobileNav) {
      window.__mobileNav.setView(modeKey === "stream" ? "stream-track" : "role-track");
    }
    render();
    scrollResultsOnMobile();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch("/api/generate-skills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category: "Job Role", title: title }),
        signal: controller.signal
      });
      const data = await readJson(response);
      if (!response.ok) {
        throw new ApiError((data && data.error) || "The request failed (status " + response.status + ").");
      }
      if (!isValidRoadmapShape(data)) {
        throw new ApiError("The server sent an unexpected response. Please try again.");
      }

      const m = state.modes[modeKey];
      if (modeKey === "role") {
        m.selected = title;
      } else {
        m.selectedRoleTitle = title;
      }
      m.open = new Set([0]);
      m.roadmap = data.valid
        ? { valid: true, category: "Job Role", title: data.title, skills: data.skills }
        : { valid: false, requested: title };
      renderedKey = null;
    } catch (err) {
      showAlert(describeError(err));
    } finally {
      clearTimeout(timer);
      state.loading = false;
      state.loadingMode = null;
      state.loadingType = null;
      state.pendingTitle = null;
      render();
    }
  }

  async function downloadPdf() {
    const m = state.modes[state.activeMode];
    if (!m.roadmap || !m.roadmap.valid || state.pdfBusy || state.loading) return;

    hideAlert();
    state.pdfBusy = true;
    updateControls();

    try {
      const response = await fetch("/api/download-pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: m.roadmap.category,
          title: m.roadmap.title,
          skills: m.roadmap.skills.map((s) => ({
            skill_name: s.skill_name,
            duration: "",
            description: s.description || "",
            topics: s.topics,
            project_idea: "",
            resources: Array.isArray(s.resources) ? s.resources : []
          }))
        })
      });

      if (!response.ok) {
        const data = await readJson(response);
        throw new ApiError((data && data.error) || "The PDF could not be created.");
      }

      const blob = await response.blob();
      const disposition = response.headers.get("Content-Disposition") || "";
      const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition);
      const filename = match ? decodeURIComponent(match[1]) : "btech-roadmap.pdf";

      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (err) {
      showAlert(describeError(err));
    } finally {
      state.pdfBusy = false;
      updateControls();
    }
  }

  // ---- Wiring -----------------------------------------------------------
  function init() {
    ui.tabs.forEach((tab) => {
      tab.addEventListener("click", () => setActiveMode(tab.dataset.mode));
      tab.addEventListener("keydown", onTabKeydown);
    });

    Object.keys(MODES).forEach((modeKey) => {
      const search = $("search-" + modeKey);

      search.addEventListener("input", () => {
        state.modes[modeKey].query = search.value;
        renderList(modeKey);
        updateControls();
      });

      search.addEventListener("keydown", (event) => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        if (state.loading) return;

        const rawQuery = search.value.replace(/\s+/g, " ").trim();
        if (!rawQuery) return;

        const lower = rawQuery.toLowerCase();
        const items = MODES[modeKey].items;
        const exactMatch = items.find((item) => item.toLowerCase() === lower);

        if (exactMatch) {
          if (modeKey === "stream") {
            fetchStreamRoles(exactMatch);
          } else {
            generateRoadmap("role", exactMatch);
          }
          return;
        }

        const hasPartialMatch = items.some((item) => item.toLowerCase().includes(lower));
        if (!hasPartialMatch) {
          if (modeKey === "stream") {
            fetchStreamRoles(rawQuery);
          } else {
            generateRoadmap("role", rawQuery);
          }
        }
      });
    });

    ui.alertClose.addEventListener("click", hideAlert);
    ui.expandAll.addEventListener("click", () => setAllSkills(true));
    ui.collapseAll.addEventListener("click", () => setAllSkills(false));
    ui.download.addEventListener("click", downloadPdf);

    document.addEventListener("mobile:popular-select", (event) => {
      const detail = event.detail || {};
      if (detail.type === "stream" && detail.value) {
        setActiveMode("stream");
        fetchStreamRoles(detail.value);
      } else if (detail.type === "role" && detail.value) {
        setActiveMode("role");
        generateRoadmap("role", detail.value);
      }
    });

    render();
  }

  init();
})();

/* === Mobile 5-Screen Navigation Architecture === */
(function () {
  "use strict";

  const mobileMQ = window.matchMedia("(max-width: 880px)");

  function syncMobileMode(view) {
    if (view === "stream-list") {
      const tabStream = document.getElementById("tab-stream");
      if (tabStream) tabStream.click();
    } else if (view === "role-list") {
      const tabRole = document.getElementById("tab-role");
      if (tabRole) tabRole.click();
    }
  }

  function setMobileView(view, { push = true } = {}) {
    if (!mobileMQ.matches) {
      document.body.removeAttribute("data-mobile-view");
      return;
    }
    syncMobileMode(view);
    const currentView = document.body.getAttribute("data-mobile-view");
    document.body.setAttribute("data-mobile-view", view);
    if (push && currentView !== view) {
      history.pushState({ mobileView: view }, "", window.location.pathname);
    }
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  function goBackTo(fallbackView) {
    if (!mobileMQ.matches) return;
    if (history.length > 1) {
      history.back();
    } else {
      setMobileView(fallbackView, { push: false });
    }
  }

  function initMobileHome() {
    if (!mobileMQ.matches) {
      document.body.removeAttribute("data-mobile-view");
      return;
    }
    document.body.setAttribute("data-mobile-view", "home");
    history.replaceState({ mobileView: "home" }, "", window.location.pathname);
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  window.__mobileNav = {
    setView: setMobileView,
    goBackTo: goBackTo
  };

  // Screen 1 -> Screen 2 (Stream) / Screen 3 (Job Role), and Back -> Home
  document.querySelectorAll("[data-mobile-nav]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetView = btn.getAttribute("data-mobile-nav");
      setMobileView(targetView);
    });
  });

  // Screen 1 Popular Choices -> Stream goes to intermediate Job Roles screen
  document.querySelectorAll("[data-popular-type]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const type = btn.getAttribute("data-popular-type");
      const value = btn.getAttribute("data-popular-value");
      document.dispatchEvent(
        new CustomEvent("mobile:popular-select", { detail: { type, value } })
      );
    });
  });

  // Phone/browser back button support
  window.addEventListener("popstate", (event) => {
    if (!mobileMQ.matches) return;
    const view = (event.state && event.state.mobileView) || "home";
    syncMobileMode(view);
    document.body.setAttribute("data-mobile-view", view);
    window.scrollTo({ top: 0, behavior: "auto" });
  });

  // Re-sync if viewport crosses the 880px breakpoint
  if (typeof mobileMQ.addEventListener === "function") {
    mobileMQ.addEventListener("change", initMobileHome);
  } else {
    mobileMQ.addListener(initMobileHome);
  }

  initMobileHome();
})();