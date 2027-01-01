"use strict";

var YTFP = globalThis.YTFP || (globalThis.YTFP = {});

// Подсказки для органов управления мини-окна.
// Системный title здесь не годится: он появляется через секунду с лишним,
// рисуется в стиле ОС и на маленьком окне перекрывает половину видео.
// Своя подсказка живёт в документе PiP-окна и выглядит как остальная панель.
YTFP.tooltips = (() => {
  const ATTRIBUTE = "data-ytfp-tip";
  const SHOW_DELAY_MS = 350;
  const EDGE_GAP_PX = 8; // отступ от края окна и от самого элемента

  /** Ставит подсказку у элемента вместо системного title. */
  function attach(element, text) {
    if (!text) {
      return element;
    }
    element.setAttribute(ATTRIBUTE, text);
    // Скринридеру нужен доступный текст: у иконочных кнопок его больше взять
    // неоткуда. Перезаписываем всегда — у кнопки чата подпись меняется на
    // «Комментарии» и обратно, и старая осталась бы висеть.
    element.setAttribute("aria-label", text);
    element.removeAttribute("title");
    return element;
  }

  /** Создаёт единственный узел подсказки в документе PiP-окна. */
  function install(pipDocument) {
    let tipElement = pipDocument.createElement("div");
    tipElement.className = "ytfp-tip";
    tipElement.setAttribute("role", "tooltip");
    pipDocument.body.appendChild(tipElement);
    let showTimer = null;

    function position(target) {
      const view = tipElement?.ownerDocument?.defaultView;
      if (!view) return;
      const anchor = (target.closest(".ytfp-bottom--narrow") || target).getBoundingClientRect();
      const tip = tipElement.getBoundingClientRect();

      const below = anchor.bottom + EDGE_GAP_PX;
      const above = anchor.top - tip.height - EDGE_GAP_PX;
      const fitsBelow = below + tip.height + EDGE_GAP_PX <= view.innerHeight;
      tipElement.style.top = `${fitsBelow ? below : Math.max(EDGE_GAP_PX, above)}px`;

      const centered = anchor.left + anchor.width / 2 - tip.width / 2;
      const maxLeft = view.innerWidth - tip.width - EDGE_GAP_PX;
      tipElement.style.left = `${Math.max(EDGE_GAP_PX, Math.min(centered, maxLeft))}px`;
    }

    function show(target) {
      if (!tipElement || !target?.isConnected || !tipElement.ownerDocument.defaultView) {
        return;
      }
      const text = target.getAttribute(ATTRIBUTE);
      if (!text) return;
      tipElement.textContent = text;
      position(target);
      tipElement.classList.add("ytfp-tip--visible");
    }

    function hide() {
      clearTimeout(showTimer);
      showTimer = null;
      if (tipElement) {
        tipElement.classList.remove("ytfp-tip--visible");
      }
    }

    function scheduleShow(target) {
      if (!target || !tipElement) return;
      clearTimeout(showTimer);
      showTimer = setTimeout(() => show(target), SHOW_DELAY_MS);
    }

    function onPointerOver(event) {
      const target = event.target?.closest?.(`[${ATTRIBUTE}]`);
      if (target) scheduleShow(target);
    }

    function onPointerOut(event) {
      const target = event.target?.closest?.(`[${ATTRIBUTE}]`);
      if (target && event.relatedTarget && target.contains(event.relatedTarget)) {
        return;
      }
      hide();
    }

    function onFocusIn(event) {
      const target = event.target?.closest?.(`[${ATTRIBUTE}]`);
      if (target) scheduleShow(target);
    }

    function onFocusOut(event) {
      const target = event.target?.closest?.(`[${ATTRIBUTE}]`);
      if (target && event.relatedTarget && target.contains(event.relatedTarget)) {
        return;
      }
      hide();
    }

    function onKeyDown(event) {
      if (event.key === "Escape") hide();
    }

    pipDocument.addEventListener("pointerover", onPointerOver, true);
    pipDocument.addEventListener("pointerout", onPointerOut, true);
    pipDocument.addEventListener("focusin", onFocusIn, true);
    pipDocument.addEventListener("focusout", onFocusOut, true);
    pipDocument.addEventListener("keydown", onKeyDown, true);
    // Нажатие и уход курсора из окна гасят подсказку сразу, без задержки.
    pipDocument.addEventListener("pointerdown", hide, true);
    pipDocument.addEventListener("pointerleave", hide, true);

    // Окно закрылось — таймер показа не должен пережить документ.
    pipDocument.defaultView?.addEventListener("pagehide", () => {
      clearTimeout(showTimer);
      showTimer = null;
      tipElement = null;
    });
  }

  return { install, attach };
})();
