# LUXURY — Telegram Mini App

Документация проекта — в `LUXURY.md`.

## Что где лежит
- `src/` — приложение (React + TypeScript + Vite)
- `supabase/migrations/` — база данных
- `supabase/functions/api/` — серверная функция (вход через Telegram, начисления)

## Настройка
1. Создайте бота в @BotFather.
2. Supabase → Edge Functions → Secrets: добавьте `TELEGRAM_BOT_TOKEN`. Токен не хранится в коде.
3. GitHub → Settings → Pages → Source: **GitHub Actions**.
4. В @BotFather укажите адрес GitHub Pages как адрес Mini App.

Вне Telegram приложение открывается в демо-режиме.

## Правила безопасности
Баланс и опыт меняются только функциями базы данных, клиенту таблицы недоступны.
Ключ `service_role` есть только на сервере.

## Сборка Liquid Glass

См. [аудит и карту реализации](AUDIT.md). Новый клиент работает с уже развёрнутой Supabase Edge Function `api` v4. Серверный код и три миграции восстановлены из действующей версии. Не запускайте развёртывание без проверки целевого проекта и плана изменений.

```sh
npm ci
npm run typecheck
npm run test:db
npm run build
npx playwright install --with-deps chromium
npm test
```
