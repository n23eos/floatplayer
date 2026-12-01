## Context

FloatPlayer — Chrome Manifest V3 расширение на vanilla JS/CSS без сборщика с 354 регрессионными тестами Vitest и 9 спецификациями OpenSpec (включая контракт совместимости PawPlay v1). Пользовательские доработки не должны добавлять новые permissions, внешние зависимости или нарушать порядок загрузки `content_scripts` в `extension/manifest.json`.

## Goals / Non-Goals

- **Goals**:
  - Устранить выявленные дефекты надёжности (потеря слушателей после замены `<video>`, наложение кнопок в `pip-related.js`, сломанная сетка очереди, игнорирование очереди кнопкой `Next`, преждевременное автоскрытие UI над боковыми панелями, лишние DOM-сканирования в `titleObserver` и `inject-button`).
  - Добавить удобные мелочи без усложнения панели: кликабельный Mute/Unmute на иконке динамика, компактное время видео в верхней плашке, очистку очереди и запуск ролика кликом из очереди, закрытие боковых панелей по `Escape`.
  - Реализовать опциональную систему локальных персональных плейлистов (`playlistsEnabled: false` по умолчанию) с полным управлением, воспроизведением (порядок/повтор/перемешивание) и быстрым добавлением из PiP, рекомендаций, панели страницы и превью главной.
- **Non-Goals**:
  - Авторизация в YouTube API или облачная синхронизация плейлистов.
  - Изменение публичного контракта `data-ytfp-document-pip` / `data-ytfp-progress-track` v1.

## Decisions

1. **Перепривязка `<video>` (`YTFP.ui.observeVideo`)**:
   - Вынести компактный хелпер в `extension/content/ui.js`, который следит за `playerRoot` через `MutationObserver({ childList: true, subtree: true })` и `yt-navigate-finish`, перепривязывая обработчики при смене экземпляра `<video>` и снимая их при `cleanup()`.
   - Использовать в `pip-controls.js`, `pip-nav.js`, `pip-related.js`, `pip-controller.js`.
2. **Хранилище плейлистов (`extension/shared/playlists-store.js`)**:
   - Отдельный общий модуль в `extension/shared/`, загружаемый в `manifest.json` сразу после `shared/local-records.js`, а также в `options/options.html` и `tests/helpers/extension-env.js`.
   - Хранение в `chrome.storage.local`: один ключ `playlist:<id>` на плейлист + ключ `playlistMeta` (`{ selectedId }`). Это избегает гонок перезаписи между вкладками и укладывается в локальную квоту (до 50 плейлистов, до 500 видео на плейлист).
   - Полная валидация `videoId` (`/^[A-Za-z0-9_-]{11}$/`), обрезка строк, безопасный экспорт/импорт JSON без `innerHTML`.
3. **Runtime плейлиста (`extension/content/playlists.js`) и UI (`extension/content/pip-playlists.js`)**:
   - `YTFP.playlists` живёт в контексте вкладки (переживает закрытие/повторное открытие PiP, как `sleepTimer` и `watchQueue`), реагирует на `YTFP.settings.onChange` и `chrome.storage.onChanged` (local).
   - Приоритет автоперехода по `ended`: `sleepTimer.blocksAdvance()` → `video.loop` → `isLive` → `watchQueue.playNext()` → `playlists.handleEnded()` → `autoplayNext`.
   - Приоритет кнопок `Next` / `Prev` в `pip-controller.js`: активный плейлист (`playlists.isActive()`) → очередь (`watchQueue.get().items.length > 0` для `Next`) → стандартный хоткей YouTube (`Shift+N`/`Shift+P`).
   - В `pip-related.js`: при `playlistsEnabled === true` вверху панели показываются вкладки «Рекомендации» / «Плейлисты»; при `false` панель идентична прежней.
   - В `pip-controls.js` / `pip-menu.js`: инструмент `playlists` присутствует в меню (и закрепляем в `pinnedTools`), но автоматически скрыт (`hidden = true`), когда `playlistsEnabled === false`.
   - В `page-panel.js`: инструмент `playlists` (быстрый выбор плейлиста и добавление/удаление текущего видео) виден только при `playlistsEnabled === true` (закрепляем в `pagePinnedTools`).
   - В `thumbnail-launch.js`: вторая маленькая кнопка `+` на превью создаётся и обновляется только при `YTFP.settings?.get?.().playlistsEnabled === true`, что сохраняет 100% обратную совместимость и существующие тесты при дефолте `false`.
4. **Локализация и валидация**:
   - Полноценные строки EN и RU; остальные 12 локалей получают английский fallback (с соблюдением строгого совпадения ключей в `tests/i18n.test.js`).
   - Никаких новых разрешений в `manifest.json`; версия обновляется до `1.23.0` синхронно в `manifest.json`, `package.json` и `package-lock.json`.

## Risks / Trade-offs

- **Ширина боковой панели PiP**: в узком окне 360×300 панель `min(46%, 240px)` может быть около 165–240px — все элементы управления плейлистом и карточки очереди должны использовать `min-width: 0`, `flex-wrap: wrap` и компактные кнопки без горизонтального переполнения.
- **Тестовый стенд vs живой YouTube**: стенд подменяет роутер YouTube (`yt-navigate`) и `chrome.storage`; интеграцию на живом YouTube необходимо отметить как ограничение.
