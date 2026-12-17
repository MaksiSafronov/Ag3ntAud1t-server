# Задание серверному агенту

Обнови AgentAudit в /opt/agent-audit из https://github.com/MaksiSafronov/Ag3ntAud1t-server. Фронтенд уже обслуживается GitHub Pages. Работай только с двумя сервисами AgentAudit и их маршрутами на kmoku.fun.

1. Сверь текущий Compose-проект, состояние сервисов и конфигурацию nginx. Создай закрытую резервную копию текущих файлов, .env, конфигурации nginx и существующей БД, если она есть. Для активной SQLite используй согласованную резервную копию через sqlite3 .backup. Сохрани имя Compose-проекта и его тома. Секреты оставь на сервере.
2. Клонируй серверный репозиторий во временный каталог. При переносе архивом распакуй его командой `tar -xzf Ag3ntAud1t-server.tar.gz` и открой каталог Ag3ntAud1t-server. Запусти `npm test` на Node.js 24+. Установи проверенные файлы в /opt/agent-audit с сохранением рабочего .env. Сверь его с .env.example. Проверь AGENT_URL=https://kmoku.fun/agent-audit/study-agent/api/chat, FRONTEND_ORIGINS=https://maksisafronov.github.io, API_HOST_PORT=18940, AGENT_HOST_PORT=18941, действующие AGENT_TOKEN и LLM_*.
3. При запуске API таблицы users и sessions создаются автоматически в прежней SQLite. Сохрани том со старыми прогонами. Проверь `docker compose config --quiet`. Запусти `docker compose up -d --build audit-api study-agent`. Убедись, что API пишет /app/data/history.sqlite в постоянный том history. Порт 8000 хоста занят сторонним сервисом.
4. В действующем HTTPS-блоке nginx сохрани точный маршрут /agent-audit/api/audits на http://127.0.0.1:18940/api/audits и добавь обработку дочерних URL. Пример для коллекции и отдельных записей приведён ниже. Сохрани действующие limit_req, настройки прокси и разреши прохождение GET, POST, PATCH, DELETE, OPTIONS и заголовков Authorization и Content-Type. Передай CORS обработчику API, проверь отсутствие дублирующихся заголовков.

```nginx
location ^~ /agent-audit/api/auth/ {
    proxy_pass http://127.0.0.1:18940/api/auth/;
    proxy_set_header Authorization $http_authorization;
}
location = /agent-audit/api/audits {
    proxy_pass http://127.0.0.1:18940/api/audits;
}
location ^~ /agent-audit/api/audits/ {
    proxy_pass http://127.0.0.1:18940/api/audits/;
}
```

5. Сохрани /agent-audit/api/healthz → 18940/healthz, /agent-audit/study-agent/healthz → 18941/healthz и /agent-audit/study-agent/api/chat → 18941/api/chat. Проверь `nginx -t`, затем перезагрузи nginx. Убедись, что оба healthz отвечают 200 и остальные сайты доступны.
6. По [контракту](API.md) зарегистрируй отдельный тестовый аккаунт, проверь повтор регистрации (409), ошибку пароля (401), вход (200) и GET /api/auth/session. Для CRUD используй Bearer этой сессии и новый ID. Проверь, что обычный GET /api/audits без сессии возвращает 401. Проверь OPTIONS, POST 201, GET списка и записи, PATCH заметки. Перезапусти только audit-api и проверь сохранение заметки через GET. Удали созданную тестовую запись, проверь 204 и последующий 404. Проверь POST /api/auth/logout (204), после выхода GET /api/auth/session должен вернуть 401. Убедись, что в кабинете на GitHub Pages открывается форма входа. При ошибке восстанови прежнюю рабочую версию и конфигурацию из копии, сохрани том SQLite.
7. Сообщи SHA развёрнутого коммита, статусы запросов, результат проверки сохранности данных и расположение резервной копии. Исключи из ответа значения ключей и токенов.
