# TinellPulse_v2

T-Pulse — Telegram Mini App с бесплатными игровыми монетами Tinerex.

Выигрышная ставка получает 1,85× от суммы ставки, включая раунды с одним игроком. При равной цене BTC на старте и финише или отсутствии подтверждённой котировки ставка возвращается. Tinerex нельзя вывести или обменять на деньги либо призы.

## Размещение

- `docs/index.html` — интерфейс для GitHub Pages.
- `public/index.html` — интерфейс, который Cloudflare Worker отдаёт со своего домена.
- `src/worker.js` — API, общий баланс и раунды в Durable Object.
- `wrangler.jsonc` — конфигурация Cloudflare. Секрет `BOT_TOKEN` хранится только в Cloudflare.

GitHub Pages показывает интерфейс. Все ставки и балансы обрабатываются на `https://t-pulse.tinerex-tinellab.workers.dev`.

## GitHub Pages

В настройках репозитория выберите **Settings → Pages → Deploy from a branch → main → /docs**. Адрес будет `https://timurmozgo.github.io/TinellPulse_v2/`.

## Обновление игрового сервера

Установите зависимости через `npm ci`, затем выполните `npx wrangler deploy` из корня репозитория. Для публикации нужен доступ к аккаунту Cloudflare, где создан Worker `t-pulse`. Токен Telegram не добавляйте в репозиторий.

Покупки за Telegram Stars включаются через `PURCHASES_ENABLED=1` и контакт поддержки `PAY_SUPPORT` в конфигурации Worker.
