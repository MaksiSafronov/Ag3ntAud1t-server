# Ag3ntAud1t-server

Сервер учебного кабинета AgentAudit. API принимает настройки прогона, отправляет учебный вопрос внешнему агенту, сохраняет результат в SQLite и позволяет редактировать заметки. Учебный агент обращается к DeepSeek Flash через Chat Completions. Текст ответа модели остаётся у агента. Замечания в отчёте моделируют выбранный сценарий.

[Кабинет](https://maksisafronov.github.io/Ag3ntAud1t/) · [Клиент и его тесты](https://github.com/MaksiSafronov/Ag3ntAud1t) · [API](API.md) · [Проверка API](https://kmoku.fun/agent-audit/api/healthz) · [Проверка агента](https://kmoku.fun/agent-audit/study-agent/healthz) · [Обновление сервера](DEPLOY.md)

## Запуск

Нужен Node.js 24 или новее. Используются встроенные HTTP, SQLite и node:test. Из корня репозитория выполните `cp .env.example .env`. Для локальной работы укажите AGENT_URL=http://127.0.0.1:8001/api/chat и FRONTEND_ORIGINS=http://localhost:5173. Заполните LLM_API_KEY. В двух терминалах запустите `npm run agent` и `npm start`. В кабинете укажите VITE_AUDIT_API_URL=http://127.0.0.1:8000 и VITE_STUDY_AGENT_URL со значением AGENT_URL.

Для Docker Compose заполните .env по [шаблону](.env.example) и выполните `docker compose up -d --build`. Публичный AGENT_URL должен открываться из контейнера API. Для имеющегося nginx используйте [инструкцию](DEPLOY.md).

| Переменные | Назначение |
| --- | --- |
| AGENT_URL, AGENT_TOKEN | Разрешённый адрес и служебный токен учебного агента |
| FRONTEND_ORIGINS | Разрешённые origin кабинета через запятую |
| LLM_CHAT_URL, LLM_MODEL, LLM_API_KEY | URL Chat Completions, имя модели и ключ провайдера |
| HOST, API_PORT, AGENT_PORT | При прямом запуске по умолчанию 127.0.0.1, 8000, 8001 |
| API_HOST_PORT, AGENT_HOST_PORT | Loopback-порты хоста в Compose, по умолчанию 18940 и 18941 |
| DB_PATH | Файл SQLite при прямом запуске, по умолчанию data/history.sqlite |

## Архитектура и данные

- server/http.mjs разбирает JSON и формирует ответы. server/api.mjs управляет маршрутами, проверкой владельца и повторами запросов. server/audit.mjs вызывает настроенного агента по HTTPS. server/study-agent.mjs обращается к провайдеру модели.
- server/database.mjs создаёт каталог, таблицу и индекс при запуске. SQLite с WAL подходит одному экземпляру API и сохраняет данные между перезапусками. Compose монтирует именованный том history в /app/data. В контейнере путь фиксирован как /app/data/history.sqlite.
- Таблица audits хранит owner (UUID аккаунта), id, started_at, payload (JSON настроек и отчёта), note. Первичный ключ составной (owner, id). Индекс по владельцу и дате поддерживает сортировку. Заметка хранится отдельно, чтобы менять её без пересоздания отчёта. Один прогон содержит ноль или несколько замечаний.

## Учётные записи

При старте SQLite автоматически создаёт users и sessions. Таблица users хранит уникальный email, случайную соль и хеш пароля scrypt. Таблица sessions хранит SHA-256 случайного токена, ID пользователя и срок действия. Выход отзывает текущую сессию. Историю прежнего кабинета можно перенести при регистрации. См. [API.md](API.md).

## Тестирование

`npm test` выполняет интеграционные тесты HTTP API, SQLite и учебного агента на временных файлах и локальных портах. Провайдер модели заменён локальным обработчиком. Для проверки полного пути из браузера используйте [инструкцию клиента](https://github.com/MaksiSafronov/Ag3ntAud1t#readme). Тестовый процесс test/e2e-server.mjs запускается автоматически из Playwright.
