# Tasks

## 1. OpenSpec и гигиена спецификаций
- [x] 1.1 Оформить изменение `polish-and-hardening`, разбить длинное требование в `player-usability` и поправить опечатку в `companion-extension-compatibility`.
- [x] 1.2 Проверить `npm run spec:check` без ошибок и без предупреждений `[INFO]`.

## 2. Ядро PiP, воспроизведение, live, звук и горячие клавиши
- [x] 2.1 Усилить жизненный цикл `pip-controller.js` (ранний `state`, закрытие осиротевшего окна, `try/catch`, таймер `playbackRate`, защита `showUi`/клавиатуры/ресайза) и ограничение ширины в `window-size.js`.
- [x] 2.2 Исправить `playback-hotkeys.js` (игнор модификаторов, фокус на кнопках, `0-9` на эфире).
- [x] 2.3 Исправить `player-api.js`, `audio-boost.js`, `sleep-timer.js`, `pip-sleep.js`.
- [x] 2.4 Исправить `pip-controls.js` (Shorts реакции, `speedWrap`, `muteButton`, sync `directSpeed`).
- [x] 2.5 Исправить `pip-progress.js` (вынос `.ytfp-chapters-list` в `body`, закрытие по клику без паузы, реклама в Shorts, `End` на эфире, клики/NaN/кеш глав) и `pip-menu.js`, `pip-tooltip.js`, `pip-nav.js`, `settings.js`.

## 3. Функциональные модули, страница YouTube и производительность
- [x] 3.1 Исправить `page-controls.js`, `page-panel.js`, `panel-position.js` (ночной режим при загрузке, защита ввода в поповерах, `pointerId`).
- [x] 3.2 Исправить гонки и отказы в `playlists-store.js`, `playlists.js`, `pip-playlists.js`, `watch-queue.js`.
- [x] 3.3 Исправить `pip-reactions.js`, `video-metadata.js`, `inject-button.js`, `sponsor-block.js`.
- [x] 3.4 Исправить `pip-comments.js`, `pip-chat.js`, `pip-related.js`, `pip-history.js`, `pip-captions.js`, `captions-bridge.js`, `pip-search.js`, `pip-extras.js`.
- [x] 3.5 Оптимизировать и почистить `shorts-runtime.js`, `thumbnail-launch.js`, `channel-profiles.js`, `surface-controls.js`.

## 4. Интерфейс, CSS, доступность, локализация и документация
- [x] 4.1 Обновить `options` (`options.js`, `options.html`, `options.css`, `local-data.js`), `popup` (`popup.html`, `popup.css`, `popup.js`) и `welcome` (`welcome.css`, `welcome.js`).
- [x] 4.2 Очистить и доработать `extension/pip/pip.css` (мёртвые селекторы, дубли, слои глав, узкие реакции, Shorts реакции, `:focus-visible`, `prefers-reduced-motion`).
- [x] 4.3 Обновить все 14 локалей в `extension/_locales/` и актуализировать `README.md` / `README.ru.md`.

## 5. Версия, тесты, сборка, визуальная проверка и архивация
- [x] 5.1 Поднять версию до `1.23.1` и добавить регрессионные тесты.
- [x] 5.2 Выполнить `npm run spec:check`, `npm run check`, `npm test`, `npm run build`.
- [x] 5.3 Провести визуальную и интерактивную проверку в браузере через `npm run preview` (options, popup, welcome, Watch PiP 360×300, Shorts PiP 360×300).
- [x] 5.4 Обновить `STATUS.md`, просмотреть `git diff`, архивировать OpenSpec-изменение и перепроверить `npm run spec:check` и `git diff --check`.
