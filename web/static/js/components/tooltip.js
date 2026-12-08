/*
 * File: tooltip.js
 * Custom floating portal tooltip engine with viewport auto-flip,
 * hover warm-up delay, keyboard focus support, and smooth transitions.
 */

import { escapeHtml } from "../utils.js";

let tooltipEl = null;
let currentTarget = null;
let showTimer = null;
let lastHiddenAt = 0;
let initialized = false;

function ensureTooltipEl() {
  let root = document.getElementById("tooltip-root");
  if (!root) {
    root = document.createElement("div");
    root.id = "tooltip-root";
    document.body.appendChild(root);
  }
  if (!tooltipEl || !tooltipEl.isConnected) {
    tooltipEl = document.createElement("div");
    tooltipEl.className = "va-tooltip";
    tooltipEl.setAttribute("role", "tooltip");
    tooltipEl.setAttribute("aria-hidden", "true");
    root.appendChild(tooltipEl);
  }
  return tooltipEl;
}

function findTooltipTarget(node) {
  if (!node || !(node instanceof Element)) return null;
  return node.closest("[data-tooltip]");
}

function positionTooltip(target, preferredPos = "top") {
  const el = ensureTooltipEl();
  const rect = target.getBoundingClientRect();
  const margin = 8;
  const gap = 8;

  el.style.left = "0px";
  el.style.top = "0px";
  const tipRect = el.getBoundingClientRect();

  const fits = {
    top: rect.top - tipRect.height - gap >= margin,
    bottom: rect.bottom + tipRect.height + gap <= window.innerHeight - margin,
    left: rect.left - tipRect.width - gap >= margin,
    right: rect.right + tipRect.width + gap <= window.innerWidth - margin,
  };

  let pos = preferredPos;
  if (!fits[pos]) {
    const fallbackOrder = {
      top: ["bottom", "right", "left"],
      bottom: ["top", "right", "left"],
      right: ["left", "top", "bottom"],
      left: ["right", "top", "bottom"],
    }[preferredPos] || ["top", "bottom", "right", "left"];

    const alt = fallbackOrder.find((p) => fits[p]);
    if (alt) pos = alt;
  }

  let top = 0;
  let left = 0;

  if (pos === "top") {
    top = rect.top - tipRect.height - gap;
    left = rect.left + rect.width / 2 - tipRect.width / 2;
  } else if (pos === "bottom") {
    top = rect.bottom + gap;
    left = rect.left + rect.width / 2 - tipRect.width / 2;
  } else if (pos === "left") {
    top = rect.top + rect.height / 2 - tipRect.height / 2;
    left = rect.left - tipRect.width - gap;
  } else {
    top = rect.top + rect.height / 2 - tipRect.height / 2;
    left = rect.right + gap;
  }

  const maxLeft = Math.max(margin, window.innerWidth - tipRect.width - margin);
  const maxTop = Math.max(margin, window.innerHeight - tipRect.height - margin);
  left = Math.min(Math.max(margin, left), maxLeft);
  top = Math.min(Math.max(margin, top), maxTop);

  el.dataset.pos = pos;
  el.style.left = `${Math.round(left)}px`;
  el.style.top = `${Math.round(top)}px`;
}

function showTooltipFor(target) {
  if (!target || !target.isConnected) return;
  const text = target.getAttribute("data-tooltip");
  if (!text) return;

  const sub = target.getAttribute("data-tooltip-sub") || "";
  const pos = target.getAttribute("data-tooltip-pos") || "top";

  const el = ensureTooltipEl();
  el.innerHTML = `
    <span class="va-tooltip-text">${escapeHtml(text)}</span>
    ${sub ? `<span class="va-tooltip-sub">${escapeHtml(sub)}</span>` : ""}
  `;
  el.dataset.pos = pos;
  el.setAttribute("aria-hidden", "false");
  el.classList.add("is-visible");

  positionTooltip(target, pos);
}

export function hideTooltip() {
  if (showTimer) {
    clearTimeout(showTimer);
    showTimer = null;
  }
  if (tooltipEl && tooltipEl.classList.contains("is-visible")) {
    tooltipEl.classList.remove("is-visible");
    tooltipEl.setAttribute("aria-hidden", "true");
    lastHiddenAt = Date.now();
  }
  currentTarget = null;
}

export function refreshTooltip() {
  if (currentTarget && currentTarget.isConnected && tooltipEl?.classList.contains("is-visible")) {
    showTooltipFor(currentTarget);
  } else if (currentTarget && !currentTarget.isConnected) {
    hideTooltip();
  }
}

function scheduleShow(target, immediate = false) {
  if (!target) return;
  const text = target.getAttribute("data-tooltip");
  if (!text) return;

  if (showTimer) clearTimeout(showTimer);
  currentTarget = target;

  const warm = Date.now() - lastHiddenAt < 250;
  const delay = immediate || warm ? 15 : 170;

  showTimer = setTimeout(() => {
    if (currentTarget === target && target.isConnected) {
      showTooltipFor(target);
    }
  }, delay);
}

export function initTooltips() {
  if (initialized) return;
  initialized = true;

  document.addEventListener(
    "pointerover",
    (e) => {
      const target = findTooltipTarget(e.target);
      if (!target) return;
      if (target === currentTarget) return;
      scheduleShow(target, false);
    },
    true
  );

  document.addEventListener(
    "pointerout",
    (e) => {
      if (!currentTarget) return;
      const related = findTooltipTarget(e.relatedTarget);
      if (related === currentTarget) return;
      if (e.target instanceof Element && currentTarget.contains(e.target)) {
        if (!e.relatedTarget || !(e.relatedTarget instanceof Element) || !currentTarget.contains(e.relatedTarget)) {
          hideTooltip();
        }
      }
    },
    true
  );

  document.addEventListener(
    "focusin",
    (e) => {
      const target = findTooltipTarget(e.target);
      if (!target) return;
      let focusVisible = true;
      try {
        focusVisible = target.matches(":focus-visible");
      } catch {
        focusVisible = true;
      }
      if (focusVisible) {
        scheduleShow(target, true);
      }
    },
    true
  );

  document.addEventListener(
    "focusout",
    () => {
      hideTooltip();
    },
    true
  );

  document.addEventListener("pointerdown", () => hideTooltip(), true);
  document.addEventListener("scroll", () => hideTooltip(), true);
  window.addEventListener("resize", () => hideTooltip());
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") hideTooltip();
  });
}
