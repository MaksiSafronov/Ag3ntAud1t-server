# Ag3ntAud1t-server

Сервер кабинета учебных проверок. Node.js запускает TypeScript напрямую, а `npm run typecheck` проверяет типы в строгом режиме. API и учебный агент работают в отдельных процессах. PostgreSQL 17 запускается своим Compose-проектом и хранит пользователей, сессии и историю.

[Кабинет](https://maksisafronov.github.io/Ag3ntAud1t/) · [Клиент](https://github.com/MaksiSafronov/Ag3ntAud1t) · [API](API.md) · [Статус API](https://kmoku.fun/agent-audit/api/healthz) · [Статус агента](https://kmoku.fun/agent-audit/study-agent/healthz) · [Обновление и перенос SQLite](DEPLOY.md)

## Запуск новой установки

Для существующей SQLite сначала прочитайте [план миграции](DEPLOY.md). Для новой установки скопируйте .env.example в .env. Задайте случайный PGPASSWORD, LLM_API_KEY и AGENT_TOKEN. Проверьте адреса и CORS. Из каталога сервера выполните команды по порядку.

```sh
docker compose -f compose.db.yaml up -d --wait
docker compose up -d --build
```

[Compose базы](compose.db.yaml) запускает PostgreSQL с постоянным томом pgdata и внутренней сетью agentaudit-database. На пустом томе образ создаёт базу с именем PGDATABASE, затем запускает [db/schema.sql](db/schema.sql). Сервер подключается к postgres:5432 по закрытой сети. [Compose приложений](compose.yaml) можно обновлять независимо. Проверка GET /healthz у API выполняет SQL-запрос и при успехе возвращает поле database со значением postgresql.

## Без Docker

Нужны Node.js 24.2+ и установленный PostgreSQL 17. Выполните `npm ci`. Создайте отдельную БД в своём локальном кластере командой `createdb agentaudit`. Скопируйте .env.example в .env. Укажите PGHOST=127.0.0.1, PGUSER и PGPASSWORD локальной роли с доступом к базе, PGDATABASE=agentaudit, AGENT_URL=http://127.0.0.1:8001/api/chat и FRONTEND_ORIGINS=http://localhost:5173. Заполните LLM_API_KEY. Создайте таблицы командой `npm run db:init`. В двух терминалах запустите `npm run agent` и `npm start`.

| Настройки | Назначение |
| --- | --- |
| PGHOST, PGPORT, PGDATABASE, PGUSER, PGPASSWORD | Подключение к PostgreSQL, для Compose оставьте PGHOST=postgres |
| AGENT_URL, AGENT_TOKEN | Внешний HTTPS-адрес учебного агента и токен сервиса |
| FRONTEND_ORIGINS | Разрешённые origin браузера через запятую |
| LLM_CHAT_URL, LLM_MODEL, LLM_API_KEY | Провайдер Chat Completions, имя модели и API-ключ |
| HOST, API_PORT, AGENT_PORT | Прямой запуск, по умолчанию 127.0.0.1, 8000 и 8001 |
| API_HOST_PORT, AGENT_HOST_PORT | Порты nginx на хосте, по умолчанию 18940 и 18941 |

## От запроса до базы

1. [http.ts](server/http.ts) принимает запрос через node:http, читает JSON и формирует HTTP-ответ. [api.ts](server/api.ts) проверяет origin и метод, отвечает на OPTIONS и маршрутизирует запрос.
2. [auth.ts](server/auth.ts) проверяет сессию. При регистрации пароль хешируется через scrypt с индивидуальной солью, данные пользователя и сессия сохраняются в одной транзакции.
3. Для POST /api/audits функция create в [api.ts](server/api.ts) проверяет поля и ID, затем [audit.ts](server/audit.ts) вызывает внешнего [учебного агента](server/study-agent.ts). Агент обращается к DeepSeek Flash. Фактический HTTP-статус и учебные результаты сценария входят в отчёт.
4. [database.ts](server/database.ts) выполняет параметризованный INSERT INTO audits и возвращает запись клиенту с кодом 201. В запросах GET, PATCH и DELETE участвует ID владельца из сессии. Повторный POST с тем же ID возвращает сохранённый результат.

CORS определяет, каким браузерным приложениям разрешено читать ответы другого origin. Сервер сверяет Origin с FRONTEND_ORIGINS и для разрешённого адреса выставляет Access-Control-Allow-Origin. Права на запись проверяются через сессию отдельно.

## Модель данных

- users — ID, уникальный email, соль и хеш пароля.
- sessions — хеш токена, внешний ключ user_id и срок сессии в миллисекундах Unix.
- audits — владелец, ID прогона, дата, JSONB со снимком настроек и отчёта, редактируемая заметка. Составной ключ исключает дубли внутри кабинета. Индекс по владельцу и дате обслуживает историю. Старые анонимные записи до переноса сохраняют хеш ключа браузера в owner.
- imports — техническая отметка однократного переноса из SQLite.

## Тесты

Выполните `npm ci`, `npm run typecheck` и `npm test`. Для тестов БД нужны pg_config, initdb и pg_ctl из установки PostgreSQL и обычный пользователь ОС. [test/postgres.ts](test/postgres.ts) создаёт временный кластер с приватным Unix-сокетом, загружает схему, останавливает кластер и очищает временные данные. Тесты проверяют CRUD, миграцию, валидацию, CORS и изоляцию аккаунтов. E2E запускается [из репозитория клиента](https://github.com/MaksiSafronov/Ag3ntAud1t#тесты).
