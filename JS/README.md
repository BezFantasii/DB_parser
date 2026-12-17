# Браузерное расширение сравнения цен

**Версия 0.6.0:** основной способ получения — обычные служебные вкладки магазинов и прямое чтение DOM. Они открываются автоматически; если карточки в фоне не появились, вкладка может кратковременно активироваться. После чтения она закрывается, исходная вкладка возвращается. Товары текущего сценария не запрашиваются через Composer, API WB или iframe. Старые адаптеры сохранены только как исходный код прежнего способа.

Живой полный тест: `npm.cmd run check:tabs:live`. Он открывает Google Chrome в отдельном диагностическом профиле `backend/data/ozon-chrome-session`, загружает расширение и нажимает кнопки двух площадок. Нужен установленный Google Chrome; путь можно задать в `CHROME_BINARY`. В тестовом запуске флаг AutomationControlled отключает индикатор WebDriver, чтобы конфигурация соответствовала обычному пользовательскому Chrome; этот флаг не является частью расширения. Сессия профиля предварительно использовалась для проверок доступа к магазинам. CAPTCHA при необходимости проходится вручную в этом отдельном профиле. Успех проверки не гарантирует доступность магазина во всех сессиях.

Основная инструкция по проекту, установке, использованию и ограничениям находится в [корневом README](../README.md).

Расширение сравнивает поисковый запрос на Ozon, Wildberries и Яндекс Маркете. Две другие площадки загружаются независимо, а результаты показываются по кнопке выбранного магазина, без смешивания. Текущий виджет получает данные только из браузера и не требует backend.

Успешные результаты виджета автоматически сохраняются в SQLite: `products`, `price_history` и `parse_runs`. Для просмотра скопируйте ID расширения из `chrome://extensions` и откройте `chrome-extension://<ID>/advanced.html`. Там доступны таблица товаров, SQL-отчёты и экспорт SQLite. Новые поиски дополняют историю; повторная доставка того же результата не создаёт дубликаты. Неизвестные характеристики и условия цены не выдумываются, поэтому часть специальных отчётов может быть пустой. Старая база обновляется автоматически. При ошибке сохранения виджет показывает предупреждение.

## Сборка из этой папки

```powershell
npm.cmd ci
npm.cmd run build
```

В `chrome://extensions` включите режим разработчика и загрузите распакованное расширение из папки `dist`. Для сборки нужен Node.js 24.5+. В Linux/macOS используйте `npm` вместо `npm.cmd`.

Оставьте вкладки магазинов открытыми. В popup включите «Авто», выберите «Две другие площадки одновременно» и сохраните настройки. Выполните поиск на одной площадке и нажмите кнопку другой в виджете, чтобы показать её товары.

После изменения кода повторите сборку и нажмите ↻ на карточке расширения. При необходимости нажмите «Восстановить автопоиск» или перезагрузите страницы магазинов.

## Проверки

```powershell
npm.cmd run typecheck
npm.cmd test
npm.cmd run format:check
npm.cmd run test:sqlite
```

Для актуального браузерного сценария:

```powershell
npx.cmd playwright install chromium
npm.cmd run test:tabs
```

Проверка использует контролируемую сеть; живой доступ к магазинам зависит от сессии, региона и ограничений площадки. Старые тестовые команды относятся к прежним интерфейсам и могут ожидать удалённые настройки backend.

`test:sqlite` проверяет реальную цепочку виджета WB → Ozon на тестовых страницах, а запись WB и Яндекс Маркета — на подготовленных снимках результата парсинга. Проверяются SQLite WASM/OPFS, таблица и автообновление SQL-отчёта в `advanced.html`, отсутствие дублей, экспорт/восстановление и сохранность после перезапуска браузера. Для него также нужен Chromium из Playwright. В `npm test` входят проверки всех трёх площадок, миграции старой базы и отката неуспешной записи на SQLite.

Папки `node_modules`, `dist`, профили браузера и результаты проверок генерируются локально и в Git не публикуются. Markdown-документы, кроме README, исключены из новой публикации. Исходники разделены на `src/domain`, `src/application`, `src/infrastructure` и `src/presentation`.

## SQLite: цель → запрос → разбор синтаксиса

Это разбор SQLite браузерного расширения. SQL-шаблоны находятся в [database.ts](src/database.ts) и [sqlite.worker.ts](src/sqlite.worker.ts). Повторяющиеся шаблоны приведены один раз. Варианты динамических фильтров описаны отдельно. Запросы PostgreSQL и SQL из тестов в этот раздел не включены.

### Где выполняются запросы

Виджет → ComparisonController → saveResults → SQLite-клиент → offscreen-документ → Worker → Database → файл OPFS `/marketplace.sqlite3`. Интерфейс advanced.html посылает команды через сообщения Chrome, а не произвольный SQL и не HTTP.

Товар хранится в products, отдельные наблюдения — в price_history, поиски — в parse_runs. current_prices — представление последних наблюдений по товару/региону/валюте/типу цены. Деньги *_minor — целые копейки; NULL — значение неизвестно. Внутренний products.id отличается от артикула external_id.

Для просмотра: chrome://extensions → ID расширения → `chrome-extension://<ID>/advanced.html`. Раздел «SQL-отчёты» запускает Q01–Q10. Для произвольного SQL скачайте файл в «Хранилище → Скачать SQLite» и откройте его SQLite-клиентом. Экспорт — копия, изменения копии не меняют работающую базу без восстановления.

### Основные обозначения

- SELECT/FROM/WHERE — какие поля, откуда, по какому условию.
- INSERT/UPDATE/DELETE — добавить, изменить, удалить строки.
- JOIN ... ON — связать таблицы; LEFT JOIN сохраняет строки без пары.
- GROUP BY — группы для COUNT/MIN/AVG/MAX; ORDER BY — сортировка.
- LIMIT/OFFSET — ограничение и смещение страницы.
- ? — параметр из bind; AS — имя столбца или промежуточного результата.
- WITH — промежуточный именованный результат одного запроса.
- OVER/PARTITION BY — вычисление по окну, отдельно внутри каждой группы.
- AND/OR — все условия / хотя бы одно; != — не равно; >= — больше или равно.
- NULL и строка 'unknown' различаются: первая — отсутствие SQL-значения, вторая — явная метка неизвестного контекста.

### Отчёты Q01–Q10

Не все отчёты смогут вернуть строки только по выдаче виджета: там нет подтверждённых бренда, модели, рейтинга, отзывов, региона или наличия. Недостающие данные не подменяются выдуманными.

#### Q01

**Цель:** Найти аналоги на другой площадке.

**Запрос:**

```sql
SELECT p.*,c.price_minor,c.currency,c.region,c.price_kind,c.availability,c.observed_at FROM products p
      LEFT JOIN current_prices c ON c.product_id=p.id WHERE ${clauses.join(" AND ")}
      ORDER BY c.price_minor IS NULL,c.price_minor,p.id LIMIT 100
```

**Разбор синтаксиса:** Сравниваются connection_type и form_factor исходного товара; при неизвестных признаках возвращается пустой результат. Параметры: площадка исходного товара, подключение, форм-фактор. Дополнительные флаги anc/microphone добавляют условия. Это сходство характеристик, а не доказательство одинаковой модели. SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; LEFT JOIN сохраняет строки слева даже без соответствия справа: недостающие поля будут NULL; ORDER BY задаёт сортировку, DESC — по убыванию, без DESC — по возрастанию; LIMIT ограничивает число возвращаемых строк; NULL означает неизвестное значение; проверяют его через IS NULL/IS NOT NULL; ${...} обозначает фрагмент SQL, который код собирает из известных имён и условий; в SQL-редакторе этот фрагмент сначала нужно раскрыть.

#### Q02

**Цель:** Выбрать товары с фильтрами раздела «Товары».

**Запрос:**

```sql
SELECT p.*,c.price_minor,c.old_price_minor,c.currency,c.region,c.price_kind,c.availability,c.rating,c.reviews_count,c.observed_at,
      w.interval_minutes AS watch_interval FROM products p LEFT JOIN current_prices c ON c.product_id=p.id LEFT JOIN watchlist w ON w.product_id=p.id WHERE ${where} ORDER BY p.last_seen_at DESC,p.id DESC,c.id DESC LIMIT ? OFFSET ?
```

**Разбор синтаксиса:** Используется products(): список текущих предложений, максимум 500 строк. Условия WHERE и массив bind собираются по включённым фильтрам; from — объединение products/current_prices/watchlist. SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; LEFT JOIN сохраняет строки слева даже без соответствия справа: недостающие поля будут NULL; ORDER BY задаёт сортировку, DESC — по убыванию, без DESC — по возрастанию; LIMIT ограничивает число возвращаемых строк; OFFSET пропускает строки для пагинации; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой; ${...} обозначает фрагмент SQL, который код собирает из известных имён и условий; в SQL-редакторе этот фрагмент сначала нужно раскрыть.

#### Q03

**Цель:** Найти одинаковые бренд и модель на другой площадке.

**Запрос:**

```sql
SELECT p.*,c.price_minor,c.currency,c.observed_at FROM products p JOIN products source ON source.id=?
        LEFT JOIN current_prices c ON c.product_id=p.id WHERE p.marketplace!=source.marketplace
        AND source.brand IS NOT NULL AND source.model IS NOT NULL AND length(trim(source.model))>0
        AND lower(trim(p.brand))=lower(trim(source.brand)) AND lower(trim(p.model))=lower(trim(source.model)) LIMIT 500
```

**Разбор синтаксиса:** Первый ? — внутренний ID исходного товара. Таблица products используется дважды: p — кандидат, source — исходный товар. Совпадение сравнивается после trim/lower; бренд и модель должны быть известны. SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; LEFT JOIN сохраняет строки слева даже без соответствия справа: недостающие поля будут NULL; JOIN ... ON связывает строки по указанному условию; LIMIT ограничивает число возвращаемых строк; NULL означает неизвестное значение; проверяют его через IS NULL/IS NOT NULL; trim убирает пробелы по краям, lower переводит регистр; штатный lower SQLite не обеспечивает полного преобразования кириллицы; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### Q04

**Цель:** Посчитать минимальные текущие цены по площадкам и условиям.

**Запрос:**

```sql
SELECT p.marketplace,c.region,c.currency,c.price_kind,MIN(c.price_minor) AS min_price_minor,COUNT(*) AS offers
        FROM current_prices c JOIN products p ON p.id=c.product_id WHERE c.price_minor IS NOT NULL AND c.availability!='out_of_stock'
        GROUP BY p.marketplace,c.region,c.currency,c.price_kind LIMIT 500
```

**Разбор синтаксиса:** Группы разделены по площадке, региону, валюте и типу цены. Исключаются неизвестные цены и явно отсутствующие товары; неизвестное наличие допускается. offers считает строки предложений, а не уникальные товары. SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; JOIN ... ON связывает строки по указанному условию; GROUP BY объединяет строки с одинаковыми ключами для агрегатных вычислений; COUNT(*) считает строки, COUNT(поле) — непустые значения поля; MIN/MAX с одним аргументом находят крайнее значение по строкам; с несколькими аргументами сравнивают значения одной строки; LIMIT ограничивает число возвращаемых строк; NULL означает неизвестное значение; проверяют его через IS NULL/IS NOT NULL.

