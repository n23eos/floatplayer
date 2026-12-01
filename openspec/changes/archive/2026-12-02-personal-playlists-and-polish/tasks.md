## 1. Улучшения надёжности, UX и оптимизация

- [x] 1.1 Добавить `YTFP.ui.observeVideo` в `extension/content/ui.js` и перевести `pip-controls.js`, `pip-nav.js`, `pip-related.js`, `pip-controller.js` на перепривязку к новому `<video>` и сброс A–B при смене видео.
- [x] 1.2 Исправить вёрстку карточек рекомендаций и очереди в `pip-related.js` и `pip.css` (раздельные кнопки без наложения, `:focus-within`, запуск элемента очереди кликом, очистка очереди и счётчик), добавить `playItem`/`clear` в `watch-queue.js`.
- [x] 1.3 Обновить `goNext`/`goPrev` в `pip-controller.js` с приоритетом активного плейлиста и очереди; добавить кликабельную кнопку Mute/Unmute и компактный индикатор времени в шапке PiP (`pip-controls.js`, `pip-controller.js`, `pip.css`).
- [x] 1.4 Добавить закрытие боковых панелей по `Escape` (`pip-related.js`, `pip-chat.js`), учесть все панели в `showUi` / `onDocumentClick` / `onWheel`, коалесцировать `titleObserver`, очищать слушатели `sleepTimer.resume()` и убрать лишние вызовы `videoMetadata.refresh()` в `inject-button.js`.

## 2. Персональные плейлисты (выключены по умолчанию)

- [x] 2.1 Добавить `playlistsEnabled: false` и `"playlists"` в `TOOL_IDS` / `pagePinnedTools` в `extension/shared/settings-schema.js`.
- [x] 2.2 Реализовать `extension/shared/playlists-store.js` (CRUD, защита от дубликатов, порядок, выбранный плейлист, экспорт/импорт JSON, лимиты и валидация) и подключить в `manifest.json`, `options/options.html`, `tests/helpers/extension-env.js`.
- [x] 2.3 Реализовать `extension/content/playlists.js` (активная сессия, `start`/`stop`/`next`/`prev`/`handleEnded`, `repeat`, `shuffle`, синхронизация со storage и отключение при выключении настройки или уходе на чужое видео).
- [x] 2.4 Реализовать `extension/content/pip-playlists.js` и интеграцию в `pip-related.js` (вкладки Рекомендации/Плейлисты и кнопка добавления на рекомендациях), `pip-controls.js`/`pip-menu.js` (кнопка и закрепление), `page-panel.js` (быстрое добавление со страницы) и `thumbnail-launch.js` (кнопка `+` на превью при включённой настройке).
- [x] 2.5 Добавить настройку `playlistsEnabled` и блок управления локальными плейлистами (сводка, экспорт, импорт, очистка) в `extension/options/options.html`, `options.js`, `local-data.js` и `options.css`.

## 3. Локализация, тесты, сборка и визуальная проверка

- [x] 3.1 Добавить локализацию (полноценные EN/RU и английский fallback в остальных 12 локалях).
- [x] 3.2 Написать регрессионные тесты для новых улучшений, `playlists-store`, `playlists` runtime, UI плейлистов, дефолтного выключенного состояния, опций и превью.
- [x] 3.3 Обновить версию до `1.23.0` (`manifest.json`, `package.json`, `package-lock.json`), выполнить `npm run spec:check`, `npm run check`, `npm test`, `npm run build`.
- [x] 3.4 Запустить `npm run preview` и проверить через браузерный агент (CUA): обычный и узкий PiP 360×300 (выключенные и включённые плейлисты, карточки рекомендаций/очереди, Mute, время, Escape), панель страницы, главную с превью и страницу настроек.
- [x] 3.5 Проверить финальный `git diff`, обновить `STATUS.md` и `README*.md`, архивировать изменение OpenSpec, перепроверить `spec:check` и сборку, выполнить `git commit` и `git push`.
