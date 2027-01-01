"use strict";

var YTFP = globalThis.YTFP || (globalThis.YTFP = {});

// Оценки видео в левом нижнем углу мини-окна — «нравится» и «не нравится»,
// зеркально кнопке чата справа. Своего состояния не держат: нажимают
// настоящие кнопки на странице YouTube и подсвечиваются по их aria-pressed,
// поэтому оценка, поставленная во вкладке, видна в окне и наоборот.
YTFP.pipReactions = (() => {
  // Пока окно открыто, видео может смениться (очередь, рекомендации, шортсы),
  // а оценку могли поставить и на самой вкладке — сверяемся по таймеру.
  const SYNC_INTERVAL_MS = 1000;

  // Палец вниз — тот же рисунок, повёрнутый на 180°, как и у самого YouTube.
  // Один контур на две иконки: они не могут разъехаться по толщине и форме.
  const ICONS = {
    outline:
      "M9 21h9c.83 0 1.54-.5 1.84-1.22l3.02-7.05c.09-.23.14-.47.14-.73v-2" +
      "c0-1.1-.9-2-2-2h-6.31l.95-4.57.03-.32c0-.41-.17-.79-.44-1.06L14.17 1" +
      " 7.58 7.59C7.22 7.95 7 8.45 7 9v10c0 1.1.9 2 2 2zM9 9l4.34-4.34L12 10h9v2" +
      "l-3 7H9V9zM1 9h4v12H1z",
    filled:
      "M1 21h4V9H1v12zm22-11c0-1.1-.9-2-2-2h-6.31l.95-4.57.03-.32" +
      "c0-.41-.17-.79-.44-1.06L14.17 1 7.59 7.59C7.22 7.95 7 8.45 7 9v10" +
      "c0 1.1.9 2 2 2h9c.83 0 1.54-.5 1.84-1.22l3.02-7.05c.09-.23.14-.47.14-.73v-2z"
  };

  const REACTIONS = [
    {
      name: "like",
      selectors: "likeButtons",
      flip: false,
      idleKey: "likeTooltip",
      idleText: "Like this video",
      activeKey: "likedTooltip",
      activeText: "Liked — click to undo"
    },
    {
      name: "dislike",
      selectors: "dislikeButtons",
      flip: true,
      idleKey: "dislikeTooltip",
      idleText: "Dislike this video",
      activeKey: "dislikedTooltip",
      activeText: "Disliked — click to undo"
    }
  ];

  function t(key, fallback) {
    return chrome.i18n.getMessage(key) || fallback;
  }

  function createIcon(doc, name, flip) {
    const svg = YTFP.ui.icon(doc, ICONS[name], 16);
    if (flip) {
      svg.firstChild?.setAttribute("transform", "rotate(180 12 12)");
    }
    return svg;
  }

  /** Кнопка оценки на странице или null, если разметка не найдена. */
  function findPageButton(kind) {
    const isShorts = YTFP.playerApi.isShortsPage();
    const key = isShorts
      ? (kind === "like" ? "shortsLikeButtons" : "shortsDislikeButtons")
      : (kind === "like" ? "likeButtons" : "dislikeButtons");
    for (const selector of YTFP.SELECTORS[key] || []) {
      for (const button of document.querySelectorAll(selector)) {
        if (!button.closest("[hidden]")) {
          return button;
        }
      }
    }
    return null;
  }

  /** Одна кнопка. Возвращает { element, sync }. */
  function createReaction(pipDocument, config, onAfterClick) {
    const button = pipDocument.createElement("button");
    button.type = "button";
    button.className = `ytfp-reaction ytfp-reaction--${config.name}`;

    let active = false;
    const count = pipDocument.createElement("span");
    count.className = "ytfp-reaction-count";
    count.textContent = "—";

    function render(nextActive) {
      active = nextActive;
      button.classList.toggle("ytfp-reaction--on", active);
      button.setAttribute("aria-pressed", String(active));
      button.replaceChildren(
        createIcon(pipDocument, active ? "filled" : "outline", config.flip), count
      );
      YTFP.tooltips.attach(
        button,
        active
          ? t(config.activeKey, config.activeText)
          : t(config.idleKey, config.idleText)
      );
    }

    function sync() {
      const pageButton = findPageButton(config.name);
      // Пары на странице нет — прячем: у шортсов, например, кнопки «не
      // нравится» в разметке может не быть вовсе.
      button.hidden = pageButton === null;
      const nextCount = YTFP.videoMetadata.reactionCount(pageButton);
      if (count.textContent !== nextCount) {
        count.textContent = nextCount;
        count.title = nextCount === "—" ? t("reactionCountUnavailable", "YouTube does not provide this count") : nextCount;
      }
      const nextActive =
        pageButton !== null && pageButton.getAttribute("aria-pressed") === "true";
      if (nextActive !== active) {
        render(nextActive);
      }
    }

    button.addEventListener("click", () => {
      const pageButton = findPageButton(config.name);
      if (!pageButton) {
        return;
      }
      pageButton.click();
      // Рисуем ожидаемое состояние сразу, не дожидаясь тика: иначе кнопка
      // «залипала» бы почти на секунду. Если YouTube клик не принял (например,
      // пользователь не вошёл в аккаунт), ближайшая сверка вернёт всё назад.
      render(!active);
      onAfterClick?.();
    });

    render(false);
    return { element: button, sync };
  }

  /** Возвращает { element, cleanup }. */
  function build(pipDocument) {
    const root = pipDocument.createElement("div");
    root.className = "ytfp-reactions";
    // Прячутся и всплывают вместе с остальным интерфейсом окна.
    if (YTFP.settings.get().compactMode) {
      root.classList.add("ytfp-reactions--compact");
    }

    let clickSyncTimer = null;
    function scheduleClickSync() {
      clearTimeout(clickSyncTimer);
      clickSyncTimer = setTimeout(sync, 120);
    }

    const reactions = REACTIONS.map((config) => createReaction(pipDocument, config, scheduleClickSync));
    root.append(...reactions.map((reaction) => reaction.element));

    function sync() {
      for (const reaction of reactions) {
        reaction.sync();
      }
    }

    function apply(settings) { root.classList.toggle("ytfp-reactions--compact", settings.compactMode); }
    const onReveal = () => sync();
    pipDocument.documentElement.addEventListener("pointerenter", onReveal);
    YTFP.settings.onChange(apply);
    sync();
    const ticker = setInterval(() => {
      if (!YTFP.settings.get().compactMode || pipDocument.body.matches(":hover")) sync();
    }, SYNC_INTERVAL_MS);

    function cleanup() {
      clearInterval(ticker);
      clearTimeout(clickSyncTimer);
      pipDocument.documentElement.removeEventListener("pointerenter", onReveal);
      YTFP.settings.offChange(apply);
    }

    // buttons — те же кнопки по отдельности: в шортсах они расходятся по
    // краям своей капсулы, а между ними встаёт автопереход.
    return { element: root, buttons: reactions.map((reaction) => reaction.element), cleanup };
  }

  return { build };
})();
