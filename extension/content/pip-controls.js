"use strict";

var YTFP = globalThis.YTFP || (globalThis.YTFP = {});

// Панель дополнительных функций внутри PiP-окна.
// Родные контролы YouTube (таймлайн, главы, субтитры, next/prev) переезжают
// вместе с плеером, поэтому здесь только то, чего у YouTube нет:
// A-B повтор, быстрая скорость, громкость 0–300%, кнопка возврата.
YTFP.pipControls = (() => {
  // Локализация с фолбэком: расширение работает и без записи в messages.json.
  function t(key, fallback) {
    return chrome.i18n.getMessage(key) || fallback;
  }

  // Монохромные SVG-иконки (сетка 24x24, fill: currentColor).
  const ICONS = {
    play: "M8 5v14l11-7z",
    pause: "M6 19h4V5H6v14zm8-14v14h4V5h-4z",
    skip: "M4 6v12l8.5-6L4 6zm9 0v12l8.5-6L13 6z",
    loop: "M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z",
    volume: "M3 9v6h4l5 5V4L7 9H3zm13.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4z",
    volumeMuted:
      "M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0" +
      "c0 .94-.2 1.82-.54 2.64l1.51 1.51A8.796 8.796 0 0 0 21 12c0-4.28-2.99-7.86-7-8.77" +
      "v2.06c2.89.86 5 3.54 5 6.71zM4.27 3 3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25" +
      "c-.67.52-1.42.93-2.25 1.18v2.06a8.99 8.99 0 0 0 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4 9.91 6.09 12 8.18V4z",
    sleep: "M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z",
    back: "M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z",
    // Автовоспроизведение: рамка с треугольником play внутри — тот же язык,
    // что у родной кнопки автозапуска YouTube.
    autoplay: "M19 5H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2zm0 12H5V7h14v10zM10 9.5v5l4-2.5-4-2.5z",
    // Автопереход к следующему шортсу: та же рамка, что у автовоспроизведения,
    // но стрелка вниз — лента шортсов листается сверху вниз.
    shortsAutoNext:
      "M19 5H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2z" +
      "m0 12H5V7h14v10zM8 10h8l-4 5z",
    // Лупа: поиск шортсов по слову.
    search:
      "M15.5 14h-.79l-.28-.27C15.41 12.59 16 11.11 16 9.5 16 5.91 13.09 3 9.5 3" +
      "S3 5.91 3 9.5 5.91 16 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99" +
      "L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5" +
      " 11.99 14 9.5 14z"
  };

  /** Отдаёт дорожке ползунка долю пройденного — по ней рисуется заливка. */
  const paintSlider = slider => YTFP.ui.paintSlider(slider);

  function createIcon(doc, name) { return YTFP.ui.icon(doc, ICONS[name], 14); }

  /** content — строка или DOM-узел (иконка). */
  function createButton(doc, content, title, onClick) {
    const button = doc.createElement("button");
    button.className = "ytfp-btn";
    if (typeof content === "string") {
      button.textContent = content;
    } else {
      button.appendChild(content);
    }
    YTFP.tooltips.attach(button, title);
    button.addEventListener("click", onClick);
    return button;
  }

  /**
   * Строит панель в документе PiP-окна.
   * Возвращает объект с cleanup() для снятия слушателей с <video>.
   */
  function buildBar(pipDocument, { getVideo, isShorts, navRow, chatToggle, reactionButtons, copyButton, onOpenPlaylists, onPrev, onNext }) {
    const bar = pipDocument.createElement("div");
    // Единственная панель окна — внизу. Ряд воспроизведения (navRow) и кнопку
    // боковой колонки (chatToggle) строят соседние модули, сюда они приходят
    // готовыми: панель одна, а собирается из трёх источников.
    bar.className = "ytfp-bottom";
    if (isShorts || YTFP.settings.get().compactMode) {
      bar.classList.add("ytfp-bottom--compact");
    }
    // Узкое вертикальное окно шортсов: компактная панель без нишевых
    // кнопок (A-B и промотки интеграций), с короткими ползунками.
    if (isShorts) {
      bar.classList.add("ytfp-bottom--narrow");
    }

    // --- A-B повтор ---------------------------------------------------------
    let pointA = null;
    let pointB = null;

    const abButton = createButton(
      pipDocument,
      "A-B",
      t("abTooltip", "A-B loop: click 1 sets A, click 2 sets B, click 3 resets"),
      () => {
        const video = getVideo();
        if (!video) {
          return;
        }
        if (pointA === null) {
          pointA = video.currentTime;
          abButton.textContent = `A ${YTFP.utils.formatTime(pointA)}…`;
          abButton.classList.add("ytfp-btn--active");
        } else if (pointB === null) {
          pointB = video.currentTime;
          if (pointB <= pointA) {
            // B раньше A — бессмысленно, сбрасываем.
            resetAb();
            return;
          }
          abButton.textContent = `${YTFP.utils.formatTime(pointA)}–${YTFP.utils.formatTime(pointB)}`;
        } else {
          resetAb();
        }
      }
    );

    function resetAb() {
      pointA = null;
      pointB = null;
      abButton.textContent = "A-B";
      abButton.classList.remove("ytfp-btn--active");
    }

    function onTimeUpdate() {
      const video = getVideo();
      // Во время рекламы currentTime — время ролика: цикл не применяем,
      // иначе перемотка стала бы пропуском рекламы.
      if (!video || YTFP.playerApi.isAdShowing()) {
        return;
      }
      const target = YTFP.utils.abLoopTarget(video.currentTime, pointA, pointB);
      if (target !== null) {
        video.currentTime = target;
      }
    }

    // --- Loop всего видео -----------------------------------------------------
    const loopButton = createButton(
      pipDocument,
      createIcon(pipDocument, "loop"),
      t("loopTooltip", "Loop this video"),
      () => {
        const video = getVideo();
        if (!video) {
          return;
        }
        video.loop = !video.loop;
        loopButton.classList.toggle("ytfp-btn--active", video.loop);
        loopButton.setAttribute("aria-pressed", String(video.loop));
      }
    );

    // --- Автовоспроизведение --------------------------------------------------
    // Флаг читает pip-controller по окончании видео (когда очередь пуста).
    // Здесь только переключатель и его подсветка.
    // Локальное состояние, а не чтение настроек на каждый клик: кэш настроек
    // обновляется асинхронно через storage.onChanged, и два быстрых клика
    // прочитали бы одно и то же значение.
    let isAutoplayOn = Boolean(YTFP.settings.get().autoplayNext);
    const autoplayButton = createButton(
      pipDocument,
      createIcon(pipDocument, "autoplay"),
      t("autoplayTooltip", "Autoplay: start the next video when this one ends"),
      () => {
        isAutoplayOn = !isAutoplayOn;
        autoplayButton.classList.toggle("ytfp-btn--active", isAutoplayOn);
        autoplayButton.setAttribute("aria-pressed", String(isAutoplayOn));
        chrome.storage.sync.set({ autoplayNext: isAutoplayOn }).catch(() => {});
      }
    );
    autoplayButton.classList.toggle("ytfp-btn--active", isAutoplayOn);
    autoplayButton.setAttribute("aria-pressed", String(isAutoplayOn));

    // --- Автопереход к следующему шортсу --------------------------------------
    // Тот же приём, что у автовоспроизведения: локальный флаг + запись в
    // настройки. Сам переход делает pip-controller по окончании ролика,
    // он читает shortsAutoNext на каждом тике.
    let isShortsAutoOn = Boolean(YTFP.settings.get().shortsAutoNext);
    const shortsAutoButton = createButton(
      pipDocument,
      createIcon(pipDocument, "shortsAutoNext"),
      t("shortsAutoTooltip", "Auto-advance to the next short"),
      () => {
        isShortsAutoOn = !isShortsAutoOn;
        shortsAutoButton.classList.toggle("ytfp-btn--active", isShortsAutoOn);
        shortsAutoButton.setAttribute("aria-pressed", String(isShortsAutoOn));
        chrome.storage.sync.set({ shortsAutoNext: isShortsAutoOn }).catch(() => {});
      }
    );
    shortsAutoButton.classList.toggle("ytfp-btn--active", isShortsAutoOn);
    shortsAutoButton.setAttribute("aria-pressed", String(isShortsAutoOn));

    // --- Play/pause -------------------------------------------------------------
    // Родные контролы YouTube в окне скрыты, поэтому пауза живёт здесь.
    const playButton = createButton(
      pipDocument,
      createIcon(pipDocument, "pause"),
      t("playTooltip", "Play / pause"),
      () => {
        const video = getVideo();
        if (!video) {
          return;
        }
        if (video.paused) {
          YTFP.sleepTimer?.resume();
          video.play().catch(() => {});
        } else {
          video.pause();
        }
      }
    );

    function refreshPlayIcon() {
      const video = getVideo();
      playButton.replaceChildren(
        createIcon(pipDocument, video && video.paused ? "play" : "pause")
      );
      // Заодно синхронизируем подсветку loop: у <video> нет события "loop",
      // а само видео могло смениться (рекомендации, плейлист, шортсы).
      loopButton.classList.toggle("ytfp-btn--active", Boolean(video && video.loop));
      loopButton.setAttribute("aria-pressed", String(Boolean(video && video.loop)));
    }

    // --- Прямой эфир ----------------------------------------------------------
    // На обычном видео кнопки нет вообще. На стриме: у края эфира горит
    // красная точка LIVE, при заметном отставании — на сколько отстали,
    // клик возвращает к эфиру. Что считать «у края», решает единая проверка
    // playerApi.isAtLiveEdge() — та же, что красит полоску прогресса.
    const liveButton = pipDocument.createElement("button");
    liveButton.className = "ytfp-btn ytfp-btn--live";
    YTFP.tooltips.attach(liveButton, t("liveTooltip", "Jump to the live edge"));
    const liveDot = pipDocument.createElement("span");
    liveDot.className = "ytfp-live-dot";
    const liveLabel = pipDocument.createElement("span");
    liveButton.append(liveDot, liveLabel);
    liveButton.addEventListener("click", () => {
      YTFP.playerApi.seekToLive(getVideo());
    });

    function refreshLiveState() {
      const video = getVideo();
      const isLive = Boolean(video) &&
        !YTFP.playerApi.isAdShowing(video) &&
        YTFP.playerApi.isLive(video);
      liveButton.hidden = !isLive;
      if (!isLive) {
        return;
      }
      const atEdge = YTFP.playerApi.isAtLiveEdge(video);
      liveButton.classList.toggle("ytfp-btn--live-edge", atEdge);
      if (atEdge) {
        liveLabel.textContent = t("liveLabel", "LIVE");
      } else {
        const behind = YTFP.utils.behindLiveSeconds(
          YTFP.playerApi.getLiveEdge(video),
          video.currentTime
        );
        liveLabel.textContent = behind === null
          ? t("liveUnknownShort", "LIVE ?")
          : `−${YTFP.utils.formatTime(behind)}`;
      }
    }

    // --- Скорость: ползунок с шагами -----------------------------------------
    const speedWrap = pipDocument.createElement("div");
    speedWrap.className = "ytfp-speed";
    YTFP.tooltips.attach(speedWrap, t("speedTooltip", "Playback speed"));

    const speedSlider = pipDocument.createElement("input");
    speedSlider.type = "range";
    speedSlider.setAttribute("aria-label", t("speedTooltip", "Playback speed"));
    // Границы выравниваем по шагу: сетка range считается от min, и при
    // шаге 0.1 от 0.25 ровной единицы в ней не было — браузер подменял
    // 1x на ближайшее допустимое 1.05x.
    let speedStep = YTFP.settings.get().speedStep;
    let speedRange = YTFP.utils.speedSliderRange(
      YTFP.SPEED_MIN,
      YTFP.SPEED_MAX,
      speedStep
    );
    speedSlider.min = String(speedRange.min);
    speedSlider.max = String(speedRange.max);
    speedSlider.step = String(speedStep);
    speedSlider.value = "1";

    const directSpeed = YTFP.surfaceControls.speed(pipDocument, getVideo);
    YTFP.surfaceControls.install(pipDocument);

    function refreshSpeedControls() {
      const video = getVideo();
      const rate = video ? video.playbackRate : 1;
      speedSlider.value = String(rate);
      paintSlider(speedSlider);
      directSpeed.sync();
    }

    speedSlider.addEventListener("input", () => {
      const video = getVideo();
      if (video) {
        video.playbackRate = Number(speedSlider.value);
      }
      paintSlider(speedSlider);
    });

    speedWrap.append(speedSlider, directSpeed.element);

    // --- Громкость 0–300% (Web Audio) + быстрый Mute/Unmute ------------------
    const boostWrap = pipDocument.createElement("div");
    boostWrap.className = "ytfp-boost";
    YTFP.tooltips.attach(boostWrap, t("boostTooltip", "Volume: 0–100% quieter, above 100% boost"));

    let volumeBeforeMute = null;
    let lastMutedIcon = null;
    const muteButton = pipDocument.createElement("button");
    muteButton.type = "button";
    muteButton.className = "ytfp-btn ytfp-mute-btn";
    muteButton.appendChild(createIcon(pipDocument, "volume"));
    lastMutedIcon = false;

    const boostSlider = pipDocument.createElement("input");
    boostSlider.type = "range";
    boostSlider.min = "0";
    boostSlider.max = String(YTFP.settings.get().volumeBoostMax);
    boostSlider.step = "10";
    boostSlider.value = String(YTFP.audioBoost.getBoostPercent());
    boostSlider.setAttribute("aria-label", t("volumeShort", "Volume"));

    const boostLabel = pipDocument.createElement("span");
    boostLabel.textContent = `${boostSlider.value}%`;

    function refreshMuteButton(percent, video) {
      const isMuted = Boolean(video && video.muted) || percent === 0;
      if (!isMuted && percent > 0) {
        volumeBeforeMute = percent;
      }
      muteButton.classList.toggle("ytfp-mute-btn--muted", isMuted);
      muteButton.setAttribute("aria-pressed", String(isMuted));
      if (lastMutedIcon !== isMuted) {
        lastMutedIcon = isMuted;
        muteButton.replaceChildren(createIcon(pipDocument, isMuted ? "volumeMuted" : "volume"));
      }
      YTFP.tooltips.attach(
        muteButton,
        isMuted ? t("unmuteTooltip", "Unmute") : t("muteTooltip", "Mute")
      );
    }

    muteButton.addEventListener("click", () => {
      const video = getVideo();
      if (!video) return;
      const current = YTFP.audioBoost.getBoostPercent(video);
      if (video.muted || current === 0) {
        video.muted = false;
        const fallbackVolume = video.volume > 0 ? Math.round(video.volume * 100) : 100;
        const target = volumeBeforeMute !== null && volumeBeforeMute > 0 ? volumeBeforeMute : fallbackVolume;
        const restore = Math.min(target, YTFP.settings.get().volumeBoostMax);
        YTFP.audioBoost.setBoostPercent(video, restore);
      } else {
        volumeBeforeMute = current;
        video.muted = true;
      }
      refreshBoost();
    });

    boostSlider.addEventListener("input", () => {
      const video = getVideo();
      const ok = YTFP.audioBoost.setBoostPercent(video, Number(boostSlider.value));
      if (!ok) {
        refreshBoost();
        return;
      }
      boostLabel.textContent = `${boostSlider.value}%`;
      paintSlider(boostSlider);
      refreshMuteButton(Number(boostSlider.value), video);
    });

    // Громкость поменяли мимо ползунка (колесо мыши) — подтянуть его и подпись.
    function refreshBoost() {
      const video = getVideo();
      const percent = YTFP.audioBoost.getBoostPercent(video);
      boostSlider.value = String(percent);
      boostLabel.textContent = `${percent}%`;
      paintSlider(boostSlider);
      refreshMuteButton(percent, video);
    }

    boostWrap.append(muteButton, boostSlider, boostLabel);
    // Стартовая заливка дорожек: дальше их красят refresh-функции.
    paintSlider(speedSlider);
    paintSlider(boostSlider);

    // --- Ночной режим ---------------------------------------------------------
    // Клик по Луне циклом убавляет синий канал: off → warm → deep → off.
    pipDocument.body.appendChild(YTFP.nightMode.createFilters(pipDocument));

    let nightLevel = YTFP.nightMode.normalize(YTFP.settings.get().nightMode);

    const nightButton = createButton(
      pipDocument,
      createIcon(pipDocument, "sleep"),
      t("nightTooltip", "Night mode: cuts blue light (click to change strength)"),
      () => {
        nightLevel = YTFP.nightMode.next(nightLevel);
        applyNightLevel();
        // Запоминаем между сессиями.
        chrome.storage.sync.set({ nightMode: nightLevel }).catch(() => {});
      }
    );
    nightButton.classList.add("ytfp-btn--night");

    function applyNightLevel() {
      YTFP.nightMode.applyTo(pipDocument, nightLevel);
      nightButton.classList.toggle("ytfp-btn--active", nightLevel !== "off");
      nightButton.setAttribute("aria-pressed", String(nightLevel !== "off"));
      const nightState = nightLevel === "deep"
        ? t("nightStateDeep", "Deep")
        : nightLevel === "warm"
          ? t("nightStateWarm", "Warm")
          : t("nightStateOff", "Off");
      const nightLabel = `${t("toolNight", "Night mode")}: ${nightState}`;
      nightButton.setAttribute("aria-label", nightLabel);
      nightButton.setAttribute("data-ytfp-tip", nightLabel);
      // Заливка кнопки показывает силу режима — отдельной подписи не нужно.
      nightButton.dataset.night = nightLevel;
    }

    applyNightLevel();

    const sleep = YTFP.pipSleep.build(pipDocument);
    const sleepWrap = sleep.element;
    const captions = YTFP.pipCaptions.build(pipDocument);
    const sizes = YTFP.windowSize.build(pipDocument, getVideo);
    const history = isShorts && YTFP.pipHistory
      ? YTFP.pipHistory.build(pipDocument)
      : null;
    const playlistsButton = !isShorts && onOpenPlaylists && YTFP.pipPlaylists
      ? YTFP.pipPlaylists.buildMenuButton(pipDocument, () => {
          menu.element.open = false;
          onOpenPlaylists();
        })
      : null;
    const channelProfile = YTFP.channelProfiles.build(pipDocument);
    const menu = YTFP.pipMenu.build(pipDocument, [
      ...(!isShorts ? [["ab", "toolAb", "A–B repeat", abButton], ["loop", "toolLoop", "Repeat video", loopButton],
      ["autoplay", "toolAutoplay", "Autoplay", autoplayButton]] : []),
      ["copy", "toolCopy", "Copy link", copyButton], ["night", "toolNight", "Night mode", nightButton],
      ["sleep", "toolSleep", "Sleep timer", sleepWrap], ["comments", "toolComments", "Comments / chat", chatToggle],
      ["profile", "profileSave", "Remember for this channel", channelProfile.element],
      ["captions", "toolCaptions", "Captions", captions.element], ["size", "toolSize", "Window size", sizes],
      ...(playlistsButton ? [["playlists", "playlistsTitle", "Playlists", playlistsButton.element, true, (s) => Boolean(s.playlistsEnabled)]] : []),
      ...(history ? [["history", "shortsHistory", "History", history.element, false]] : [])
    ]);
    const search = isShorts ? YTFP.pipSearch.build(pipDocument) : null;

    // --- Сборка панели --------------------------------------------------------
    // Две строки: сверху воспроизведение по центру, снизу всё остальное —
    // ползунок и кнопки слева, кнопки и ползунок справа. Раньше строка была
    // одна и переносилась сама, когда не влезала: место переноса зависело от
    // ширины окна, и play уезжал из центра.
    function makeRow(className, ...children) {
      const row = pipDocument.createElement("div");
      row.className = `ytfp-row ${className}`.trim();
      row.append(...children);
      return row;
    }

    function makeGroup(...children) {
      const group = pipDocument.createElement("div");
      group.className = "ytfp-group";
      group.append(...children);
      return group;
    }

    /**
     * Строка воспроизведения: кнопки по центру, справа — эфир. Слева от них
     * пустая распорка той же доли ширины: без неё кнопка эфира сдвигала бы
     * play из центра, а на обычном видео (кнопка скрыта) ряд прыгал бы.
     */
    function makeNavRow(playbackRow) {
      const spacer = pipDocument.createElement("div");
      spacer.className = "ytfp-nav-side";
      const liveSlot = pipDocument.createElement("div");
      liveSlot.className = "ytfp-nav-side ytfp-nav-side--end";
      liveSlot.appendChild(liveButton);
      return makeRow("ytfp-row--nav", spacer, playbackRow, liveSlot);
    }

    if (isShorts) {
      YTFP.tooltips.attach(boostWrap, t('volumeShort','Volume'));
      const reactionPair = (Array.isArray(reactionButtons)
        ? reactionButtons
        : [reactionButtons?.like, reactionButtons?.dislike]
      ).filter(Boolean);
      bar.append(
        makeNavRow(navRow || playButton),
        makeRow('ytfp-row--shorts-volume', boostWrap),
        makeRow('ytfp-row--shorts-tools', ...reactionPair, directSpeed.element, shortsAutoButton, search.element, menu.element),
        menu.pins
      );
    } else {
      bar.append(
        makeNavRow(navRow || playButton),
        makeRow("ytfp-row--main", makeGroup(boostWrap), makeGroup(speedWrap, menu.element)),
        menu.pins
      );
    }

    function applySettings(settings) {
      bar.classList.toggle("ytfp-bottom--compact", isShorts || settings.compactMode);
      pipDocument.documentElement.style.setProperty("--ytfp-cap-user", String(settings.panelScale / 100));
      speedStep = settings.speedStep;
      speedRange = YTFP.utils.speedSliderRange(YTFP.SPEED_MIN, YTFP.SPEED_MAX, speedStep);
      speedSlider.min = String(speedRange.min); speedSlider.max = String(speedRange.max); speedSlider.step = String(speedStep);
      boostSlider.max = String(settings.volumeBoostMax);
      isAutoplayOn = settings.autoplayNext; isShortsAutoOn = settings.shortsAutoNext;
      autoplayButton.classList.toggle("ytfp-btn--active", isAutoplayOn);
      autoplayButton.setAttribute("aria-pressed", String(isAutoplayOn));
      shortsAutoButton.classList.toggle("ytfp-btn--active", isShortsAutoOn);
      shortsAutoButton.setAttribute("aria-pressed", String(isShortsAutoOn));
      nightLevel = settings.nightMode; applyNightLevel();
      refreshSpeedControls(); refreshBoost();
    }
    YTFP.settings.onChange(applySettings);
    YTFP.audioBoost.onChange(refreshBoost);
    applySettings(YTFP.settings.get());

    // Слушатели на <video> с перепривязкой при замене элемента внутри плеера.
    const onNavigateResetAb = () => resetAb();
    document.addEventListener("yt-navigate-finish", onNavigateResetAb);
    const videoBinding = YTFP.ui.observeVideo(getVideo, (video) => {
      resetAb();
      video.addEventListener("timeupdate", onTimeUpdate);
      video.addEventListener("timeupdate", refreshLiveState);
      video.addEventListener("ratechange", refreshSpeedControls);
      video.addEventListener("play", refreshPlayIcon);
      video.addEventListener("pause", refreshPlayIcon);
      video.addEventListener("volumechange", refreshBoost);
      video.addEventListener("loadedmetadata", resetAb);
      refreshSpeedControls();
      refreshPlayIcon();
      refreshLiveState();
      refreshBoost();
      return () => {
        video.removeEventListener("timeupdate", onTimeUpdate);
        video.removeEventListener("timeupdate", refreshLiveState);
        video.removeEventListener("ratechange", refreshSpeedControls);
        video.removeEventListener("play", refreshPlayIcon);
        video.removeEventListener("pause", refreshPlayIcon);
        video.removeEventListener("volumechange", refreshBoost);
        video.removeEventListener("loadedmetadata", resetAb);
      };
    });

    // Горячие клавиши внутри PiP-окна: фокус там, страница их не слышит.
    const hotkeys = YTFP.playbackHotkeys.attach(pipDocument,{getVideo,isShorts,onPrev,onNext,refreshBoost});

    function cleanup() {
      directSpeed.cleanup();
      document.removeEventListener("yt-navigate-finish", onNavigateResetAb);
      videoBinding.cleanup();
      hotkeys.cleanup();
      sleep.cleanup(); captions.cleanup(); menu.cleanup(); channelProfile?.cleanup?.(); search?.cleanup(); history?.cleanup(); playlistsButton?.cleanup();
      YTFP.settings.offChange(applySettings);
      YTFP.audioBoost.offChange(refreshBoost);
    }

    return { element: bar, cleanup, refreshBoost };
  }

  return { buildBar };
})();
