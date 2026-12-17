# Серверному агенту — переход на PostgreSQL

Обнови /opt/agent-audit из https://github.com/MaksiSafronov/Ag3ntAud1t-server. Сохрани текущие .env, конфигурацию nginx, порты 18940 и 18941, имя проекта приложений, старый том history и возможность отката. Исключи из вывода пароли, хеши и токены.

1. Зафиксируй текущий коммит и Compose-конфигурацию, подготовь закрытую резервную копию. Сверь том с фактическим путём /app/data/history.sqlite. Проверь, что у базы есть таблицы users, sessions и audits. Если структура отличается, останови перенос до сопоставления схем.
2. Подготовь новый код отдельно. Заполни в рабочем .env PGHOST=postgres, PGPORT=5432, PGDATABASE=agentaudit, PGUSER=agentaudit и новый случайный PGPASSWORD. Сохрани действующие AGENT_TOKEN, LLM_*, AGENT_URL и FRONTEND_ORIGINS. Выполни в каталоге новой версии с этим .env:

```sh
docker compose -f compose.db.yaml config --quiet
docker compose config --quiet
docker compose -f compose.db.yaml up -d --wait
docker compose build
```

3. Перед переключением временно приостанови запись в API через nginx. На старой версии останови только audit-api. Создай согласованный снимок старой SQLite через sqlite3 .backup с учётом WAL. Проверь integrity_check, количество аккаунтов, сессий и прогонов. Положи снимок в закрытый каталог хоста и обеспечь доступ на чтение пользователю node контейнера (UID 1000). Не включай снимок в Git.
4. Установи новую версию в /opt/agent-audit. Подставь реальный абсолютный путь к снимку вместо /secure/history.sqlite. Выполни в каталоге обновлённого проекта:

```sh
docker compose run --rm --no-deps -v /secure/history.sqlite:/tmp/source.sqlite:ro audit-api node db/import.ts /tmp/source.sqlite
docker compose -f compose.db.yaml exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT (SELECT count(*) FROM users) AS users, (SELECT count(*) FROM sessions) AS sessions, (SELECT count(*) FROM audits) AS audits;"'
```

Импорт выполняется в транзакции и требует пустой базы. При уже выполненной миграции проверь отметку imports и сверку чисел. При несовпадении сохрани обе копии и останови переключение. Для чистой установки пропусти импорт.

5. При совпадении чисел запусти `docker compose up -d --build`. Проверь /healthz на 127.0.0.1:18940, наличие database=postgresql и auth=true, а также /healthz на 18941. Сохрани маршруты nginx /agent-audit/api/auth/*, /agent-audit/api/audits, /agent-audit/api/audits/*, /agent-audit/api/healthz и /agent-audit/study-agent/*. Проверь nginx -t и верни доступ к API.
6. По [API.md](API.md) проверь OPTIONS, 401 без входа, регистрацию тестового пользователя, вход, POST прогона, GET списка и записи, PATCH заметки. Перезапусти только API и проверь сохранность заметки. Удали созданную тестовую запись и проверь 404, затем выход. Проверь остальные сайты.
7. До открытия записи при сбое верни предыдущую сборку и её том SQLite. Если уже были записи в PostgreSQL, сначала останови запись и сохрани новые данные для сверки. Не удаляй тома. Сообщи SHA, числа записей до и после переноса, результат healthcheck и CRUD, расположение резервной копии.