#### Q05

**Цель:** Найти пять самых дешёвых предложений в каждом контексте.

**Запрос:**

```sql
WITH ranked AS (SELECT p.name,p.marketplace,c.price_minor,c.currency,c.region,c.price_kind,c.observed_at,
        ROW_NUMBER() OVER(PARTITION BY c.region,c.currency,c.price_kind ORDER BY c.price_minor,p.id) AS position
        FROM current_prices c JOIN products p ON p.id=c.product_id WHERE c.price_minor IS NOT NULL AND c.availability!='out_of_stock' AND c.observed_at>=?)
        SELECT * FROM ranked WHERE position<=5 ORDER BY currency,region,price_kind,position LIMIT 500
```

**Разбор синтаксиса:** ? — начало периода since. ROW_NUMBER нумерует предложения по цене внутри region/currency/price_kind; position<=5 оставляет пять. Группы не разделяются дополнительно по площадке. SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; WITH имя AS (...) объявляет временный результат в пределах одного запроса; JOIN ... ON связывает строки по указанному условию; ROW_NUMBER() OVER (...) нумерует строки: PARTITION BY задаёт группы, ORDER BY — порядок внутри группы; ORDER BY задаёт сортировку, DESC — по убыванию, без DESC — по возрастанию; LIMIT ограничивает число возвращаемых строк; NULL означает неизвестное значение; проверяют его через IS NULL/IS NOT NULL; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### Q06

**Цель:** Показать историю цены товара за период.

**Запрос:**

```sql
SELECT observed_at,price_minor,currency,region,price_kind,availability FROM price_history WHERE product_id=? AND observed_at>=? ORDER BY observed_at DESC,id DESC LIMIT 1000
```

**Разбор синтаксиса:** Параметры: внутренний ID товара, начало периода since. observed_at и id сортируются по убыванию: новые наблюдения сверху. SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; ORDER BY задаёт сортировку, DESC — по убыванию, без DESC — по возрастанию; LIMIT ограничивает число возвращаемых строк; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### Q07

**Цель:** Найти подтверждённое снижение последней цены.

**Запрос:**

```sql
WITH changes AS (
        SELECT h.*, LAG(price_minor) OVER(PARTITION BY product_id,region,currency,price_kind ORDER BY observed_at,id) AS previous_price_minor,
        ROW_NUMBER() OVER(PARTITION BY product_id,region,currency,price_kind ORDER BY observed_at DESC,id DESC) AS position
        FROM price_history h
        ) SELECT p.name,p.marketplace,c.price_minor,c.previous_price_minor,c.currency,c.region,c.price_kind,c.observed_at
        FROM changes c JOIN products p ON p.id=c.product_id WHERE c.position=1 AND c.observed_at>=?
        AND c.price_minor<c.previous_price_minor AND c.availability='in_stock' AND c.region!='unknown' AND c.price_kind!='unknown' LIMIT 500
```

**Разбор синтаксиса:** ? — начало периода since. LAG получает предыдущую цену, ROW_NUMBER выделяет последнее наблюдение. Требуются in_stock и известные region/price_kind. Предыдущее наблюдение может быть старше выбранного периода. SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; WITH имя AS (...) объявляет временный результат в пределах одного запроса; JOIN ... ON связывает строки по указанному условию; ROW_NUMBER() OVER (...) нумерует строки: PARTITION BY задаёт группы, ORDER BY — порядок внутри группы; LAG возвращает значение предыдущей строки внутри той же группы окна; ORDER BY задаёт сортировку, DESC — по убыванию, без DESC — по возрастанию; LIMIT ограничивает число возвращаемых строк; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### Q08

**Цель:** Выбрать предложения с высоким рейтингом и числом отзывов.

**Запрос:**

```sql
SELECT p.name,p.marketplace,c.rating,c.reviews_count,c.price_minor,c.currency,c.observed_at
        FROM current_prices c JOIN products p ON p.id=c.product_id WHERE c.rating>=? AND c.reviews_count>=?
        ORDER BY c.rating DESC,c.reviews_count DESC LIMIT 500
```

**Разбор синтаксиса:** Параметры по умолчанию: 4.5 и 100. Сначала сортировка по рейтингу, затем по отзывам. Сам по себе период из формы на этот отчёт не действует. SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; JOIN ... ON связывает строки по указанному условию; ORDER BY задаёт сортировку, DESC — по убыванию, без DESC — по возрастанию; LIMIT ограничивает число возвращаемых строк; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### Q09

**Цель:** Посчитать число предложений, минимум, среднее и максимум.

**Запрос:**

```sql
SELECT p.connection_type,p.form_factor,c.region,c.currency,c.price_kind,COUNT(*) AS offers,
        MIN(c.price_minor) AS min_price_minor,AVG(c.price_minor) AS avg_price_minor,MAX(c.price_minor) AS max_price_minor
        FROM current_prices c JOIN products p ON p.id=c.product_id WHERE c.price_minor IS NOT NULL AND c.availability!='out_of_stock' AND c.observed_at>=?
        GROUP BY p.connection_type,p.form_factor,c.region,c.currency,c.price_kind LIMIT 500
```

**Разбор синтаксиса:** ? — начало периода since. Группировка по подключению, форм-фактору и условиям цены. NULL-цены и явно отсутствующие предложения исключаются. SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; JOIN ... ON связывает строки по указанному условию; GROUP BY объединяет строки с одинаковыми ключами для агрегатных вычислений; COUNT(*) считает строки, COUNT(поле) — непустые значения поля; AVG считает среднее по известным значениям; MIN/MAX с одним аргументом находят крайнее значение по строкам; с несколькими аргументами сравнивают значения одной строки; LIMIT ограничивает число возвращаемых строк; NULL означает неизвестное значение; проверяют его через IS NULL/IS NOT NULL; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### Q10

**Цель:** Показать незавершённые или старые сборы.

**Запрос:**

```sql
SELECT id,marketplace,source_url,status,created_at,finished_at,error FROM parse_runs
        WHERE status!='succeeded' OR created_at<? ORDER BY id DESC LIMIT 500
```

**Разбор синтаксиса:** ? — граница возраста since. OR означает: попадёт любой неуспешный сбор, а также любой старый сбор, включая успешный. SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; ORDER BY задаёт сортировку, DESC — по убыванию, без DESC — по возрастанию; LIMIT ограничивает число возвращаемых строк; OR достаточно выполнения хотя бы одного условия; AND требует выполнения всех соединённых условий; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

### Динамические фильтры Q02 и списка товаров

В products() from раскрывается в `FROM products p LEFT JOIN current_prices c ON c.product_id=p.id LEFT JOIN watchlist w ON w.product_id=p.id`. where — соединённые через AND условия ниже; при отсутствии фильтров остаётся 1=1. Значения ? добавляются в bind в порядке условий, затем идут limit и offset.

| Вход | Фрагмент WHERE | Смысл |
|---|---|---|
| search | (p.name LIKE ? OR p.brand LIKE ? OR p.external_id=?) | Название/бренд по шаблону %текст%, либо точный артикул |
| site | p.marketplace=? | Площадка |
| connection_type | p.connection_type=? | Подключение |
| form_factor | p.form_factor=? | Форм-фактор |
| maxPrice | c.price_minor<=? | Верхняя цена после перевода в копейки |
| anc | p.anc=1 | Подтверждённое ANC |
| microphone | p.microphone=1 | Подтверждённый микрофон |
| inStock | c.availability='in_stock' | Подтверждённое наличие |
| minRating | c.rating>=? | Минимальный рейтинг |

Q01 собирает clauses из p.marketplace!=?, p.connection_type=? и p.form_factor=?; anc/microphone добавляются при включённых флагах. Порядок `c.price_minor IS NULL,c.price_minor,p.id` помещает неизвестную цену после известных.

### Полный каталог SQL-шаблонов

Ниже — 124 уникальных шаблонов из двух файлов. Полный текст сохранён, включая создание схемы, миграцию, очередь старого сборщика и восстановление. Это каталог исходного кода: шаблоны с `${...}` не предназначены для копирования в SQL-редактор без раскрытия выражений. Работающий виджет использует saveComparison/saveProduct и чтение отчётов; очередь parse_tasks относится к отдельному сборщику advanced.html.

#### SQL 001 · tx

