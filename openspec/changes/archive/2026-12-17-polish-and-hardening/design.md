# Design: Комплексная полировка, исправление багов и повышение надёжности FloatPlayer

## Архитектурный подход
- Сохраняется существующий стек (vanilla JS/CSS, Chrome Manifest V3, Vitest + jsdom) без добавления новых зависимостей, сборщиков и разрешений манифеста.
- Порядок загрузки content-скриптов в `extension/manifest.json` не нарушается.

## Ключевые технические решения
1. **Инициализация и откат Document PiP (`pip-controller.js`)**:
   - При прерывании после `loadPipCss()` вновь открытое окно (`!reservedWindow`) принудительно закрывается.
   - Базовый объект `state` и обработчик `pagehide` регистрируются до переноса `playerEl` и сборки подмодулей; сборка оборачивается в `try/catch` с вызовом `restore()` и `pipWindow.close()` при сбое.
   - Таймер сброса `playbackRate` (700ms) привязывается к текущему `state`, отменяется при `restore()` и при пользовательском `ratechange`.
2. **Горячие клавиши и доступность (`playback-hotkeys.js`, `pip-menu.js`, `pip-sleep.js`, `pip-tooltip.js`)**:
   - Комбинации с `ctrlKey`, `metaKey`, `altKey` пропускаются в `onKeyDown`.
   - `isInteractiveTarget` различает текстовые поля/селекты/редактируемые элементы (блокируют все клавиши), ползунки (блокируют стрелки/Home/End/PageUp/PageDown/Space/Enter) и кнопки/ссылки/`summary` (блокируют только `Space`/`Enter`).
   - Вычисляемый `consumeClick` сбрасывается по `pointerup`/`pointercancel`/`blur` и применяется только для pointer-кликов (`event.detail !== 0`).
   - `Escape` в `pip-menu`, `pip-chat`, `pip-related` и `pip-progress` использует `stopImmediatePropagation()`, чтобы закрывать только верхний активный слой.
3. **Слои и интерфейс PiP (`pip-progress.js`, `pip-controls.js`, `pip.css`)**:
   - Выпадающий список `.ytfp-chapters-list` монтируется в `pipDocument.body` и позиционируется над `.ytfp-chapters-ui` в пределах viewport, выходя из stacking context `.ytfp-progress-wrap`.
   - Внешние клики при открытом списке глав перехватываются в capture-фазе до `pip-nav`, закрывая список без паузы/перемотки.
   - Кнопки оценок в Shorts Document PiP монтируются в третью строку панели `.ytfp-row--shorts-tools`.
   - Ограничение ширины `.ytfp-chapters-ui` предотвращает пересечение с `.ytfp-reactions` в узких окнах.
4. **Live, Audio, Sleep, Playlists и фоновая нагрузка**:
   - `player-api.js` допускает отставание `aria-valuemax` на паузе у live-края и проверяет `video.isConnected`, `isLive`, `!isAdShowing` и `videoId` в `watchLiveStall`.
   - `audio-boost.js` отделяет `fadeVideo` от `activeVideo` и ограничивает усиление даже при `muted`.
   - `playlists-store.js` сериализует мутации через очередь промисов; `playlists.js` использует `sessionGen` и `AbortController`, обрабатывает повтор из 1 трека перемоткой в `0`, и защищается от снятия плейлиста при переходе из `watchQueue`.
   - `pip-comments.js` сбрасывает `currentVideoId` при ошибке и добавляет кнопку повтора; `pip-chat.js` сбрасывает `iframe.src = "about:blank"`.
   - `page-controls.js` / `page-panel.js` применяют ночной режим при загрузке и обновляют кнопку луны; панель не скрывается при фокусе в полях ввода или открытом меню.
   - `pip-reactions.js` выбирает селекторы соответственно `isShortsPage()` и пропускает `[hidden]`-контейнеры.
5. **Страницы расширения, CSS и локализация**:
   - `options.js` различает первичную загрузку и обновление из `storage.onChanged`, не сбрасывая `fieldset.disabled` и фокус при собственном сохранении.
   - `popup.js` выводит отдельный статус при закрытии открытого PiP.
   - Тёмная тема `options.css`, `popup.css`, `welcome.css` получает доступный контраст для ошибок, выбранных режимов и отключённых кнопок; во всех UI-CSS добавляются `:focus-visible` и `prefers-reduced-motion`.
   - `pip.css` очищается от мёртвых селекторов и дублей; все 14 локалей получают новые ключи (EN/RU переведены, остальные — EN fallback).
