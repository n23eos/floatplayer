"use strict";

var YTFP = globalThis.YTFP || (globalThis.YTFP = {});

// Ядро расширения: перенос всего #movie_player в Document PiP-окно и обратно.
// Переносим целый плеер (не голый <video>), поэтому родные контролы YouTube,
// субтитры и главы продолжают работать внутри PiP-окна.
YTFP.pip = (() => {
  const DOCUMENT_PIP_CONTRACT_VERSION = 1;
  const DOCUMENT_PIP_READY_EVENT = "ytfp-document-pip-ready";
  const DOCUMENT_PIP_CLOSED_EVENT = "ytfp-document-pip-closed";

  // Состояние открытого PiP-окна; null — окно закрыто.
  let state = null;

  // Открытие в процессе: между requestWindow и заполнением state есть
  // await'ы, и повторный вызов open() (двойной Alt+P) успел бы открыть
  // второе окно и увести плеер из первого.
  let isOpening = false;
  let pendingLaunch = null;

  function dispatchDocumentPipEvent(type) {
    document.dispatchEvent(new CustomEvent(type, {
      detail: { version: DOCUMENT_PIP_CONTRACT_VERSION }
    }));
  }

  function isOpen() {
    return state !== null || pendingLaunch !== null || Boolean(document.pictureInPictureElement);
  }

  /** Нативный видео-PiP: без рамки Chrome, но и без нашей панели. */
  async function openNative() {
    const video = YTFP.playerApi.getVideo();
    if (!video) {
      return false;
    }
    try {
      await video.requestPictureInPicture();
      return true;
    } catch (error) {
      console.warn("[YTFP] Native PiP failed:", error);
      return false;
    }
  }

  /** Плеер, который сейчас перенесён в PiP-окно (для player-api). */
  function getMovedPlayer() {
    return state ? state.playerEl : null;
  }

  // Название видео берём из заголовка страницы, а не из разметки плеера:
  // YouTube держит <title> актуальным при SPA-навигации, а плеер к этому
  // моменту уже уехал в PiP-окно.
  function getPageVideoTitle() {
    return YTFP.utils.videoTitleFromPageTitle(document.title);
  }

  // Блоки страницы, где лежит аватарка канала: для обычного видео и для
  // шортсов. Ищем по контейнеру, а не по классам самой картинки: имена
  // классов YouTube меняет часто, а блок автора живёт на месте.
  const CHANNEL_AVATAR_SCOPES = [
    "ytd-watch-metadata #owner",
    "#owner",
    "ytd-reel-video-renderer[is-active] reel-channel-bar-view-model",
    "ytd-reel-video-renderer[is-active]",
    "ytd-reel-player-header-renderer"
  ];

  /** Аватарка канала со страницы или "" — плеер уже мог уехать в окно. */
  function getChannelAvatarUrl() {
    for (const scope of CHANNEL_AVATAR_SCOPES) {
      const root = document.querySelector(scope);
      if (!root) {
        continue;
      }
      // Аватарки лежат на отдельном хосте — по нему и отличаем их от
      // превью и прочих картинок внутри блока.
      const image =
        root.querySelector('img[src*="yt3."]') || root.querySelector("img[src]");
      if (image && image.src) {
        return image.src;
      }
    }
    return "";
  }

  // Критический минимум стилей на случай, если pip.css не удалось получить
  // (например, расширение обновили, а вкладку не перезагрузили — старый
  // content-script теряет доступ к файлам расширения). Гарантирует чёрный
  // фон и «только видео» даже без основного файла стилей.
  const FALLBACK_CSS = `
    html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; background: #000; }
    #movie_player, #shorts-player { position: absolute !important; inset: 0 !important; width: 100% !important; height: 100% !important; background: #000 !important; }
    #movie_player video.html5-main-video, #shorts-player video.html5-main-video { width: 100% !important; height: 100% !important; left: 0 !important; top: 0 !important; object-fit: contain !important; }
    #movie_player > :not(.html5-video-container):not(.ytp-caption-window-container):not(.ytp-spinner):not(.ytfp-sb-skip),
    #shorts-player > :not(.html5-video-container):not(.ytp-caption-window-container):not(.ytp-spinner):not(.ytfp-sb-skip) { display: none !important; }
    .ytfp-top { position: absolute; left: 8px; right: 8px; top: 8px; z-index: 10000; display: flex; flex-direction: column; align-items: flex-start; gap: 8px; pointer-events: none; }
    .ytfp-bar { width: 100%; box-sizing: border-box; pointer-events: auto; }
    .ytfp-title { display: flex; align-items: center; gap: 8px; max-width: 100%; padding: 5px 12px 5px 5px; border-radius: 10px; background: rgba(10, 10, 10, 0.78); color: #eee; font: 12px "Roboto", Arial, sans-serif; pointer-events: none; }
    .ytfp-title-avatar { width: 22px; height: 22px; border-radius: 50%; flex: none; }
    .ytfp-title-text { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .ytfp-title--compact { opacity: 0; }
    body:hover .ytfp-title--compact { opacity: 1; }
  `;

  // Стили тянем один раз при старте скрипта, пока контекст расширения
  // гарантированно жив, и дальше используем кэш.
  const pipCssPromise = fetch(chrome.runtime.getURL("pip/pip.css"))
    .then((response) => (response.ok ? response.text() : ""))
    .catch((error) => {
      console.warn("[YTFP] Failed to load pip.css:", error);
      return "";
    });

  async function loadPipCss() {
    const cssText = await pipCssPromise;
    return cssText || FALLBACK_CSS;
  }

  /** Вертикальное видео (шортс) и горизонтальное помнят ширину раздельно. */
  function widthStorageKey(isPortrait) {
    return isPortrait ? "pipWidthPortrait" : "pipWidth";
  }

  function isPortraitVideo(video) {
    return Boolean(video && video.videoHeight > video.videoWidth);
  }

  /**
   * Размер окна: ширину берём сохранённую для этой ориентации (или дефолт),
   * высоту считаем из пропорций текущего видео — окно открывается без полос.
   */
  async function getInitialSize(video) {
    const portrait = isPortraitVideo(video);
    let width = portrait ? 320 : YTFP.DEFAULT_PIP_SIZE.width;
    try {
      const key = widthStorageKey(portrait);
      const stored = await chrome.storage.local.get(key);
      if (stored[key] > 0) {
        width = stored[key];
      }
    } catch (error) {
      console.warn("[YTFP] Failed to read saved size:", error);
    }
    const hasDimensions = video && video.videoWidth > 0 && video.videoHeight > 0;
    const aspect = hasDimensions
      ? video.videoWidth / video.videoHeight
      : portrait ? 9 / 16 : 16 / 9;
    return { width, height: Math.round(width / aspect) };
  }

  function saveSize(pipWindow, video) {
    if (!(pipWindow.innerWidth > 0)) {
      return;
    }
    chrome.storage.local
      .set({ [widthStorageKey(isPortraitVideo(video))]: pipWindow.innerWidth })
      .catch(() => {});
  }

  // Переход к следующему/предыдущему видео — хоткеями страницы (Shift+N / Shift+P).
  // Кликать .ytp-next-button / .ytp-prev-button нельзя: это <a href="/watch?v=...">,
  // и вместе с плеером они уезжают в документ PiP-окна. SPA-роутер YouTube слушает
  // клики только в документе страницы, поэтому сработало бы дефолтное поведение
  // якоря: PiP-окно ушло бы на watch-страницу и закрылось, вернув плеер обратно.
  const NEXT_VIDEO_HOTKEY = { key: "N", code: "KeyN", keyCode: 78 };
  const PREV_VIDEO_HOTKEY = { key: "P", code: "KeyP", keyCode: 80 };

  // Сколько ждём родное автовоспроизведение YouTube, прежде чем перейти самим.
  const AUTOPLAY_FALLBACK_DELAY_MS = 1200;

  function pressPageHotkey({ key, code, keyCode }) {
    document.dispatchEvent(
      new KeyboardEvent("keydown", {
        key,
        code,
        keyCode,
        which: keyCode,
        shiftKey: true,
        bubbles: true,
        cancelable: true
      })
    );
  }

  /**
   * Открыть PiP. Возвращает true при успехе.
   * options.mode — разовое переопределение стиля окна ("document" | "native"):
   * кнопки режимов в панели страницы открывают окно нужного стиля сразу,
   * не дожидаясь, пока настройка доедет через chrome.storage.
   */
  async function open(options) {
    if (isOpen()) {
      return true;
    }
    if (isOpening) {
      return false; // уже открываем (двойной Alt+P) — второе окно не нужно
    }
    isOpening = true;
    try {
      return await openDocumentPip(options && options.mode);
    } finally {
      isOpening = false;
    }
  }

  // Reserve the window while the click still has user activation. Navigation
  // and player readiness must finish before moving any DOM into that window.
  async function openVideo(videoId) {
    if (!/^[A-Za-z0-9_-]{11}$/.test(videoId) || isOpening || isOpen()) return false;
    if (!window.documentPictureInPicture?.requestWindow) throw new Error("Document PiP unavailable");
    isOpening = true;
    const launch = { controller: new AbortController(), pipWindow: null };
    pendingLaunch = launch;
    const signal = launch.controller.signal;
    const cancel = () => launch.controller.abort();
    const onNavigate = () => {
      if (location.pathname !== "/watch" || new URLSearchParams(location.search).get("v") !== videoId) cancel();
    };
    let opened = false;
    try {
      launch.pipWindow = await window.documentPictureInPicture.requestWindow(YTFP.DEFAULT_PIP_SIZE);
      const pipWindow = launch.pipWindow;
      if (signal.aborted || pipWindow.closed) return false;
      pipWindow.addEventListener("pagehide", cancel);
      pipWindow.document.title = "FloatPlayer";
      const loading = pipWindow.document.createElement("p");
      loading.setAttribute("role", "status");
      loading.textContent = chrome.i18n.getMessage("thumbnailLoading") || "Loading video…";
      loading.style.cssText = "margin:0;padding:24px;color:#eee;background:#111;font:14px system-ui;text-align:center";
      pipWindow.document.body.style.background = "#111";
      pipWindow.document.body.append(loading);
      document.addEventListener("yt-navigate-finish", onNavigate);
      const navigated = await YTFP.navigation.go(videoId, false, { signal });
      if (signal.aborted) return false;
      if (!navigated || !await YTFP.navigation.waitForPlayer(videoId, { signal })) {
        if (signal.aborted) return false;
        throw new Error("Video did not become ready");
      }
      if (signal.aborted || pipWindow.closed) return false;
      const stillCurrent = () => !signal.aborted && location.pathname === "/watch" &&
        new URLSearchParams(location.search).get("v") === videoId;
      opened = await openDocumentPip("document", pipWindow, stillCurrent);
      if (!opened && !signal.aborted && !pipWindow.closed) throw new Error("Player could not be moved");
      loading.remove();
      return opened;
    } finally {
      document.removeEventListener("yt-navigate-finish", onNavigate);
      launch.pipWindow?.removeEventListener("pagehide", cancel);
      launch.controller.abort();
      if (!opened && launch.pipWindow && !launch.pipWindow.closed) launch.pipWindow.close();
      pendingLaunch = null;
      isOpening = false;
    }
  }

  async function openDocumentPip(modeOverride, reservedWindow = null, stillCurrent = () => true) {
    const playerEl = YTFP.playerApi.getPlayerRoot();
    if (!playerEl || !YTFP.playerApi.isPlayerPage()) {
      return false;
    }
    const isShorts = YTFP.playerApi.isShortsPage();

    // Режим «чистое видео»: нативный PiP без рамки Chrome и без панели.
    // Тот же путь — фолбэк для Chrome без Document PiP API.
    const mode = modeOverride || YTFP.settings.get().windowMode;
    if (mode === "native" || !("documentPictureInPicture" in window)) {
      return openNative();
    }

    let pipWindow = reservedWindow;
    if (!pipWindow) {
      const size = await getInitialSize(YTFP.playerApi.getVideo());
      try {
        pipWindow = await window.documentPictureInPicture.requestWindow(size);
      } catch (error) {
        console.warn("[YTFP] requestWindow failed:", error);
        return false;
      }
    }

    // Единственный await между открытием окна и переносом плеера. Пока он
    // шёл, пользователь мог окно закрыть — переносить плеер в мёртвый
    // документ нельзя: он пропал бы со страницы насовсем.
    const cssText = await loadPipCss();
    if (pipWindow.closed || !stillCurrent() || !playerEl.isConnected ||
        YTFP.playerApi.getPlayerRoot() !== playerEl) {
      if (!reservedWindow && !pipWindow.closed) {
        try { pipWindow.close(); } catch {}
      }
      return false;
    }

    const parent = playerEl.parentElement;
    // Маркер позиции, чтобы вернуть плеер ровно на своё место.
    const placeholder = document.createElement("div");
    placeholder.hidden = true;
    parent.insertBefore(placeholder, playerEl);

    state = {
      pipWindow,
      playerEl,
      placeholder,
      isShorts,
      resizeTimer: null,
      rateGuardTimer: null,
      cleanups: []
    };
    // Пользователь закрыл окно (крестик или наш close()) — возвращаем плеер.
    pipWindow.addEventListener("pagehide", restore);

    try {

    // Стили PiP-окна.
    const style = pipWindow.document.createElement("style");
    style.textContent = cssText;
    pipWindow.document.head.appendChild(style);
    // Публичная граница для совместимых расширений. DOM виден между
    // изолированными content-script мирами, в отличие от JS-объектов.
    pipWindow.document.documentElement.setAttribute("data-ytfp-document-pip", "1");
    pipWindow.document.documentElement.setAttribute(
      "data-ytfp-contract-version",
      String(DOCUMENT_PIP_CONTRACT_VERSION)
    );
    // Масштаб панели из настроек — переменной на корневом элементе. Именно
    // на нём: --ytfp-cap-scale объявлена в :root через calc от этой
    // переменной, и подстановка считается там же. Поставь её на <body> —
    // готовое значение уже унаследовалось бы сверху и не пересчиталось.
    const scale = YTFP.settingsSchema.normalizePanelScale(
      YTFP.settings.get().panelScale
    );
    pipWindow.document.documentElement.style.setProperty(
      "--ytfp-cap-user",
      String(scale / 100)
    );
    // Название видео. В системную полоску окна Chrome пишет только origin
    // (youtube.com) и document.title там не показывает, поэтому рисуем
    // надпись сами — плашкой под основной панелью: кружок канала и текст.
    const titleBar = pipWindow.document.createElement("div");
    titleBar.className = "ytfp-title";
    const timeBadge = pipWindow.document.createElement("span");
    timeBadge.className = "ytfp-time-badge";
    timeBadge.hidden = true;
    // Компактный режим — тот же, что у панели: название и время всплывают
    // вместе с ней при наведении, а без курсора в окне видно только видео.
    const applyTitleSettings = settings => {
      titleBar.classList.toggle("ytfp-title--compact", settings.compactMode);
      timeBadge.classList.toggle("ytfp-title--compact", settings.compactMode);
      pipWindow.document.body.dataset.compact = String(settings.compactMode || isShorts);
    };
    applyTitleSettings(YTFP.settings.get());
    YTFP.settings.onChange(applyTitleSettings);

    const avatar = pipWindow.document.createElement("img");
    avatar.className = "ytfp-title-avatar";
    avatar.alt = "";
    const titleText = pipWindow.document.createElement("span");
    titleText.className = "ytfp-title-text";
    const titleContent = pipWindow.document.createElement("div");
    titleContent.className = "ytfp-title-content";
    const metadata = pipWindow.document.createElement("span");
    metadata.className = "ytfp-title-metadata";
    titleContent.append(titleText, metadata);
    titleBar.append(avatar, titleContent);

    // Какому видео принадлежит показанная сейчас аватарка. На шортсах ID из
    // адреса не достать, поэтому запасной ключ — сам путь: он там меняется
    // при переходе к следующему ролику.
    let avatarVideoKey = null;

    const applyTitle = () => {
      const title = getPageVideoTitle();
      // document.title — для переключателя окон ОС, наша строка — для глаз.
      if (pipWindow.document.title !== title) {
        pipWindow.document.title = title;
      }
      if (titleText.textContent !== title) {
        titleText.textContent = title;
      }
      // Видео сменилось — старую аватарку убираем сразу, не дожидаясь новой.
      // Иначе, пока разметка страницы перерисовывается, в плашке висел бы
      // кружок предыдущего канала, а это хуже, чем пустое место.
      const videoKey = YTFP.playerApi.getVideoId() || location.pathname;
      metadata.textContent = YTFP.videoMetadata.read(document, videoKey);
      metadata.hidden = !metadata.textContent;
      if (videoKey !== avatarVideoKey) {
        avatarVideoKey = videoKey;
        avatar.removeAttribute("src");
      }
      const avatarUrl = getChannelAvatarUrl();
      if (avatarUrl && avatar.src !== avatarUrl) {
        avatar.src = avatarUrl;
      }
      // Канал не нашёлся — показываем одно название, без пустого кружка.
      avatar.hidden = !avatar.src;
    };
    applyTitle();

    // Заголовок страницы YouTube меняет сразу, а блок автора перерисовывает
    // позже — правок <head> к этому моменту уже не бывает, и одной только
    // подпиской ниже аватарка осталась бы от прошлого видео. Поэтому ещё и
    // периодическая сверка, как у чата и оценок.
    const TITLE_SYNC_INTERVAL_MS = 3000;
    const titleTicker = setInterval(applyTitle, TITLE_SYNC_INTERVAL_MS);

    // Видео меняется без перезагрузки (очередь, рекомендации, «вперёд»),
    // поэтому следим за заголовком страницы и обновляем надпись.
    // Коалесцируем пачки мутаций <head> (YouTube часто меняет стили/meta),
    // чтобы не сканировать DOM на каждый чих.
    let titleSyncTimer = null;
    const titleObserver = new MutationObserver(() => {
      if (!state || pipWindow.closed || titleSyncTimer !== null) {
        return;
      }
      titleSyncTimer = setTimeout(() => {
        titleSyncTimer = null;
        if (state && !pipWindow.closed) {
          applyTitle();
        }
      }, 100);
    });
    titleObserver.observe(document.head, {
      childList: true,
      characterData: true,
      subtree: true
    });

    // Скорость до переноса: защита от YouTube-фичи «удержание = 2x»,
    // которая могла сработать из-за потерянного mouseup при переносе.
    const video = playerEl.querySelector("video.html5-main-video");
    const rateBeforeMove = video ? video.playbackRate : 1;

    // Переносим плеер целиком.
    pipWindow.document.body.appendChild(playerEl);

    if (video) {
      video.playbackRate = rateBeforeMove;
      const onEarlyRateChange = () => {
        if (video.playbackRate !== 2 && video.playbackRate !== rateBeforeMove) {
          clearTimeout(state?.rateGuardTimer);
          video.removeEventListener("ratechange", onEarlyRateChange);
        }
      };
      video.addEventListener("ratechange", onEarlyRateChange);
      state.cleanups.push(() => video.removeEventListener("ratechange", onEarlyRateChange));
      // YouTube может включить 2x с задержкой — контрольный сброс.
      state.rateGuardTimer = setTimeout(() => {
        video.removeEventListener("ratechange", onEarlyRateChange);
        if (state?.pipWindow === pipWindow && video.playbackRate === 2 && rateBeforeMove !== 2) {
          video.playbackRate = rateBeforeMove;
        }
      }, 700);
    }

    // Глушим нажатия по зоне плеера для скриптов YouTube: их фича
    // «удержание мыши = 2x» ломается в PiP-окне (mouseup теряется из-за
    // перетаскивания окна) и скорость залипает. Наши элементы работают —
    // они слушают click, который синтезируется независимо от propagation.
    const blockPlayerPress = (event) => {
      if (!event.target || !event.target.closest) {
        return;
      }
      // Кнопка FloatPlayer вызывает nativeBadge.click(), чтобы YouTube сам
      // выбрал livehead. Пропускаем только этот синтетический click по точно
      // известной родной кнопке, остальные нажатия внутри плеера глушим.
      if (event.type === "click" && !event.isTrusted &&
          event.target.closest(YTFP.SELECTORS.liveBadge)) {
        return;
      }
      // Наши элементы внутри плеера (кнопка пропуска интеграции) должны
      // получать клики как обычно.
      if (event.target.closest(".ytfp-sb-skip")) {
        return;
      }
      if (event.target.closest("#movie_player, #shorts-player")) {
        event.stopPropagation();
      }
    };
    // click и dblclick тоже глушим: иначе YouTube сам ставит паузу по клику,
    // и вместе с нашим обработчиком получается двойное переключение
    // (пауза и тут же снятие). Наш обработчик клика в pip-nav работает в
    // capture-фазе на том же document и срабатывает до остановки.
    for (const type of ["pointerdown", "mousedown", "touchstart", "click", "dblclick"]) {
      pipWindow.document.addEventListener(type, blockPlayerPress, true);
    }

    const overlay = YTFP.pipOverlay.build(parent, close);

    // Подсказки для всех органов управления окна: один общий узел, который
    // модули ниже наполняют через YTFP.tooltips.attach().
    YTFP.tooltips.install(pipWindow.document);

    const getMovedVideo = () => playerEl.querySelector("video.html5-main-video");

    // Чат прямого эфира. У шортсов эфиров не бывает — там панель не строим.
    const chat = isShorts ? null : YTFP.pipChat.build(pipWindow.document);

    // Оценки — крупными полупрозрачными значками у левого края, под
    // названием. В общую панель они не входят: там им пришлось бы делить
    // размер с остальными кнопками, а это самое частое действие в окне.
    const reactions = YTFP.pipReactions.build(pipWindow.document);

    // Сверху — подпись (что играет и чей канал) и компактное время обычного видео.
    const topStack = pipWindow.document.createElement("div");
    topStack.className = "ytfp-top";
    const topRow = pipWindow.document.createElement("div");
    topRow.className = "ytfp-top-row";
    topRow.append(titleBar, timeBadge);
    topStack.append(topRow);
    pipWindow.document.body.appendChild(topStack);
    // Оценки — в левом нижнем углу, на одной линии с панелью. В шортсах окно
    // узкое и угол занят, поэтому там они уезжают в отдельный ряд панели
    // (см. buildBar ниже) и отдельным блоком не выкладываются.
    if (!isShorts) {
      pipWindow.document.body.appendChild(reactions.element);
    }
    if (chat) {
      // Сама выдвижная колонка чата/комментариев — у правого края окна;
      // её кнопка уезжает в нижнюю панель.
      pipWindow.document.body.appendChild(chat.element);
    }

    // Красная полоска прогресса внизу (родные контролы YouTube скрыты в CSS).
    const progress = YTFP.pipProgress.build(pipWindow.document, { getVideo: getMovedVideo });
    pipWindow.document.body.appendChild(progress.element);

    // Стрелка справа: колонка рекомендаций. В шортсах не нужна —
    // там навигация по ленте кнопками назад/вперёд.
    const related = isShorts
      ? { cleanup: () => {} }
      : YTFP.pipRelated.build(pipWindow.document, {
          getVideo: getMovedVideo,
          // Очередь пуста, видео кончилось — идём к следующему видео YouTube.
          // Обёртка-стрелка обязательна: goNext объявлен ниже, но её тело
          // исполняется уже после, когда объявление отработало.
          onQueueEmptyEnded: () => {
            if (YTFP.sleepTimer.blocksAdvance() || !YTFP.settings.get().autoplayNext) {
              return;
            }
            // У YouTube есть своё автовоспроизведение, и в части случаев оно
            // работает даже из PiP-окна. Если перейти сразу, получится двойной
            // переход через видео. Поэтому ждём и переходим только если ролик
            // всё ещё стоит в конце.
            setTimeout(() => {
              const endedVideo = getMovedVideo();
              if (state?.pipWindow === pipWindow && !YTFP.sleepTimer.blocksAdvance() && YTFP.settings.get().autoplayNext && endedVideo?.ended) {
                goNext();
              }
            }, AUTOPLAY_FALLBACK_DELAY_MS);
          }
        });
    if (related.element) {
      pipWindow.document.body.appendChild(related.element);
    }

    // Нижний блок: назад / стоп / вперёд + пауза по клику в центр видео.
    const goPrev = isShorts
      ? () => {
          // Активен поиск по слову — шаг по его списку, не по ленте.
          if (YTFP.shortsSearch.prev()) {
            return;
          }
          const button = document.querySelector("#navigation-button-up button");
          if (button) {
            button.click();
          }
        }
      : () => {
          YTFP.sleepTimer.resume();
          if (YTFP.settings.get().playlistsEnabled && YTFP.playlists?.isActive()) {
            YTFP.playlists.prev();
            return;
          }
          // Кнопку читаем только как признак «предыдущее видео есть»,
          // сам переход делает хоткей страницы (см. pressPageHotkey).
          const button = playerEl.querySelector(".ytp-prev-button");
          const video = getMovedVideo();
          if (button && !button.disabled && button.getAttribute("aria-disabled") !== "true") {
            pressPageHotkey(PREV_VIDEO_HOTKEY);
          } else if (video) {
            video.currentTime = 0; // предыдущего нет — начинаем сначала
          }
        };
    const goNext = isShorts
      ? () => {
          // Активен поиск по слову — шаг по его списку, не по ленте.
          if (YTFP.shortsSearch.next()) {
            return;
          }
          const button = document.querySelector(YTFP.SELECTORS.shortsNextButton);
          if (button) {
            button.click();
          }
        }
      : () => {
          YTFP.sleepTimer.resume();
          if (YTFP.settings.get().playlistsEnabled && YTFP.playlists?.isActive()) {
            YTFP.playlists.next();
            return;
          }
          if (YTFP.watchQueue.get().items.length > 0) {
            YTFP.watchQueue.playNext();
            return;
          }
          // Кнопка — только признак «следующее видео есть».
          if (playerEl.querySelector(".ytp-next-button")) {
            pressPageHotkey(NEXT_VIDEO_HOTKEY);
          }
        };
    const nav = YTFP.pipNav.build(pipWindow.document, {
      getVideo: getMovedVideo,
      onPrev: goPrev,
      onNext: goNext,
      // Шортс короче самого прыжка — ±30 секунд там не нужны.
      withJumpButtons: !isShorts
    });
    // Слой поверх кадра: значок паузы по центру и подпись перемотки.
    pipWindow.document.body.appendChild(nav.element);

    // Единственная панель окна — внизу. Ряд воспроизведения и кнопку боковой
    // колонки строят соседние модули, поэтому панель собирается последней,
    // когда обе части готовы.
    const controls = YTFP.pipControls.buildBar(pipWindow.document, {
      getVideo: getMovedVideo,
      isShorts,
      navRow: nav.row,
      chatToggle: chat ? chat.toggle : null,
      // В шортсах оценки живут в своей капсуле над панелью, по краям от
      // кнопки автоперехода.
      reactionButtons: isShorts ? reactions.buttons : null,
      copyButton: YTFP.pipExtras.buildCopyLinkButton(pipWindow.document, {
        getVideo: getMovedVideo,
        isShorts
      }),
      onOpenPlaylists: !isShorts ? () => related.openTab("playlists") : null,
      onPrev: goPrev,
      onNext: goNext
    });
    pipWindow.document.body.appendChild(controls.element);

    const chapterRow = progress.element.querySelector('.ytfp-chapters-ui');
    const placeChapterLabel = () => {
      const height = chapterRow && !chapterRow.hidden ? chapterRow.getBoundingClientRect().height : 0;
      controls.element.style.bottom = height > 0 ? `max(var(--ytfp-cap-lift), ${height + 24}px)` : '';
    };
    const chapterLayout = typeof pipWindow.ResizeObserver === 'function' ? new pipWindow.ResizeObserver(placeChapterLabel) : null;
    if (chapterRow) chapterLayout?.observe(chapterRow);
    pipWindow.addEventListener('resize',placeChapterLabel);
    placeChapterLabel();

    // Видимость не зависит от оставшегося после клика фокуса кнопки.
    const uiDoc = pipWindow.document, uiBody = uiDoc.body;
    let idleTimer, keyboardNavigation = false;
    function hasOpenToolSurface() {
      return Boolean(uiBody.querySelector(
        '[data-ytfp-tool-popover]:not([hidden]), .ytfp-more[open], .ytfp-chapters-list:not([hidden]), .ytfp-more-panel:not([hidden])'
      ));
    }
    function hideUi(event) {
      clearTimeout(idleTimer);
      if (uiBody.dataset.compact !== 'true') { uiBody.classList.remove('ytfp-ui-hidden'); return; }
      if (event?.type === 'blur' && (uiDoc.activeElement?.tagName === 'SELECT' || hasOpenToolSurface())) return;
      if (keyboardNavigation && uiDoc.activeElement !== uiBody && uiBody.contains(uiDoc.activeElement)) return;
      uiDoc.dispatchEvent(new pipWindow.Event('ytfp-dismiss-tool-popovers'));
      uiBody.classList.add('ytfp-ui-hidden');
      for (const details of uiBody.querySelectorAll('details[open]')) details.open = false;
      for (const menu of uiBody.querySelectorAll('.ytfp-more-panel')) menu.hidden = true;
    }
    function showUi(event) {
      if (event?.type === 'pointerdown') keyboardNavigation = false;
      uiBody.classList.remove('ytfp-ui-hidden');
      clearTimeout(idleTimer);
      if (!event?.target?.closest?.('.ytfp-bottom, .ytfp-progress-wrap, .ytfp-more-panel, .ytfp-chapters-ui, .ytfp-chapters-list, [data-ytfp-tool-popover], .ytfp-related-panel, .ytfp-related-toggle, .ytfp-chat-panel, .ytfp-reactions') && !hasOpenToolSurface()) {
        idleTimer = setTimeout(hideUi,2200);
      }
    }
    function keyUi(event) { if (event.key === 'Tab' || event.target?.closest?.('.ytfp-bottom, .ytfp-progress-wrap, .ytfp-chapters-ui, .ytfp-chapters-list, .ytfp-more-panel, [data-ytfp-tool-popover], .ytfp-related-panel, .ytfp-chat-panel')) { keyboardNavigation = true; showUi(event); } }
    uiDoc.addEventListener('pointermove',showUi,true);
    uiDoc.addEventListener('pointerdown',showUi,true);
    uiDoc.addEventListener('click',showUi,true);
    uiDoc.addEventListener('keydown',keyUi,true);
    uiDoc.documentElement.addEventListener('pointerleave',hideUi);
    pipWindow.addEventListener('blur',hideUi);
    const resumeSleep = (event) => { if (event.isTrusted) YTFP.sleepTimer.resume(); };
    uiDoc.addEventListener("pointerdown", resumeSleep, true);
    uiDoc.addEventListener("keydown", resumeSleep, true);
    const cleanupUi = () => {
      chapterLayout?.disconnect(); pipWindow.removeEventListener('resize',placeChapterLabel);
      clearTimeout(idleTimer);
      clearTimeout(titleSyncTimer);
      uiDoc.removeEventListener('pointermove',showUi,true); uiDoc.removeEventListener('pointerdown',showUi,true); uiDoc.removeEventListener('click',showUi,true);
      uiDoc.removeEventListener('keydown',keyUi,true); uiDoc.documentElement.removeEventListener('pointerleave',hideUi);
      pipWindow.removeEventListener('blur',hideUi);
      uiDoc.removeEventListener("pointerdown", resumeSleep, true);
      uiDoc.removeEventListener("keydown", resumeSleep, true);
    };
    hideUi();

    // Громкость колесом поверх видео; ползунок панели подтягивается следом.
    const wheel = YTFP.pipExtras.attachWheelVolume(pipWindow.document, {
      getVideo: getMovedVideo,
      onChange: controls.refreshBoost || controls.sync
    });

    Object.assign(state, { cleanupUi, overlay, controls, progress, related, nav, chat, reactions, wheel, titleObserver, titleTicker, applyTitleSettings });

    // Запоминаем размер окна (с дебаунсом). Таймер живёт в state,
    // чтобы restore() мог его погасить — иначе отложенный saveSize
    // прочитает размеры уже закрытого окна (нули) и затрёт сохранённые.
    // Подгонка окна под пропорции видео: после ресайза высоту снапим к
    // аспекту, чтобы не оставалось пустых технических полей вокруг видео.
    // resizeTo в Document PiP работает не всегда (нужна активация
    // пользователя) — тогда просто молча пропускаем.
    const ASPECT_SNAP_TOLERANCE_PX = 8;
    // Последняя попытка снапа: если Chrome зажал размер (минимум окна),
    // повторять тот же resizeTo бессмысленно — каждый вызов рождает новый
    // resize и цикл дёргал бы окно каждые 300 мс без конца.
    let lastSnapAttempt = null;
    const snapToVideoAspect = () => {
      if (!state || pipWindow.closed) {
        return;
      }
      const video = getMovedVideo();
      if (!video || !(video.videoWidth > 0) || !(video.videoHeight > 0)) {
        return;
      }
      const aspect = video.videoWidth / video.videoHeight;
      const frameWidth = pipWindow.outerWidth - pipWindow.innerWidth;
      const frameHeight = pipWindow.outerHeight - pipWindow.innerHeight;
      const maxWidth = Math.max(240, (pipWindow.screen?.availWidth || 1920) - 60);
      const maxHeight = Math.max(180, (pipWindow.screen?.availHeight || 1080) - 100);
      let targetInnerWidth = Math.min(pipWindow.innerWidth, maxWidth);
      let targetInnerHeight = Math.round(targetInnerWidth / aspect);
      if (targetInnerHeight > maxHeight) {
        targetInnerHeight = maxHeight;
        targetInnerWidth = Math.min(maxWidth, Math.round(targetInnerHeight * aspect));
      }
      if (Math.abs(targetInnerWidth - pipWindow.innerWidth) <= ASPECT_SNAP_TOLERANCE_PX &&
          Math.abs(targetInnerHeight - pipWindow.innerHeight) <= ASPECT_SNAP_TOLERANCE_PX) {
        lastSnapAttempt = null;
        return;
      }
      const attempt = `${targetInnerWidth}x${targetInnerHeight}`;
      if (attempt === lastSnapAttempt) {
        return; // тот же целевой размер уже не удался — не зацикливаемся
      }
      lastSnapAttempt = attempt;
      try {
        pipWindow.resizeTo(
          targetInnerWidth + frameWidth,
          targetInnerHeight + frameHeight
        );
      } catch (error) {
        // Нет активации пользователя — Chrome не разрешил, не страшно.
      }
    };

    // Гарантия «только видео»: плеер внутри окна всегда рисуется строго
    // в пропорциях видео и по центру (letterbox), какую бы форму окну ни
    // придали. Панели плеера («О видео» и т.п.) за пределы видео не вылезают.
    const layoutPlayer = () => {
      const video = getMovedVideo();
      const aspect =
        video && video.videoWidth > 0 && video.videoHeight > 0
          ? video.videoWidth / video.videoHeight
          : 16 / 9;
      const windowWidth = pipWindow.innerWidth;
      const windowHeight = pipWindow.innerHeight;
      let width = windowWidth;
      let height = Math.round(windowWidth / aspect);
      if (height > windowHeight) {
        height = windowHeight;
        width = Math.round(windowHeight * aspect);
      }
      const left = Math.round((windowWidth - width) / 2);
      const top = Math.round((windowHeight - height) / 2);
      // Инлайновые !important перебивают и наши стили, и стили YouTube.
      const style = playerEl.style;
      style.setProperty("position", "absolute", "important");
      style.setProperty("width", `${width}px`, "important");
      style.setProperty("height", `${height}px`, "important");
      style.setProperty("left", `${left}px`, "important");
      style.setProperty("top", `${top}px`, "important");
    };

    /**
     * Автовоспроизведение YouTube при смене видео иногда переставляет узел
     * #movie_player обратно на страницу, не закрывая окна: новое видео играет
     * на странице, а окно висит пустым. Узел при этом тот же самый, поэтому
     * просто забираем его назад — слушатели модулей окна остаются в силе.
     */
    const reclaimPlayer = () => {
      if (!state || pipWindow.closed || pipWindow.document.contains(playerEl)) {
        return;
      }
      const pageParent = playerEl.parentElement;
      if (pageParent) {
        // Страница могла перерисовать контейнер — вернём заглушку и оверлей.
        if (!placeholder.isConnected) {
          pageParent.insertBefore(placeholder, playerEl);
        }
        if (!state.overlay.isConnected) {
          state.overlay = YTFP.pipOverlay.build(pageParent, close);
        }
      }
      // Плеер был первым элементом тела окна — туда же и возвращаем.
      pipWindow.document.body.insertBefore(playerEl, pipWindow.document.body.firstChild);
      layoutPlayer();
      window.dispatchEvent(new Event("resize"));
    };
    state.reclaim = reclaimPlayer;

    const scheduleSaveSize = () => {
      clearTimeout(state && state.resizeTimer);
      if (!state) {
        return;
      }
      state.resizeTimer = setTimeout(() => {
        if (!pipWindow.closed) {
          if (YTFP.settings.get().autoFit) snapToVideoAspect();
          saveSize(pipWindow, getMovedVideo());
        }
      }, 300);
    };
    pipWindow.addEventListener("resize", () => {
      layoutPlayer();
      scheduleSaveSize();
      // Пинаем страницу: плеер YouTube пересчитывает размеры по resize.
      window.dispatchEvent(new Event("resize"));
    });

    // Смена видео в окне (рекомендации, плейлист, следующий шортс) —
    // новые пропорции и компактный индикатор времени; перепривязываемся при замене <video>.
    const onAspectChange = () => {
      layoutPlayer();
      if (YTFP.settings.get().autoFit) snapToVideoAspect();
    };
    const refreshTimeBadge = () => {
      const current = getMovedVideo();
      if (
        isShorts ||
        !current ||
        YTFP.playerApi.isAdShowing(current) ||
        YTFP.playerApi.isLive(current) ||
        !Number.isFinite(current.duration) ||
        current.duration <= 0
      ) {
        timeBadge.hidden = true;
        return;
      }
      const nextText = `${YTFP.utils.formatTime(current.currentTime)} / ${YTFP.utils.formatTime(current.duration)}`;
      if (timeBadge.textContent !== nextText) {
        timeBadge.textContent = nextText;
      }
      timeBadge.hidden = false;
    };
    const videoBinding = YTFP.ui.observeVideo(getMovedVideo, (current) => {
      current.addEventListener("loadedmetadata", onAspectChange);
      current.addEventListener("timeupdate", refreshTimeBadge);
      current.addEventListener("loadedmetadata", refreshTimeBadge);
      current.addEventListener("durationchange", refreshTimeBadge);
      current.addEventListener("emptied", refreshTimeBadge);
      refreshTimeBadge();
      return () => {
        current.removeEventListener("loadedmetadata", onAspectChange);
        current.removeEventListener("timeupdate", refreshTimeBadge);
        current.removeEventListener("loadedmetadata", refreshTimeBadge);
        current.removeEventListener("durationchange", refreshTimeBadge);
        current.removeEventListener("emptied", refreshTimeBadge);
      };
    }, { playerRoot: playerEl });
    state.videoBinding = videoBinding;

    YTFP.shortsRuntime.sync();

    YTFP.sleepTimer.attachVideo();

    // YouTube мог поставить inline-размеры под старый контейнер — пересчёт.
    layoutPlayer();
    window.dispatchEvent(new Event("resize"));
    // Событие идёт только после полной сборки, когда публичный progress track
    // уже подключён к PiP-документу и публикует ARIA-состояние.
    dispatchDocumentPipEvent(DOCUMENT_PIP_READY_EVENT);
    return true;
    } catch (error) {
      console.warn("[YTFP] Document PiP setup failed:", error);
      restore();
      if (!pipWindow.closed) {
        try { pipWindow.close(); } catch {}
      }
      return false;
    }
  }

  /** Вернуть плеер на страницу (закрывает окно; restore сработает по pagehide). */
  function close() {
    if (pendingLaunch) {
      pendingLaunch.controller.abort();
      pendingLaunch.pipWindow?.close();
    }
    if (state) {
      state.pipWindow.close();
    } else if (document.pictureInPictureElement) {
      document.exitPictureInPicture().catch(() => {});
    }
  }

  function restore() {
    if (!state) {
      return;
    }
    const {
      playerEl, placeholder, overlay, controls, progress, related, nav, chat, reactions,
      wheel, resizeTimer, rateGuardTimer, videoBinding,
      titleObserver, titleTicker, cleanups, applyTitleSettings
    } = state;
    if (progress) {
      dispatchDocumentPipEvent(DOCUMENT_PIP_CLOSED_EVENT);
    }
    // Сначала гасим таймеры и слушатели, потом обнуляем state.
    if (applyTitleSettings) {
      YTFP.settings.offChange(applyTitleSettings);
    }
    state.cleanupUi?.();
    clearTimeout(resizeTimer);
    clearTimeout(rateGuardTimer);
    clearInterval(titleTicker);
    if (titleObserver) {
      titleObserver.disconnect();
    }
    if (Array.isArray(cleanups)) {
      for (const fn of cleanups) {
        try { fn(); } catch {}
      }
    }
    videoBinding?.cleanup();
    controls?.cleanup();
    progress?.cleanup();
    related?.cleanup();
    nav?.cleanup();
    wheel?.cleanup();
    chat?.cleanup();
    reactions?.cleanup();
    // Режим поиска шортсов привязан к окну: окно закрылось — режим погас.
    state = null;

    // Снимаем letterbox-геометрию, которую задавал layoutPlayer, —
    // иначе плеер вернётся на страницу с фиксированными размерами окна.
    for (const property of ["position", "width", "height", "left", "top"]) {
      playerEl.style.removeProperty(property);
    }

    overlay?.remove();

    if (placeholder.parentElement) {
      placeholder.parentElement.insertBefore(playerEl, placeholder);
    } else {
      // Контейнер исчез (навигация) — пусть YouTube пересоздаст разметку сам.
      console.warn("[YTFP] Original container gone, player not restored in place");
    }
    placeholder.remove();

    // Плеер вернулся — пересчитать размеры под страницу.
    window.dispatchEvent(new Event("resize"));
  }

  async function toggle(options = {}) {
    if (isOpen()) {
      close();
      return true;
    }
    return open(options);
  }

  /**
   * Сторож размещения плеера: смена видео (чаще всего автовоспроизведение
   * YouTube) может вернуть плеер на страницу при живом окне. Если узел тот
   * же — забираем его назад в окно. Если страница пересоздала плеер новым
   * узлом или сменился тип страницы (watch/shorts), окно честно закрываем:
   * его контролы построены вокруг старого узла. Зовётся из сторожевого
   * таймера inject-button и после SPA-навигации.
   */
  function ensurePlayerPlacement() {
    if (!state || state.pipWindow.closed || !YTFP.playerApi.isPlayerPage()) {
      return;
    }
    if (YTFP.playerApi.isShortsPage() !== state.isShorts) {
      close();
      return;
    }
    const selector = state.isShorts
      ? YTFP.SELECTORS.shortsPlayerRoot
      : YTFP.SELECTORS.playerRoot;
    const pagePlayer = document.querySelector(selector);
    if (pagePlayer && pagePlayer !== state.playerEl) {
      // Странице старый узел больше не нужен: восстановление по заглушке
      // поставило бы второй #movie_player рядом с новым. Убираем заглушку —
      // restore() оставит старый узел умирать вместе с окном.
      state.placeholder.remove();
      close();
      return;
    }
    state.reclaim();
  }

  return { open, openVideo, close, toggle, isOpen, getMovedPlayer, ensurePlayerPlacement };
})();