**Цель:** Атомарное сохранение: начать транзакцию. Источник: [src/database.ts:22](src/database.ts#L22).

**Запрос:**

```sql
BEGIN IMMEDIATE
```

**Разбор синтаксиса:** BEGIN IMMEDIATE начинает транзакцию и запрашивает право записи сразу.

#### SQL 002 · tx

**Цель:** Атомарное сохранение: подтвердить транзакцию. Источник: [src/database.ts:23](src/database.ts#L23).

**Запрос:**

```sql
COMMIT
```

**Разбор синтаксиса:** COMMIT сохраняет все изменения текущей транзакции.

#### SQL 003 · tx

**Цель:** Атомарное сохранение: отменить транзакцию. Источник: [src/database.ts:24](src/database.ts#L24).

**Запрос:**

```sql
ROLLBACK
```

**Разбор синтаксиса:** ROLLBACK отменяет изменения текущей транзакции.

#### SQL 004 · migrate

**Цель:** Создание и версия схемы: проверить или настроить SQLite. Источник: [src/database.ts:27](src/database.ts#L27).

**Запрос:**

```sql
PRAGMA foreign_keys=ON
```

**Разбор синтаксиса:** PRAGMA — специальная команда SQLite: foreign_keys управляет связями; trusted_schema ограничивает доверие схеме; user_version хранит номер схемы; page_count/page_size описывают размер; table_info возвращает столбцы; integrity_check/foreign_key_check проверяют базу.

#### SQL 005 · migrate

**Цель:** Создание и версия схемы: проверить или настроить SQLite. Источник: [src/database.ts:28](src/database.ts#L28).

**Запрос:**

```sql
PRAGMA trusted_schema=OFF
```

**Разбор синтаксиса:** PRAGMA — специальная команда SQLite: foreign_keys управляет связями; trusted_schema ограничивает доверие схеме; user_version хранит номер схемы; page_count/page_size описывают размер; table_info возвращает столбцы; integrity_check/foreign_key_check проверяют базу.

#### SQL 006 · migrate

**Цель:** Создание и версия схемы: проверить или настроить SQLite. Источник: [src/database.ts:29](src/database.ts#L29).

**Запрос:**

```sql
PRAGMA user_version
```

**Разбор синтаксиса:** PRAGMA — специальная команда SQLite: foreign_keys управляет связями; trusted_schema ограничивает доверие схеме; user_version хранит номер схемы; page_count/page_size описывают размер; table_info возвращает столбцы; integrity_check/foreign_key_check проверяют базу.

#### SQL 007 · migrate

**Цель:** Создание и версия схемы: создать объект базы. Источник: [src/database.ts:33](src/database.ts#L33).

**Запрос:**

```sql
CREATE TABLE local_events(id INTEGER PRIMARY KEY,run_id INTEGER NOT NULL,created_at TEXT NOT NULL,stage TEXT NOT NULL,data TEXT NOT NULL)
```

**Разбор синтаксиса:** CREATE TABLE создаёт таблицу; INTEGER/TEXT/REAL задают типы, PRIMARY KEY — идентификатор, NOT NULL запрещает отсутствие значения, UNIQUE запрещает дубли, CHECK проверяет условие, REFERENCES задаёт внешний ключ; NULL означает неизвестное значение; проверяют его через IS NULL/IS NOT NULL.

#### SQL 008 · migrate

**Цель:** Создание и версия схемы: проверить или настроить SQLite. Источник: [src/database.ts:33](src/database.ts#L33).

**Запрос:**

```sql
PRAGMA user_version=2
```

**Разбор синтаксиса:** PRAGMA — специальная команда SQLite: foreign_keys управляет связями; trusted_schema ограничивает доверие схеме; user_version хранит номер схемы; page_count/page_size описывают размер; table_info возвращает столбцы; integrity_check/foreign_key_check проверяют базу.

#### SQL 009 · migrate

**Цель:** Создание и версия схемы: создать объект базы. Источник: [src/database.ts:35](src/database.ts#L35).

**Запрос:**

```sql
CREATE TABLE products (
  id INTEGER PRIMARY KEY, marketplace TEXT NOT NULL CHECK(marketplace IN ('wb','ozon','yandex')),
  external_id TEXT NOT NULL, name TEXT NOT NULL, url TEXT NOT NULL, brand TEXT, model TEXT,
  connection_type TEXT, form_factor TEXT, anc INTEGER, microphone INTEGER, battery_hours REAL,
  first_seen_at TEXT NOT NULL, last_seen_at TEXT NOT NULL, UNIQUE(marketplace,external_id))
```

**Разбор синтаксиса:** CREATE TABLE создаёт таблицу; INTEGER/TEXT/REAL задают типы, PRIMARY KEY — идентификатор, NOT NULL запрещает отсутствие значения, UNIQUE запрещает дубли, CHECK проверяет условие, REFERENCES задаёт внешний ключ; IN проверяет принадлежность списку или результату вложенного SELECT; NULL означает неизвестное значение; проверяют его через IS NULL/IS NOT NULL.

#### SQL 010 · migrate

**Цель:** Создание и версия схемы: создать объект базы. Источник: [src/database.ts:35](src/database.ts#L35).

**Запрос:**

```sql
CREATE TABLE parse_runs (
          id INTEGER PRIMARY KEY, marketplace TEXT NOT NULL, source_url TEXT NOT NULL,
          status TEXT NOT NULL, settings TEXT NOT NULL, parser_version TEXT NOT NULL DEFAULT '1',
          created_at TEXT NOT NULL, finished_at TEXT, error TEXT, comparison_id TEXT
        )
```

**Разбор синтаксиса:** CREATE TABLE создаёт таблицу; INTEGER/TEXT/REAL задают типы, PRIMARY KEY — идентификатор, NOT NULL запрещает отсутствие значения, UNIQUE запрещает дубли, CHECK проверяет условие, REFERENCES задаёт внешний ключ; NULL означает неизвестное значение; проверяют его через IS NULL/IS NOT NULL.

#### SQL 011 · migrate

**Цель:** Создание и версия схемы: создать объект базы. Источник: [src/database.ts:35](src/database.ts#L35).

**Запрос:**

```sql
CREATE TABLE parse_tasks (
          id INTEGER PRIMARY KEY, run_id INTEGER NOT NULL REFERENCES parse_runs(id), kind TEXT NOT NULL,
          url TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'queued', attempts INTEGER NOT NULL DEFAULT 0,
          token TEXT, tab_id INTEGER, lease_until INTEGER, next_at INTEGER NOT NULL DEFAULT 0, error TEXT,
          UNIQUE(run_id,kind,url)
        )
```

**Разбор синтаксиса:** CREATE TABLE создаёт таблицу; INTEGER/TEXT/REAL задают типы, PRIMARY KEY — идентификатор, NOT NULL запрещает отсутствие значения, UNIQUE запрещает дубли, CHECK проверяет условие, REFERENCES задаёт внешний ключ; NULL означает неизвестное значение; проверяют его через IS NULL/IS NOT NULL.

#### SQL 012 · migrate

**Цель:** Создание и версия схемы: создать объект базы. Источник: [src/database.ts:35](src/database.ts#L35).

**Запрос:**

```sql
CREATE TABLE staged_products (
          task_id INTEGER PRIMARY KEY REFERENCES parse_tasks(id), run_id INTEGER NOT NULL REFERENCES parse_runs(id),
          payload TEXT NOT NULL
        )
```

**Разбор синтаксиса:** CREATE TABLE создаёт таблицу; INTEGER/TEXT/REAL задают типы, PRIMARY KEY — идентификатор, NOT NULL запрещает отсутствие значения, UNIQUE запрещает дубли, CHECK проверяет условие, REFERENCES задаёт внешний ключ; NULL означает неизвестное значение; проверяют его через IS NULL/IS NOT NULL.

#### SQL 013 · migrate

**Цель:** Создание и версия схемы: создать объект базы. Источник: [src/database.ts:35](src/database.ts#L35).

**Запрос:**

```sql
CREATE TABLE price_history (
          id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id),
          run_id INTEGER NOT NULL REFERENCES parse_runs(id), observed_at TEXT NOT NULL,
          price_minor INTEGER CHECK(price_minor>=0), old_price_minor INTEGER CHECK(old_price_minor>=0),
          currency TEXT NOT NULL, region TEXT NOT NULL, price_kind TEXT NOT NULL, availability TEXT NOT NULL,
          rating REAL, reviews_count INTEGER,
          UNIQUE(run_id,product_id,region,currency,price_kind)
        )
```

**Разбор синтаксиса:** CREATE TABLE создаёт таблицу; INTEGER/TEXT/REAL задают типы, PRIMARY KEY — идентификатор, NOT NULL запрещает отсутствие значения, UNIQUE запрещает дубли, CHECK проверяет условие, REFERENCES задаёт внешний ключ; NULL означает неизвестное значение; проверяют его через IS NULL/IS NOT NULL.

#### SQL 014 · migrate

**Цель:** Создание и версия схемы: создать объект базы. Источник: [src/database.ts:35](src/database.ts#L35).

**Запрос:**

```sql
CREATE TABLE watchlist (
          product_id INTEGER PRIMARY KEY REFERENCES products(id), interval_minutes INTEGER NOT NULL,
          next_at INTEGER NOT NULL, last_run_id INTEGER REFERENCES parse_runs(id), last_price_minor INTEGER
        )
```

**Разбор синтаксиса:** CREATE TABLE создаёт таблицу; INTEGER/TEXT/REAL задают типы, PRIMARY KEY — идентификатор, NOT NULL запрещает отсутствие значения, UNIQUE запрещает дубли, CHECK проверяет условие, REFERENCES задаёт внешний ключ; NULL означает неизвестное значение; проверяют его через IS NULL/IS NOT NULL.

#### SQL 015 · migrate

**Цель:** Создание и версия схемы: создать объект базы. Источник: [src/database.ts:35](src/database.ts#L35).

**Запрос:**

```sql
CREATE TABLE error_log (
          id INTEGER PRIMARY KEY, run_id INTEGER, task_id INTEGER, created_at TEXT NOT NULL, message TEXT NOT NULL
        )
```

**Разбор синтаксиса:** CREATE TABLE создаёт таблицу; INTEGER/TEXT/REAL задают типы, PRIMARY KEY — идентификатор, NOT NULL запрещает отсутствие значения, UNIQUE запрещает дубли, CHECK проверяет условие, REFERENCES задаёт внешний ключ; NULL означает неизвестное значение; проверяют его через IS NULL/IS NOT NULL.

#### SQL 016 · migrate

**Цель:** Создание и версия схемы: создать объект базы. Источник: [src/database.ts:35](src/database.ts#L35).

**Запрос:**

```sql
CREATE TABLE alerts (
          id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id),
          created_at TEXT NOT NULL, message TEXT NOT NULL, notified INTEGER NOT NULL DEFAULT 0
        )
```

**Разбор синтаксиса:** CREATE TABLE создаёт таблицу; INTEGER/TEXT/REAL задают типы, PRIMARY KEY — идентификатор, NOT NULL запрещает отсутствие значения, UNIQUE запрещает дубли, CHECK проверяет условие, REFERENCES задаёт внешний ключ; NULL означает неизвестное значение; проверяют его через IS NULL/IS NOT NULL.

#### SQL 017 · migrate

**Цель:** Создание и версия схемы: создать объект базы. Источник: [src/database.ts:35](src/database.ts#L35).

**Запрос:**

```sql
CREATE INDEX price_latest ON price_history(product_id,region,currency,price_kind,observed_at DESC,id DESC)
```

**Разбор синтаксиса:** CREATE INDEX создаёт индекс для поиска и сортировки; UNIQUE дополнительно запрещает одинаковые ключи; WHERE, если указан, ограничивает индекс частью строк.

#### SQL 018 · migrate

**Цель:** Создание и версия схемы: создать объект базы. Источник: [src/database.ts:35](src/database.ts#L35).

**Запрос:**

```sql
CREATE INDEX task_queue ON parse_tasks(status,next_at)
```

**Разбор синтаксиса:** CREATE INDEX создаёт индекс для поиска и сортировки; UNIQUE дополнительно запрещает одинаковые ключи; WHERE, если указан, ограничивает индекс частью строк.

#### SQL 019 · migrate

**Цель:** Создание и версия схемы: создать объект базы. Источник: [src/database.ts:35](src/database.ts#L35).

**Запрос:**

```sql
CREATE INDEX product_features ON products(connection_type,form_factor)
```

**Разбор синтаксиса:** CREATE INDEX создаёт индекс для поиска и сортировки; UNIQUE дополнительно запрещает одинаковые ключи; WHERE, если указан, ограничивает индекс частью строк.

#### SQL 020 · migrate

**Цель:** Запретить два запуска с одним comparison_id, разрешая прежние строки без comparison_id. Источник: [src/database.ts:35](src/database.ts#L35).

**Запрос:**

```sql
CREATE UNIQUE INDEX comparison_run ON parse_runs(comparison_id) WHERE comparison_id IS NOT NULL
```

**Разбор синтаксиса:** CREATE INDEX создаёт индекс для поиска и сортировки; UNIQUE дополнительно запрещает одинаковые ключи; WHERE, если указан, ограничивает индекс частью строк; NULL означает неизвестное значение; проверяют его через IS NULL/IS NOT NULL.

#### SQL 021 · migrate

**Цель:** Показывать последнее наблюдение отдельно для товара, региона, валюты и условия цены. Источник: [src/database.ts:35](src/database.ts#L35).

**Запрос:**

```sql
CREATE VIEW current_prices AS SELECT * FROM (
  SELECT h.*, ROW_NUMBER() OVER(PARTITION BY product_id,region,currency,price_kind ORDER BY observed_at DESC,id DESC) AS rn
  FROM price_history h
) WHERE rn=1
```

**Разбор синтаксиса:** CREATE VIEW сохраняет определение SELECT, а не отдельную копию его строк; ROW_NUMBER() OVER (...) нумерует строки: PARTITION BY задаёт группы, ORDER BY — порядок внутри группы; ORDER BY задаёт сортировку, DESC — по убыванию, без DESC — по возрастанию.

#### SQL 022 · migrate

**Цель:** Создание и версия схемы: проверить или настроить SQLite. Источник: [src/database.ts:35](src/database.ts#L35).

**Запрос:**

```sql
PRAGMA user_version=3
```

**Разбор синтаксиса:** PRAGMA — специальная команда SQLite: foreign_keys управляет связями; trusted_schema ограничивает доверие схеме; user_version хранит номер схемы; page_count/page_size описывают размер; table_info возвращает столбцы; integrity_check/foreign_key_check проверяют базу.

#### SQL 023 · migrateWidgetResults

**Цель:** Обновление старой базы до версии 3: проверить или настроить SQLite. Источник: [src/database.ts:83](src/database.ts#L83).

**Запрос:**

```sql
PRAGMA foreign_keys=OFF
```

**Разбор синтаксиса:** PRAGMA — специальная команда SQLite: foreign_keys управляет связями; trusted_schema ограничивает доверие схеме; user_version хранит номер схемы; page_count/page_size описывают размер; table_info возвращает столбцы; integrity_check/foreign_key_check проверяют базу.

#### SQL 024 · migrateWidgetResults

**Цель:** Обновление старой базы до версии 3: удалить объект схемы. Источник: [src/database.ts:86](src/database.ts#L86).

**Запрос:**

```sql
DROP VIEW current_prices
```

**Разбор синтаксиса:** DROP TABLE/VIEW удаляет объект схемы; при миграции таблицы данные сначала копируются.

#### SQL 025 · migrateWidgetResults

**Цель:** Обновление старой базы до версии 3: создать объект базы. Источник: [src/database.ts:87](src/database.ts#L87).

**Запрос:**

```sql
CREATE TABLE products_v3 (
  id INTEGER PRIMARY KEY, marketplace TEXT NOT NULL CHECK(marketplace IN ('wb','ozon','yandex')),
  external_id TEXT NOT NULL, name TEXT NOT NULL, url TEXT NOT NULL, brand TEXT, model TEXT,
  connection_type TEXT, form_factor TEXT, anc INTEGER, microphone INTEGER, battery_hours REAL,
  first_seen_at TEXT NOT NULL, last_seen_at TEXT NOT NULL, UNIQUE(marketplace,external_id))
```

**Разбор синтаксиса:** CREATE TABLE создаёт таблицу; INTEGER/TEXT/REAL задают типы, PRIMARY KEY — идентификатор, NOT NULL запрещает отсутствие значения, UNIQUE запрещает дубли, CHECK проверяет условие, REFERENCES задаёт внешний ключ; IN проверяет принадлежность списку или результату вложенного SELECT; NULL означает неизвестное значение; проверяют его через IS NULL/IS NOT NULL.

#### SQL 026 · migrateWidgetResults

**Цель:** Обновление старой базы до версии 3: добавить записи. Источник: [src/database.ts:88](src/database.ts#L88).

**Запрос:**

```sql
INSERT INTO products_v3 SELECT * FROM products
```

**Разбор синтаксиса:** INSERT INTO ... SELECT копирует строки из результата SELECT.

#### SQL 027 · migrateWidgetResults

**Цель:** Обновление старой базы до версии 3: удалить объект схемы. Источник: [src/database.ts:89](src/database.ts#L89).

**Запрос:**

```sql
DROP TABLE products
```

**Разбор синтаксиса:** DROP TABLE/VIEW удаляет объект схемы; при миграции таблицы данные сначала копируются.

#### SQL 028 · migrateWidgetResults

**Цель:** Обновление старой базы до версии 3: изменить структуру. Источник: [src/database.ts:90](src/database.ts#L90).

**Запрос:**

```sql
ALTER TABLE products_v3 RENAME TO products
```

**Разбор синтаксиса:** ALTER TABLE ... RENAME TO переименовывает таблицу.

#### SQL 029 · migrateWidgetResults

**Цель:** Обновление старой базы до версии 3: изменить структуру. Источник: [src/database.ts:93](src/database.ts#L93).

**Запрос:**

```sql
ALTER TABLE parse_runs ADD COLUMN comparison_id TEXT
```

**Разбор синтаксиса:** ALTER TABLE ... ADD COLUMN добавляет столбец существующей таблице.

#### SQL 030 · migrateWidgetResults

**Цель:** Проверить, что ссылки между таблицами не нарушены. Источник: [src/database.ts:95](src/database.ts#L95).

**Запрос:**

```sql
PRAGMA foreign_key_check
```

**Разбор синтаксиса:** PRAGMA — специальная команда SQLite: foreign_keys управляет связями; trusted_schema ограничивает доверие схеме; user_version хранит номер схемы; page_count/page_size описывают размер; table_info возвращает столбцы; integrity_check/foreign_key_check проверяют базу.

#### SQL 031 · saveComparison

**Цель:** Проверить, записан ли уже этот результат виджета: его comparison_id уникален. Источник: [src/database.ts:119](src/database.ts#L119).

**Запрос:**

```sql
SELECT id FROM parse_runs WHERE comparison_id=?
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 032 · saveComparison

**Цель:** Автосохранение результата виджета: прочитать данные. Источник: [src/database.ts:120](src/database.ts#L120).

**Запрос:**

```sql
SELECT COUNT(*) AS n FROM price_history WHERE run_id=?
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; COUNT(*) считает строки, COUNT(поле) — непустые значения поля; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 033 · saveComparison

**Цель:** Автосохранение результата виджета: добавить записи. Источник: [src/database.ts:121](src/database.ts#L121).

**Запрос:**

```sql
INSERT INTO parse_runs(marketplace,source_url,status,settings,parser_version,created_at,comparison_id)
        VALUES(?,?,'running',?,'widget-1',?,?)
```

**Разбор синтаксиса:** INSERT INTO перечисляет таблицу и столбцы, VALUES — значения в том же порядке; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 034 · saveComparison

**Цель:** Получить ID последней добавленной строки на текущем соединении. Источник: [src/database.ts:123](src/database.ts#L123).

**Запрос:**

```sql
SELECT last_insert_rowid() AS id
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник.

#### SQL 035 · saveComparison

**Цель:** Автосохранение результата виджета: обновить записи. Источник: [src/database.ts:125](src/database.ts#L125).

**Запрос:**

```sql
UPDATE parse_runs SET status='succeeded',finished_at=? WHERE id=?
```

**Разбор синтаксиса:** UPDATE выбирает таблицу, SET задаёт новые значения, WHERE ограничивает изменяемые строки; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 036 · saveComparison

**Цель:** Автосохранение результата виджета: добавить записи. Источник: [src/database.ts:126](src/database.ts#L126).

**Запрос:**

```sql
INSERT INTO local_events(run_id,created_at,stage,data) VALUES(?,?,'widget.saved',?)
```

**Разбор синтаксиса:** INSERT INTO перечисляет таблицу и столбцы, VALUES — значения в том же порядке; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 037 · createRun

**Цель:** Создание задания прежнего сборщика: добавить записи. Источник: [src/database.ts:137](src/database.ts#L137).

**Запрос:**

```sql
INSERT INTO parse_runs(marketplace,source_url,status,settings,created_at) VALUES(?,?,'running',?,?)
```

**Разбор синтаксиса:** INSERT INTO перечисляет таблицу и столбцы, VALUES — значения в том же порядке; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 038 · createRun

**Цель:** Создание задания прежнего сборщика: добавить записи. Источник: [src/database.ts:141](src/database.ts#L141).

**Запрос:**

```sql
INSERT INTO parse_tasks(run_id,kind,url) VALUES(?,'product',?)
```

**Разбор синтаксиса:** INSERT INTO перечисляет таблицу и столбцы, VALUES — значения в том же порядке; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 039 · createRun

**Цель:** Создание задания прежнего сборщика: добавить записи. Источник: [src/database.ts:144](src/database.ts#L144).

**Запрос:**

```sql
INSERT INTO parse_tasks(run_id,kind,url) VALUES(?,'listing',?)
```

**Разбор синтаксиса:** INSERT INTO перечисляет таблицу и столбцы, VALUES — значения в том же порядке; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 040 · createRun

**Цель:** Создание задания прежнего сборщика: добавить записи. Источник: [src/database.ts:146](src/database.ts#L146).

**Запрос:**

```sql
INSERT INTO local_events(run_id,created_at,stage,data) VALUES(?,?,'job.queued',?)
```

**Разбор синтаксиса:** INSERT INTO перечисляет таблицу и столбцы, VALUES — значения в том же порядке; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 041 · runs

**Цель:** Список сборов и их прогресс: прочитать данные. Источник: [src/database.ts:151](src/database.ts#L151).

**Запрос:**

```sql
SELECT r.*, COUNT(t.id) AS total, SUM(t.status='done') AS done,
      SUM(t.status='error') AS failed, (SELECT COUNT(*) FROM staged_products s WHERE s.run_id=r.id) AS staged
      FROM parse_runs r LEFT JOIN parse_tasks t ON t.run_id=r.id GROUP BY r.id ORDER BY r.id DESC LIMIT 100
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; LEFT JOIN сохраняет строки слева даже без соответствия справа: недостающие поля будут NULL; GROUP BY объединяет строки с одинаковыми ключами для агрегатных вычислений; COUNT(*) считает строки, COUNT(поле) — непустые значения поля; SUM(условие) суммирует 1/0 для выполненных/невыполненных условий; сумма отсутствующих значений может быть NULL; ORDER BY задаёт сортировку, DESC — по убыванию, без DESC — по возрастанию; LIMIT ограничивает число возвращаемых строк.

#### SQL 042 · claim

**Цель:** Выдача задачи исполнителю и повторные попытки: прочитать данные. Источник: [src/database.ts:159](src/database.ts#L159).

**Запрос:**

```sql
SELECT id,run_id FROM parse_tasks WHERE status='running' AND lease_until<? AND attempts>=3
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 043 · claim

**Цель:** Выдача задачи исполнителю и повторные попытки: обновить записи. Источник: [src/database.ts:160](src/database.ts#L160).

**Запрос:**

```sql
UPDATE parse_tasks SET status='error',token=NULL,lease_until=NULL,error='Три прерванные попытки; требуется продолжение вручную' WHERE id=?
```

**Разбор синтаксиса:** UPDATE выбирает таблицу, SET задаёт новые значения, WHERE ограничивает изменяемые строки; NULL означает неизвестное значение; проверяют его через IS NULL/IS NOT NULL; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 044 · claim

**Цель:** Выдача задачи исполнителю и повторные попытки: обновить записи. Источник: [src/database.ts:160](src/database.ts#L160).

**Запрос:**

```sql
UPDATE parse_runs SET status='failed',error='Рабочая вкладка не отвечает; продолжите сбор вручную' WHERE id=?
```

**Разбор синтаксиса:** UPDATE выбирает таблицу, SET задаёт новые значения, WHERE ограничивает изменяемые строки; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 045 · claim

**Цель:** Выдача задачи исполнителю и повторные попытки: обновить записи. Источник: [src/database.ts:161](src/database.ts#L161).

**Запрос:**

```sql
UPDATE parse_tasks SET status='queued', token=NULL,lease_until=NULL,error='Предыдущая попытка прервана' WHERE status='running' AND lease_until<?
```

**Разбор синтаксиса:** UPDATE выбирает таблицу, SET задаёт новые значения, WHERE ограничивает изменяемые строки; NULL означает неизвестное значение; проверяют его через IS NULL/IS NOT NULL; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 046 · claim

**Цель:** Выдача задачи исполнителю и повторные попытки: прочитать данные. Источник: [src/database.ts:162](src/database.ts#L162).

**Запрос:**

```sql
SELECT id FROM parse_tasks WHERE status='running'
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию.

#### SQL 047 · claim

**Цель:** Выдача задачи исполнителю и повторные попытки: прочитать данные. Источник: [src/database.ts:163](src/database.ts#L163).

**Запрос:**

```sql
SELECT t.*,r.marketplace,r.settings FROM parse_tasks t JOIN parse_runs r ON r.id=t.run_id
        WHERE t.status='queued' AND t.next_at<=? AND r.status='running'
        ORDER BY CASE t.kind WHEN 'listing' THEN 0 ELSE 1 END,t.id LIMIT 1
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; JOIN ... ON связывает строки по указанному условию; ORDER BY задаёт сортировку, DESC — по убыванию, без DESC — по возрастанию; LIMIT ограничивает число возвращаемых строк; CASE ... WHEN ... THEN ... ELSE ... END вычисляет значение по условию; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 048 · claim

**Цель:** Выдача задачи исполнителю и повторные попытки: обновить записи. Источник: [src/database.ts:168](src/database.ts#L168).

**Запрос:**

```sql
UPDATE parse_tasks SET status='running',token=?,attempts=attempts+1,lease_until=? WHERE id=?
```

**Разбор синтаксиса:** UPDATE выбирает таблицу, SET задаёт новые значения, WHERE ограничивает изменяемые строки; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 049 · claim

**Цель:** Выдача задачи исполнителю и повторные попытки: прочитать данные. Источник: [src/database.ts:169](src/database.ts#L169).

**Запрос:**

```sql
SELECT tab_id FROM parse_tasks WHERE run_id=? AND tab_id IS NOT NULL ORDER BY id DESC LIMIT 1
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; ORDER BY задаёт сортировку, DESC — по убыванию, без DESC — по возрастанию; LIMIT ограничивает число возвращаемых строк; NULL означает неизвестное значение; проверяют его через IS NULL/IS NOT NULL; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 050 · task

**Цель:** Данные одной задачи: прочитать данные. Источник: [src/database.ts:173](src/database.ts#L173).

**Запрос:**

```sql
SELECT t.*,r.marketplace,r.settings,r.status AS run_status FROM parse_tasks t JOIN parse_runs r ON r.id=t.run_id WHERE t.id=?
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; JOIN ... ON связывает строки по указанному условию; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 051 · bindTask

**Цель:** Привязка задачи к рабочей вкладке: обновить записи. Источник: [src/database.ts:174](src/database.ts#L174).

**Запрос:**

```sql
UPDATE parse_tasks SET tab_id=? WHERE id=? AND token=? AND status='running'
```

**Разбор синтаксиса:** UPDATE выбирает таблицу, SET задаёт новые значения, WHERE ограничивает изменяемые строки; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 052 · tasksForTab

**Цель:** Поиск задач рабочей вкладки: прочитать данные. Источник: [src/database.ts:175](src/database.ts#L175).

**Запрос:**

```sql
SELECT id FROM parse_tasks WHERE tab_id=? AND status='running'
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 053 · result

**Цель:** Приём результата прежнего сборщика: добавить записи. Источник: [src/database.ts:184](src/database.ts#L184).

**Запрос:**

```sql
INSERT INTO error_log(run_id,task_id,created_at,message) VALUES(?,?,?,?)
```

**Разбор синтаксиса:** INSERT INTO перечисляет таблицу и столбцы, VALUES — значения в том же порядке; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 054 · result

**Цель:** Приём результата прежнего сборщика: обновить записи. Источник: [src/database.ts:185](src/database.ts#L185).

**Запрос:**

```sql
UPDATE parse_tasks SET status=?,token=NULL,lease_until=NULL,next_at=?,error=? WHERE id=?
```

**Разбор синтаксиса:** UPDATE выбирает таблицу, SET задаёт новые значения, WHERE ограничивает изменяемые строки; NULL означает неизвестное значение; проверяют его через IS NULL/IS NOT NULL; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 055 · result

**Цель:** Приём результата прежнего сборщика: обновить записи. Источник: [src/database.ts:186](src/database.ts#L186).

**Запрос:**

```sql
UPDATE parse_runs SET status=?,error=? WHERE id=?
```

**Разбор синтаксиса:** UPDATE выбирает таблицу, SET задаёт новые значения, WHERE ограничивает изменяемые строки; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 056 · result

**Цель:** Приём результата прежнего сборщика: прочитать данные. Источник: [src/database.ts:191](src/database.ts#L191).

**Запрос:**

```sql
SELECT COUNT(*) AS n FROM parse_tasks WHERE run_id=? AND kind='product'
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; COUNT(*) считает строки, COUNT(поле) — непустые значения поля; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 057 · result

**Цель:** Приём результата прежнего сборщика: прочитать данные. Источник: [src/database.ts:196](src/database.ts#L196).

**Запрос:**

```sql
SELECT id FROM parse_tasks WHERE run_id=? AND kind='product' AND url=?
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 058 · result

**Цель:** Приём результата прежнего сборщика: добавить записи. Источник: [src/database.ts:197](src/database.ts#L197).

**Запрос:**

```sql
INSERT INTO parse_tasks(run_id,kind,url,next_at) VALUES(?,'product',?,?)
```

**Разбор синтаксиса:** INSERT INTO перечисляет таблицу и столбцы, VALUES — значения в том же порядке; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 059 · result

**Цель:** Приём результата прежнего сборщика: добавить записи. Источник: [src/database.ts:202](src/database.ts#L202).

**Запрос:**

```sql
INSERT INTO staged_products(task_id,run_id,payload) VALUES(?,?,?) ON CONFLICT(task_id) DO UPDATE SET payload=excluded.payload
```

**Разбор синтаксиса:** INSERT INTO перечисляет таблицу и столбцы, VALUES — значения в том же порядке; ON CONFLICT ... DO UPDATE обновляет запись при конфликте уникальности; excluded — предложенные новые значения; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 060 · result

**Цель:** Приём результата прежнего сборщика: обновить записи. Источник: [src/database.ts:204](src/database.ts#L204).

**Запрос:**

```sql
UPDATE parse_tasks SET status='done',token=NULL,lease_until=NULL,error=NULL WHERE id=?
```

**Разбор синтаксиса:** UPDATE выбирает таблицу, SET задаёт новые значения, WHERE ограничивает изменяемые строки; NULL означает неизвестное значение; проверяют его через IS NULL/IS NOT NULL; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 061 · result

**Цель:** Приём результата прежнего сборщика: обновить записи. Источник: [src/database.ts:205](src/database.ts#L205).

**Запрос:**

```sql
UPDATE parse_tasks SET next_at=MAX(next_at,?) WHERE run_id=? AND status='queued'
```

**Разбор синтаксиса:** UPDATE выбирает таблицу, SET задаёт новые значения, WHERE ограничивает изменяемые строки; MIN/MAX с одним аргументом находят крайнее значение по строкам; с несколькими аргументами сравнивают значения одной строки; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 062 · result

**Цель:** Приём результата прежнего сборщика: прочитать данные. Источник: [src/database.ts:206](src/database.ts#L206).

**Запрос:**

```sql
SELECT id FROM parse_tasks WHERE run_id=? AND status!='done'
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 063 · publish

**Цель:** Публикация успешно собранного пакета: прочитать данные. Источник: [src/database.ts:211](src/database.ts#L211).

**Запрос:**

```sql
SELECT * FROM parse_runs WHERE id=?
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 064 · publish

**Цель:** Публикация успешно собранного пакета: прочитать данные. Источник: [src/database.ts:212](src/database.ts#L212).

**Запрос:**

```sql
SELECT payload FROM staged_products WHERE run_id=? ORDER BY task_id
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; ORDER BY задаёт сортировку, DESC — по убыванию, без DESC — по возрастанию; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 065 · publish

**Цель:** Публикация успешно собранного пакета: обновить записи. Источник: [src/database.ts:215](src/database.ts#L215).

**Запрос:**

```sql
UPDATE parse_runs SET status='succeeded',finished_at=?,error=NULL WHERE id=?
```

**Разбор синтаксиса:** UPDATE выбирает таблицу, SET задаёт новые значения, WHERE ограничивает изменяемые строки; NULL означает неизвестное значение; проверяют его через IS NULL/IS NOT NULL; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 066 · publish

**Цель:** Публикация успешно собранного пакета: удалить записи. Источник: [src/database.ts:216](src/database.ts#L216).

**Запрос:**

```sql
DELETE FROM staged_products WHERE run_id=?
```

**Разбор синтаксиса:** DELETE FROM удаляет строки; WHERE ограничивает удаление; без WHERE удаляются все строки таблицы; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 067 · saveProduct

**Цель:** Добавить товар или обновить существующий, сохранив известные характеристики при неполной новой выдаче. Источник: [src/database.ts:221](src/database.ts#L221).

**Запрос:**

```sql
INSERT INTO products(marketplace,external_id,name,url,brand,model,connection_type,form_factor,anc,microphone,battery_hours,first_seen_at,last_seen_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(marketplace,external_id) DO UPDATE SET
      name=excluded.name,url=excluded.url,brand=COALESCE(excluded.brand,products.brand),model=COALESCE(excluded.model,products.model),connection_type=COALESCE(excluded.connection_type,products.connection_type),
      form_factor=COALESCE(excluded.form_factor,products.form_factor),anc=COALESCE(excluded.anc,products.anc),microphone=COALESCE(excluded.microphone,products.microphone),battery_hours=COALESCE(excluded.battery_hours,products.battery_hours),
      first_seen_at=MIN(products.first_seen_at,excluded.first_seen_at),last_seen_at=excluded.last_seen_at WHERE excluded.last_seen_at>=products.last_seen_at
```

**Разбор синтаксиса:** INSERT INTO перечисляет таблицу и столбцы, VALUES — значения в том же порядке; MIN/MAX с одним аргументом находят крайнее значение по строкам; с несколькими аргументами сравнивают значения одной строки; ON CONFLICT ... DO UPDATE обновляет запись при конфликте уникальности; excluded — предложенные новые значения; COALESCE выбирает первое значение, которое не равно NULL; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 068 · saveProduct

**Цель:** Товар, наблюдение цены и уведомления: прочитать данные. Источник: [src/database.ts:227](src/database.ts#L227).

**Запрос:**

```sql
SELECT id FROM products WHERE marketplace=? AND external_id=?
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 069 · saveProduct

**Цель:** Товар, наблюдение цены и уведомления: прочитать данные. Источник: [src/database.ts:228](src/database.ts#L228).

**Запрос:**

```sql
SELECT * FROM current_prices WHERE product_id=? AND region=? AND currency=? AND price_kind=?
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 070 · saveProduct

**Цель:** Добавить новое наблюдение цены; прежние наблюдения остаются в истории. Источник: [src/database.ts:230](src/database.ts#L230).

**Запрос:**

```sql
INSERT INTO price_history(product_id,run_id,observed_at,price_minor,old_price_minor,currency,region,price_kind,availability,rating,reviews_count)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)
```

**Разбор синтаксиса:** INSERT INTO перечисляет таблицу и столбцы, VALUES — значения в том же порядке; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 071 · saveProduct

**Цель:** Товар, наблюдение цены и уведомления: прочитать данные. Источник: [src/database.ts:235](src/database.ts#L235).

**Запрос:**

```sql
SELECT product_id FROM watchlist WHERE product_id=?
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 072 · saveProduct

**Цель:** Товар, наблюдение цены и уведомления: добавить записи. Источник: [src/database.ts:236](src/database.ts#L236).

**Запрос:**

```sql
INSERT INTO alerts(product_id,created_at,message) VALUES(?,?,?)
```

**Разбор синтаксиса:** INSERT INTO перечисляет таблицу и столбцы, VALUES — значения в том же порядке; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 073 · changeRun

**Цель:** Пауза, продолжение или отмена сбора: прочитать данные. Источник: [src/database.ts:244](src/database.ts#L244).

**Запрос:**

```sql
SELECT DISTINCT tab_id FROM parse_tasks WHERE run_id=? AND tab_id IS NOT NULL
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; DISTINCT убирает повторяющиеся строки результата; NULL означает неизвестное значение; проверяют его через IS NULL/IS NOT NULL; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 074 · changeRun

**Цель:** Пауза, продолжение или отмена сбора: обновить записи. Источник: [src/database.ts:246](src/database.ts#L246).

**Запрос:**

```sql
UPDATE parse_tasks SET status='queued',token=NULL,lease_until=NULL,attempts=0,next_at=0 WHERE run_id=? AND status!='done'
```

**Разбор синтаксиса:** UPDATE выбирает таблицу, SET задаёт новые значения, WHERE ограничивает изменяемые строки; NULL означает неизвестное значение; проверяют его через IS NULL/IS NOT NULL; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 075 · changeRun

**Цель:** Пауза, продолжение или отмена сбора: обновить записи. Источник: [src/database.ts:247](src/database.ts#L247).

**Запрос:**

```sql
UPDATE parse_runs SET status='running',error=NULL WHERE id=?
```

**Разбор синтаксиса:** UPDATE выбирает таблицу, SET задаёт новые значения, WHERE ограничивает изменяемые строки; NULL означает неизвестное значение; проверяют его через IS NULL/IS NOT NULL; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 076 · changeRun

**Цель:** Пауза, продолжение или отмена сбора: обновить записи. Источник: [src/database.ts:249](src/database.ts#L249).

**Запрос:**

```sql
UPDATE parse_tasks SET status='queued',token=NULL,lease_until=NULL WHERE run_id=? AND status='running'
```

**Разбор синтаксиса:** UPDATE выбирает таблицу, SET задаёт новые значения, WHERE ограничивает изменяемые строки; NULL означает неизвестное значение; проверяют его через IS NULL/IS NOT NULL; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 077 · changeRun

**Цель:** Пауза, продолжение или отмена сбора: обновить записи. Источник: [src/database.ts:250](src/database.ts#L250).

**Запрос:**

```sql
UPDATE parse_runs SET status=? WHERE id=?
```

**Разбор синтаксиса:** UPDATE выбирает таблицу, SET задаёт новые значения, WHERE ограничивает изменяемые строки; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 078 · importBatch

**Цель:** Импорт JSON: добавить записи. Источник: [src/database.ts:258](src/database.ts#L258).

**Запрос:**

```sql
INSERT INTO parse_runs(marketplace,source_url,status,settings,created_at) VALUES(?,?,'running','{}',?)
```

**Разбор синтаксиса:** INSERT INTO перечисляет таблицу и столбцы, VALUES — значения в том же порядке; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 079 · products

**Цель:** Список товаров с фильтрами: прочитать данные. Источник: [src/database.ts:277](src/database.ts#L277).

**Запрос:**

```sql
SELECT COUNT(*) AS n FROM products p LEFT JOIN current_prices c ON c.product_id=p.id LEFT JOIN watchlist w ON w.product_id=p.id WHERE ${where}
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; LEFT JOIN сохраняет строки слева даже без соответствия справа: недостающие поля будут NULL; COUNT(*) считает строки, COUNT(поле) — непустые значения поля; ${...} обозначает фрагмент SQL, который код собирает из известных имён и условий; в SQL-редакторе этот фрагмент сначала нужно раскрыть.

#### SQL 080 · products

**Цель:** Список товаров с фильтрами: прочитать данные. Источник: [src/database.ts:280](src/database.ts#L280).

**Запрос:**

```sql
SELECT p.*,c.price_minor,c.old_price_minor,c.currency,c.region,c.price_kind,c.availability,c.rating,c.reviews_count,c.observed_at,
      w.interval_minutes AS watch_interval FROM products p LEFT JOIN current_prices c ON c.product_id=p.id LEFT JOIN watchlist w ON w.product_id=p.id WHERE ${where} ORDER BY p.last_seen_at DESC,p.id DESC,c.id DESC LIMIT ? OFFSET ?
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; LEFT JOIN сохраняет строки слева даже без соответствия справа: недостающие поля будут NULL; ORDER BY задаёт сортировку, DESC — по убыванию, без DESC — по возрастанию; LIMIT ограничивает число возвращаемых строк; OFFSET пропускает строки для пагинации; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой; ${...} обозначает фрагмент SQL, который код собирает из известных имён и условий; в SQL-редакторе этот фрагмент сначала нужно раскрыть.

#### SQL 081 · details

**Цель:** Карточка товара и история: прочитать данные. Источник: [src/database.ts:285](src/database.ts#L285).

**Запрос:**

```sql
SELECT * FROM products WHERE id=?
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 082 · details

**Цель:** Карточка товара и история: прочитать данные. Источник: [src/database.ts:285](src/database.ts#L285).

**Запрос:**

```sql
SELECT * FROM price_history WHERE product_id=? ORDER BY observed_at DESC,id DESC LIMIT 1000
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; ORDER BY задаёт сортировку, DESC — по убыванию, без DESC — по возрастанию; LIMIT ограничивает число возвращаемых строк; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 083 · analogs

**Цель:** Поиск аналогов: прочитать данные. Источник: [src/database.ts:294](src/database.ts#L294).

**Запрос:**

```sql
SELECT p.*,c.price_minor,c.currency,c.region,c.price_kind,c.availability,c.observed_at FROM products p
      LEFT JOIN current_prices c ON c.product_id=p.id WHERE ${clauses.join(" AND ")}
      ORDER BY c.price_minor IS NULL,c.price_minor,p.id LIMIT 100
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; LEFT JOIN сохраняет строки слева даже без соответствия справа: недостающие поля будут NULL; ORDER BY задаёт сортировку, DESC — по убыванию, без DESC — по возрастанию; LIMIT ограничивает число возвращаемых строк; NULL означает неизвестное значение; проверяют его через IS NULL/IS NOT NULL; ${...} обозначает фрагмент SQL, который код собирает из известных имён и условий; в SQL-редакторе этот фрагмент сначала нужно раскрыть.

#### SQL 084 · watch

**Цель:** Настройка наблюдения: прочитать данные. Источник: [src/database.ts:299](src/database.ts#L299).

**Запрос:**

```sql
SELECT id FROM products WHERE id=?
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 085 · watch

**Цель:** Настройка наблюдения: удалить записи. Источник: [src/database.ts:300](src/database.ts#L300).

**Запрос:**

```sql
DELETE FROM watchlist WHERE product_id=?
```

**Разбор синтаксиса:** DELETE FROM удаляет строки; WHERE ограничивает удаление; без WHERE удаляются все строки таблицы; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 086 · watch

**Цель:** Настройка наблюдения: добавить записи. Источник: [src/database.ts:302](src/database.ts#L302).

**Запрос:**

```sql
INSERT INTO watchlist(product_id,interval_minutes,next_at) VALUES(?,?,?) ON CONFLICT(product_id) DO UPDATE SET interval_minutes=excluded.interval_minutes,next_at=excluded.next_at
```

**Разбор синтаксиса:** INSERT INTO перечисляет таблицу и столбцы, VALUES — значения в том же порядке; ON CONFLICT ... DO UPDATE обновляет запись при конфликте уникальности; excluded — предложенные новые значения; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 087 · schedule

**Цель:** Планирование повторной проверки: прочитать данные. Источник: [src/database.ts:306](src/database.ts#L306).

**Запрос:**

```sql
SELECT w.*,p.marketplace,p.url FROM watchlist w JOIN products p ON p.id=w.product_id WHERE w.next_at<=?
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; JOIN ... ON связывает строки по указанному условию; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 088 · schedule

**Цель:** Планирование повторной проверки: прочитать данные. Источник: [src/database.ts:307](src/database.ts#L307).

**Запрос:**

```sql
SELECT id,status FROM parse_runs WHERE id=?
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 089 · schedule

**Цель:** Планирование повторной проверки: обновить записи. Источник: [src/database.ts:314](src/database.ts#L314).

**Запрос:**

```sql
UPDATE watchlist SET next_at=?,last_run_id=? WHERE product_id=?
```

**Разбор синтаксиса:** UPDATE выбирает таблицу, SET задаёт новые значения, WHERE ограничивает изменяемые строки; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 090 · exportJSON

**Цель:** Экспорт товаров: прочитать данные. Источник: [src/database.ts:321](src/database.ts#L321).

**Запрос:**

```sql
SELECT p.*,c.* ,p.id AS pid FROM products p JOIN current_prices c ON c.product_id=p.id ORDER BY p.marketplace,p.id
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; JOIN ... ON связывает строки по указанному условию; ORDER BY задаёт сортировку, DESC — по убыванию, без DESC — по возрастанию.

#### SQL 091 · stats

**Цель:** Статистика базы: прочитать данные. Источник: [src/database.ts:330](src/database.ts#L330).

**Запрос:**

```sql
SELECT (SELECT COUNT(*) FROM products) AS products,(SELECT COUNT(*) FROM price_history) AS observations,(SELECT COUNT(*) FROM parse_runs) AS runs,(SELECT COUNT(*) FROM watchlist) AS watching
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; COUNT(*) считает строки, COUNT(поле) — непустые значения поля.

#### SQL 092 · stats

**Цель:** Статистика базы: проверить или настроить SQLite. Источник: [src/database.ts:331](src/database.ts#L331).

**Запрос:**

```sql
PRAGMA page_count
```

**Разбор синтаксиса:** PRAGMA — специальная команда SQLite: foreign_keys управляет связями; trusted_schema ограничивает доверие схеме; user_version хранит номер схемы; page_count/page_size описывают размер; table_info возвращает столбцы; integrity_check/foreign_key_check проверяют базу.

#### SQL 093 · stats

**Цель:** Статистика базы: проверить или настроить SQLite. Источник: [src/database.ts:331](src/database.ts#L331).

**Запрос:**

```sql
PRAGMA page_size
```

**Разбор синтаксиса:** PRAGMA — специальная команда SQLite: foreign_keys управляет связями; trusted_schema ограничивает доверие схеме; user_version хранит номер схемы; page_count/page_size описывают размер; table_info возвращает столбцы; integrity_check/foreign_key_check проверяют базу.

#### SQL 094 · call

**Цель:** Служебные команды интерфейса и очереди: прочитать данные. Источник: [src/database.ts:340](src/database.ts#L340).

**Запрос:**

```sql
SELECT p.*,h.price_minor,h.old_price_minor,h.currency,h.region,h.price_kind,h.availability,h.rating,h.reviews_count,h.observed_at FROM price_history h JOIN products p ON p.id=h.product_id WHERE h.run_id=? ORDER BY h.id
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; JOIN ... ON связывает строки по указанному условию; ORDER BY задаёт сортировку, DESC — по убыванию, без DESC — по возрастанию; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 095 · call

**Цель:** Служебные команды интерфейса и очереди: прочитать данные. Источник: [src/database.ts:345](src/database.ts#L345).

**Запрос:**

```sql
SELECT * FROM parse_tasks WHERE run_id=? ORDER BY id
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; ORDER BY задаёт сортировку, DESC — по убыванию, без DESC — по возрастанию; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 096 · call

**Цель:** Служебные команды интерфейса и очереди: прочитать данные. Источник: [src/database.ts:353](src/database.ts#L353).

**Запрос:**

```sql
SELECT w.*,p.name,p.url,p.marketplace FROM watchlist w JOIN products p ON p.id=w.product_id ORDER BY next_at
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; JOIN ... ON связывает строки по указанному условию; ORDER BY задаёт сортировку, DESC — по убыванию, без DESC — по возрастанию.

#### SQL 097 · call

**Цель:** Служебные команды интерфейса и очереди: обновить записи. Источник: [src/database.ts:356](src/database.ts#L356).

**Запрос:**

```sql
UPDATE parse_tasks SET status='queued',token=NULL,lease_until=NULL WHERE status='running'
```

**Разбор синтаксиса:** UPDATE выбирает таблицу, SET задаёт новые значения, WHERE ограничивает изменяемые строки; NULL означает неизвестное значение; проверяют его через IS NULL/IS NOT NULL.

#### SQL 098 · call

**Цель:** Служебные команды интерфейса и очереди: обновить записи. Источник: [src/database.ts:356](src/database.ts#L356).

**Запрос:**

```sql
UPDATE parse_tasks SET tab_id=NULL
```

**Разбор синтаксиса:** UPDATE выбирает таблицу, SET задаёт новые значения, WHERE ограничивает изменяемые строки; NULL означает неизвестное значение; проверяют его через IS NULL/IS NOT NULL.

#### SQL 099 · call

**Цель:** Служебные команды интерфейса и очереди: прочитать данные. Источник: [src/database.ts:357](src/database.ts#L357).

**Запрос:**

```sql
SELECT * FROM alerts ORDER BY id DESC LIMIT 100
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; ORDER BY задаёт сортировку, DESC — по убыванию, без DESC — по возрастанию; LIMIT ограничивает число возвращаемых строк.

#### SQL 100 · call

**Цель:** Служебные команды интерфейса и очереди: прочитать данные. Источник: [src/database.ts:358](src/database.ts#L358).

**Запрос:**

```sql
SELECT * FROM alerts WHERE notified=0 LIMIT 20
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; LIMIT ограничивает число возвращаемых строк.

#### SQL 101 · call

**Цель:** Служебные команды интерфейса и очереди: обновить записи. Источник: [src/database.ts:359](src/database.ts#L359).

**Запрос:**

```sql
UPDATE alerts SET notified=1 WHERE id=?
```

**Разбор синтаксиса:** UPDATE выбирает таблицу, SET задаёт новые значения, WHERE ограничивает изменяемые строки; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 102 · call

**Цель:** Служебные команды интерфейса и очереди: прочитать данные. Источник: [src/database.ts:360](src/database.ts#L360).

**Запрос:**

```sql
SELECT * FROM error_log ORDER BY id DESC LIMIT 200
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; ORDER BY задаёт сортировку, DESC — по убыванию, без DESC — по возрастанию; LIMIT ограничивает число возвращаемых строк.

#### SQL 103 · call

**Цель:** Служебные команды интерфейса и очереди: добавить записи. Источник: [src/database.ts:361](src/database.ts#L361).

**Запрос:**

```sql
INSERT INTO local_events(run_id,created_at,stage,data) VALUES(?,?,?,?)
```

**Разбор синтаксиса:** INSERT INTO перечисляет таблицу и столбцы, VALUES — значения в том же порядке; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 104 · call

**Цель:** Служебные команды интерфейса и очереди: прочитать данные. Источник: [src/database.ts:362](src/database.ts#L362).

**Запрос:**

```sql
SELECT * FROM local_events WHERE run_id=? AND id>? ORDER BY id LIMIT 500
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; ORDER BY задаёт сортировку, DESC — по убыванию, без DESC — по возрастанию; LIMIT ограничивает число возвращаемых строк; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 105 · call

**Цель:** Служебные команды интерфейса и очереди: удалить записи. Источник: [src/database.ts:363](src/database.ts#L363).

**Запрос:**

```sql
DELETE FROM error_log WHERE created_at<?
```

**Разбор синтаксиса:** DELETE FROM удаляет строки; WHERE ограничивает удаление; без WHERE удаляются все строки таблицы; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 106 · call

**Цель:** Служебные команды интерфейса и очереди: удалить записи. Источник: [src/database.ts:363](src/database.ts#L363).

**Запрос:**

```sql
DELETE FROM staged_products WHERE run_id IN (SELECT id FROM parse_runs WHERE status='cancelled')
```

**Разбор синтаксиса:** DELETE FROM удаляет строки; WHERE ограничивает удаление; без WHERE удаляются все строки таблицы; IN проверяет принадлежность списку или результату вложенного SELECT.

#### SQL 107 · report / Q03

**Цель:** SQL-отчёты: прочитать данные. Источник: [src/database.ts:373](src/database.ts#L373).

**Запрос:**

```sql
SELECT p.*,c.price_minor,c.currency,c.observed_at FROM products p JOIN products source ON source.id=?
        LEFT JOIN current_prices c ON c.product_id=p.id WHERE p.marketplace!=source.marketplace
        AND source.brand IS NOT NULL AND source.model IS NOT NULL AND length(trim(source.model))>0
        AND lower(trim(p.brand))=lower(trim(source.brand)) AND lower(trim(p.model))=lower(trim(source.model)) LIMIT 500
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; LEFT JOIN сохраняет строки слева даже без соответствия справа: недостающие поля будут NULL; JOIN ... ON связывает строки по указанному условию; LIMIT ограничивает число возвращаемых строк; NULL означает неизвестное значение; проверяют его через IS NULL/IS NOT NULL; trim убирает пробелы по краям, lower переводит регистр; штатный lower SQLite не обеспечивает полного преобразования кириллицы; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 108 · report / Q04

**Цель:** SQL-отчёты: прочитать данные. Источник: [src/database.ts:377](src/database.ts#L377).

**Запрос:**

```sql
SELECT p.marketplace,c.region,c.currency,c.price_kind,MIN(c.price_minor) AS min_price_minor,COUNT(*) AS offers
        FROM current_prices c JOIN products p ON p.id=c.product_id WHERE c.price_minor IS NOT NULL AND c.availability!='out_of_stock'
        GROUP BY p.marketplace,c.region,c.currency,c.price_kind LIMIT 500
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; JOIN ... ON связывает строки по указанному условию; GROUP BY объединяет строки с одинаковыми ключами для агрегатных вычислений; COUNT(*) считает строки, COUNT(поле) — непустые значения поля; MIN/MAX с одним аргументом находят крайнее значение по строкам; с несколькими аргументами сравнивают значения одной строки; LIMIT ограничивает число возвращаемых строк; NULL означает неизвестное значение; проверяют его через IS NULL/IS NOT NULL.

#### SQL 109 · report / Q05

**Цель:** SQL-отчёты: вычислить промежуточный набор и выбрать результат. Источник: [src/database.ts:380](src/database.ts#L380).

**Запрос:**

```sql
WITH ranked AS (SELECT p.name,p.marketplace,c.price_minor,c.currency,c.region,c.price_kind,c.observed_at,
        ROW_NUMBER() OVER(PARTITION BY c.region,c.currency,c.price_kind ORDER BY c.price_minor,p.id) AS position
        FROM current_prices c JOIN products p ON p.id=c.product_id WHERE c.price_minor IS NOT NULL AND c.availability!='out_of_stock' AND c.observed_at>=?)
        SELECT * FROM ranked WHERE position<=5 ORDER BY currency,region,price_kind,position LIMIT 500
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; WITH имя AS (...) объявляет временный результат в пределах одного запроса; JOIN ... ON связывает строки по указанному условию; ROW_NUMBER() OVER (...) нумерует строки: PARTITION BY задаёт группы, ORDER BY — порядок внутри группы; ORDER BY задаёт сортировку, DESC — по убыванию, без DESC — по возрастанию; LIMIT ограничивает число возвращаемых строк; NULL означает неизвестное значение; проверяют его через IS NULL/IS NOT NULL; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 110 · report / Q06

**Цель:** SQL-отчёты: прочитать данные. Источник: [src/database.ts:384](src/database.ts#L384).

**Запрос:**

```sql
SELECT observed_at,price_minor,currency,region,price_kind,availability FROM price_history WHERE product_id=? AND observed_at>=? ORDER BY observed_at DESC,id DESC LIMIT 1000
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; ORDER BY задаёт сортировку, DESC — по убыванию, без DESC — по возрастанию; LIMIT ограничивает число возвращаемых строк; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 111 · report / Q07

**Цель:** SQL-отчёты: вычислить промежуточный набор и выбрать результат. Источник: [src/database.ts:385](src/database.ts#L385).

**Запрос:**

```sql
WITH changes AS (
        SELECT h.*, LAG(price_minor) OVER(PARTITION BY product_id,region,currency,price_kind ORDER BY observed_at,id) AS previous_price_minor,
        ROW_NUMBER() OVER(PARTITION BY product_id,region,currency,price_kind ORDER BY observed_at DESC,id DESC) AS position
        FROM price_history h
        ) SELECT p.name,p.marketplace,c.price_minor,c.previous_price_minor,c.currency,c.region,c.price_kind,c.observed_at
        FROM changes c JOIN products p ON p.id=c.product_id WHERE c.position=1 AND c.observed_at>=?
        AND c.price_minor<c.previous_price_minor AND c.availability='in_stock' AND c.region!='unknown' AND c.price_kind!='unknown' LIMIT 500
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; WITH имя AS (...) объявляет временный результат в пределах одного запроса; JOIN ... ON связывает строки по указанному условию; ROW_NUMBER() OVER (...) нумерует строки: PARTITION BY задаёт группы, ORDER BY — порядок внутри группы; LAG возвращает значение предыдущей строки внутри той же группы окна; ORDER BY задаёт сортировку, DESC — по убыванию, без DESC — по возрастанию; LIMIT ограничивает число возвращаемых строк; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 112 · report / Q08

**Цель:** SQL-отчёты: прочитать данные. Источник: [src/database.ts:392](src/database.ts#L392).

**Запрос:**

```sql
SELECT p.name,p.marketplace,c.rating,c.reviews_count,c.price_minor,c.currency,c.observed_at
        FROM current_prices c JOIN products p ON p.id=c.product_id WHERE c.rating>=? AND c.reviews_count>=?
        ORDER BY c.rating DESC,c.reviews_count DESC LIMIT 500
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; JOIN ... ON связывает строки по указанному условию; ORDER BY задаёт сортировку, DESC — по убыванию, без DESC — по возрастанию; LIMIT ограничивает число возвращаемых строк; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 113 · report / Q09

**Цель:** SQL-отчёты: прочитать данные. Источник: [src/database.ts:395](src/database.ts#L395).

**Запрос:**

```sql
SELECT p.connection_type,p.form_factor,c.region,c.currency,c.price_kind,COUNT(*) AS offers,
        MIN(c.price_minor) AS min_price_minor,AVG(c.price_minor) AS avg_price_minor,MAX(c.price_minor) AS max_price_minor
        FROM current_prices c JOIN products p ON p.id=c.product_id WHERE c.price_minor IS NOT NULL AND c.availability!='out_of_stock' AND c.observed_at>=?
        GROUP BY p.connection_type,p.form_factor,c.region,c.currency,c.price_kind LIMIT 500
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; JOIN ... ON связывает строки по указанному условию; GROUP BY объединяет строки с одинаковыми ключами для агрегатных вычислений; COUNT(*) считает строки, COUNT(поле) — непустые значения поля; AVG считает среднее по известным значениям; MIN/MAX с одним аргументом находят крайнее значение по строкам; с несколькими аргументами сравнивают значения одной строки; LIMIT ограничивает число возвращаемых строк; NULL означает неизвестное значение; проверяют его через IS NULL/IS NOT NULL; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 114 · report / Q10

**Цель:** SQL-отчёты: прочитать данные. Источник: [src/database.ts:399](src/database.ts#L399).

**Запрос:**

```sql
SELECT id,marketplace,source_url,status,created_at,finished_at,error FROM parse_runs
        WHERE status!='succeeded' OR created_at<? ORDER BY id DESC LIMIT 500
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; ORDER BY задаёт сортировку, DESC — по убыванию, без DESC — по возрастанию; LIMIT ограничивает число возвращаемых строк; OR достаточно выполнения хотя бы одного условия; AND требует выполнения всех соединённых условий; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой.

#### SQL 115 · restore

**Цель:** Проверить целостность импортируемого файла SQLite. Источник: [src/sqlite.worker.ts:34](src/sqlite.worker.ts#L34).

**Запрос:**

```sql
PRAGMA integrity_check
```

**Разбор синтаксиса:** PRAGMA — специальная команда SQLite: foreign_keys управляет связями; trusted_schema ограничивает доверие схеме; user_version хранит номер схемы; page_count/page_size описывают размер; table_info возвращает столбцы; integrity_check/foreign_key_check проверяют базу.

#### SQL 116 · restore

**Цель:** Проверка и восстановление резервной копии: прочитать данные. Источник: [src/sqlite.worker.ts:39](src/sqlite.worker.ts#L39).

**Запрос:**

```sql
SELECT * FROM ${table} LIMIT 0
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; LIMIT ограничивает число возвращаемых строк; ${...} обозначает фрагмент SQL, который код собирает из известных имён и условий; в SQL-редакторе этот фрагмент сначала нужно раскрыть.

#### SQL 117 · restore

**Цель:** Проверить представления и триггеры в резервной копии: неизвестные объекты не импортируются. Источник: [src/sqlite.worker.ts:41](src/sqlite.worker.ts#L41).

**Запрос:**

```sql
SELECT type,name FROM sqlite_schema WHERE type IN ('trigger','view')
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; IN проверяет принадлежность списку или результату вложенного SELECT.

#### SQL 118 · restore

**Цель:** Проверка и восстановление резервной копии: прочитать данные. Источник: [src/sqlite.worker.ts:43](src/sqlite.worker.ts#L43).

**Запрос:**

```sql
SELECT id FROM parse_runs WHERE status IN ('running','paused','blocked','failed')
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; WHERE оставляет строки по условию; IN проверяет принадлежность списку или результату вложенного SELECT.

#### SQL 119 · restore

**Цель:** Проверка и восстановление резервной копии: удалить записи. Источник: [src/sqlite.worker.ts:48](src/sqlite.worker.ts#L48).

**Запрос:**

```sql
DELETE FROM ${table}
```

**Разбор синтаксиса:** DELETE FROM удаляет строки; WHERE ограничивает удаление; без WHERE удаляются все строки таблицы; ${...} обозначает фрагмент SQL, который код собирает из известных имён и условий; в SQL-редакторе этот фрагмент сначала нужно раскрыть.

#### SQL 120 · restore

**Цель:** Проверка и восстановление резервной копии: проверить или настроить SQLite. Источник: [src/sqlite.worker.ts:50](src/sqlite.worker.ts#L50).

**Запрос:**

```sql
PRAGMA table_info(${table})
```

**Разбор синтаксиса:** PRAGMA — специальная команда SQLite: foreign_keys управляет связями; trusted_schema ограничивает доверие схеме; user_version хранит номер схемы; page_count/page_size описывают размер; table_info возвращает столбцы; integrity_check/foreign_key_check проверяют базу; ${...} обозначает фрагмент SQL, который код собирает из известных имён и условий; в SQL-редакторе этот фрагмент сначала нужно раскрыть.

#### SQL 121 · restore

**Цель:** Проверка и восстановление резервной копии: прочитать данные. Источник: [src/sqlite.worker.ts:51](src/sqlite.worker.ts#L51).

**Запрос:**

```sql
SELECT ${cols.join(",")} FROM ${table}
```

**Разбор синтаксиса:** SELECT задаёт возвращаемые поля, FROM — источник; ${...} обозначает фрагмент SQL, который код собирает из известных имён и условий; в SQL-редакторе этот фрагмент сначала нужно раскрыть.

#### SQL 122 · restore

**Цель:** Проверка и восстановление резервной копии: добавить записи. Источник: [src/sqlite.worker.ts:52](src/sqlite.worker.ts#L52).

**Запрос:**

```sql
INSERT INTO ${table}(${cols.join(",")}) VALUES(${cols.map(()=>"?").join(",")})
```

**Разбор синтаксиса:** INSERT INTO перечисляет таблицу и столбцы, VALUES — значения в том же порядке; ? — позиционный параметр: значения берутся по порядку из отдельного массива bind, а не вставляются в SQL строковой склейкой; ${...} обозначает фрагмент SQL, который код собирает из известных имён и условий; в SQL-редакторе этот фрагмент сначала нужно раскрыть.

#### SQL 123 · restore

**Цель:** Проверка и восстановление резервной копии: обновить записи. Источник: [src/sqlite.worker.ts:54](src/sqlite.worker.ts#L54).

**Запрос:**

```sql
UPDATE parse_runs SET status='paused' WHERE status='running'
```

**Разбор синтаксиса:** UPDATE выбирает таблицу, SET задаёт новые значения, WHERE ограничивает изменяемые строки.

#### SQL 124 · restore

**Цель:** Проверка и восстановление резервной копии: обновить записи. Источник: [src/sqlite.worker.ts:55](src/sqlite.worker.ts#L55).

**Запрос:**

```sql
UPDATE parse_tasks SET status='queued',token=NULL,tab_id=NULL,lease_until=NULL WHERE status='running'
```

**Разбор синтаксиса:** UPDATE выбирает таблицу, SET задаёт новые значения, WHERE ограничивает изменяемые строки; NULL означает неизвестное значение; проверяют его через IS NULL/IS NOT NULL.

## Как работает парсинг

### Текущий виджет

1. [searchContext](src/domain/comparison.ts) читает запрос из URL: text у Ozon/Яндекс Маркета и search у WB. Обычная карточка товара без поискового URL не запускает этот сценарий.
2. [ComparisonController](src/application/comparison-controller.ts) выбирает одну или две другие площадки. Каждый поиск выполняется отдельно, поэтому ошибка одной площадки не скрывает результаты другой.
3. [DirectTabSearch.search](src/infrastructure/chrome/direct-tab-search.ts) создаёт обычную служебную вкладку и открывает URL поиска. Код самого маркетплейса загружает выдачу, расширение читает уже построенную страницу. Это браузерная автоматизация с DOM-парсингом. Исходный адрес пользователя не заменяется; служебная вкладка Ozon/WB может временно получить фокус.
4. [registerPageRuntime](src/infrastructure/chrome/page-runtime.ts) принимает comparison-read-current. Проверяет площадку и запрос в адресе, затем проверяет страницу на признаки ограничения доступа.
5. [listingOffers](src/infrastructure/parsers/dom-listing.ts) ищет карточки CSS-селекторами. Ozon: data-index/data-widget; WB: product-card/data-testid; Яндекс: data-auto/data-zone-name. Из одной карточки берутся название, текущая цена и ссылка: поля соседних товаров не смешиваются.
6. [structuredOffers](src/infrastructure/parsers/structured-products.ts) дополнительно читает script[type="application/ld+json"]. JSON.parse разбирает JSON-LD, выбираются объекты @type=Product и их offers. Это структурированные данные внутри HTML, а не сетевой API. Они дополняют DOM-результат.
7. [cleanProductName/parseRubles](src/domain/product-text.ts) нормализуют текст регулярными выражениями. Из копии DOM исключаются img, figcaption, script, скрытые элементы и другие описательные узлы. alt картинки не используется как название. Зачёркнутые цены del/s исключаются. OCR и нейросетевого распознавания изображений здесь нет.
8. [productUrl](src/domain/marketplaces.ts) и [validOffer](src/domain/comparison.ts) проверяют площадку, карточку, положительную цену и название. URL очищается от tracking-параметров и hash. Map убирает повторы; виджет возвращает до пяти предложений.
9. DirectTabSearch ждёт два одинаковых последовательных результата. Для WB/Ozon предусмотрены временная активация вкладки после 8 секунд и одна перезагрузка после 25 секунд. Максимальное ожидание: примерно 110 секунд для WB/Ozon и 20 для Яндекс Маркета; это ожидание страницы, а не обход запрета доступа. Служебная вкладка закрывается в finally.
10. Контроллер передаёт успешный результат в [saveComparison](src/infrastructure/chrome/comparison-persistence.ts). SQLite сохраняет запуск, товар и наблюдение цены одной транзакцией. comparison_id защищает от повторной доставки того же результата; новый поиск добавляет новое наблюдение. После записи интерфейс получает сообщение ui/changed. Ошибка SQLite отображается отдельно, найденные предложения остаются доступны.

### Какие ещё способы есть в исходниках

- JSON-парсинг HTTP-ответов: адаптеры Ozon Composer и WB Search разбирают вложенные JSON-объекты. Они сохранены в infrastructure/marketplaces и infrastructure/parsers, но текущий comparison-runtime подключает DirectTabSearch; эти адаптеры не являются основным путём виджета.
- Парсинг отдельной карточки: [parser.ts](src/parser.ts) читает DOM, JSON-LD и таблицы характеристик для прежнего сборщика advanced.html. Это отдельный сценарий с parse_tasks и staged_products.
- Регулярные выражения применяются к URL, деньгам и текстовым характеристикам. Они помогают нормализовать отдельные значения; HTML-карточки основного виджета ищутся через DOM-селекторы.

Если площадка показывает CAPTCHA/403/пустую выдачу, расширение не получает достоверные карточки. В SQLite попадают только успешно полученные и проверенные результаты. Наличие SQL-таблицы для площадки само по себе не гарантирует её сетевую доступность.
