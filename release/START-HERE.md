# Interplanetary Time Engine {{VERSION}}

## Open the offline demo

1. Extract the entire ZIP archive into a folder.
2. Open `index.html` in a current browser.
3. Select English or Russian in the top bar.

The demo is self-contained. It needs JavaScript, but does not need Node.js, npm, a local server, an account or an internet connection. The same archive is for Windows, macOS and Linux. The GitHub links open the online repository only when you choose them.

Choose **Round trip**, then use **Next event** to follow a request and its reply. Switch between **Observer**, **Earth**, **Moon** and **Mars** to compare what happened with what each settlement knows. **Earth–Mars blackout** shows a request waiting for a connection. The **?** button opens the field guide.

Use **Export snapshot** to download the current simulation or **Export replay** to download its commands. Use **Import JSON** to restore a compatible snapshot or replay. Files are processed in your browser. Your browser may ask for permission to download the exported JSON.

Keep the exported JSON when you want to preserve a simulation. Closing or refreshing the page resets the current session. Language preference storage depends on the browser's treatment of local files.

This is an educational model with a synthetic epoch, simplified planetary cycles and schematic map. It is not a navigation tool or a real-time astronomical ephemeris.

## Открыть офлайн-демо

1. Распакуйте ZIP-архив целиком в отдельную папку.
2. Откройте `index.html` в современном браузере.
3. Выберите русский или английский язык в верхней панели.

Демо работает самостоятельно. Нужен включённый JavaScript. Устанавливать Node.js, npm или локальный сервер, создавать аккаунт и подключаться к интернету не требуется. Один архив подходит для Windows, macOS и Linux. Ссылки на GitHub откроют сайт репозитория, только если вы сами нажмёте на них.

Выберите **Запрос и ответ** и переходите к следующему событию, чтобы проследить за запросом и ответным сигналом. Переключайтесь между наблюдателем, Землёй, Луной и Марсом, чтобы сравнить происходящее со сведениями каждого поселения. Сценарий обрыва связи показывает запрос в очереди. Кнопка **?** открывает справку.

Сохраняйте снимок или журнал команд через кнопки в блоке файлов, чтобы продолжить работу позже. Импортируйте полученный JSON через тот же блок. Файлы обрабатываются в вашем браузере. Браузер может запросить разрешение на скачивание JSON.

Обновление или закрытие страницы сбрасывает текущую сессию, поэтому важные состояния нужно экспортировать. Сохранение выбранного языка зависит от того, как браузер хранит настройки локальных файлов.

Это учебная модель с условной эпохой, упрощёнными планетными циклами и схематичной картой. Она не предназначена для навигации или расчёта реальных эфемерид.

## Version and source / Версия и исходный код

- Version / Версия: `{{VERSION}}`
- Source commit / Коммит: `{{COMMIT}}`
- Repository / Репозиторий: https://github.com/iluvcashnhash/interplanetary-time-engine
- License / Лицензия: MIT, see / см. `LICENSE`.

`RELEASE.json` records the exact source revision. The GitHub release also provides the complete source ZIP, the npm library tarball, `release-manifest.json` and `SHA256SUMS`.
