# Программы, необходимые для Devin-окружения (снапшот 2026-12-27)

Эталонный ПК: Windows, пользователь `user`. Пути абсолютные — на втором ПК
логин желателен тот же (`C:\Users\user`), иначе править env-пути в
`user-mcp_config.json` (davinci-resolve, windows-mcp).

## Обязательные

| Программа | Версия (тут) | Установка / путь | Зачем |
|---|---|---|---|
| Devin Desktop | 1.149.1 | `C:\Users\user\AppData\Local\Programs\Devin` | сам агент; CLI: `...\bin\devin-desktop.cmd`, `devin.exe` в `resources\app\extensions\windsurf\devin\bin\` |
| Git for Windows | 2.48.1 | `C:\Program Files\Git` | репозиторий |
| Node.js LTS | v24.16.0 (npm 11.13.0) | `C:\Program Files\nodejs` | vite/npm/npx (MCP: context7, playwright, shadcn) |
| uv | 0.13.10 | `C:\Users\user\.local\bin\uv` (+uvx) | python-окружения, windows-mcp |
| Python (uv) | 3.12.x, 3.14.x | `uv python install 3.12` / `3.14` → `%APPDATA%\uv\python` | venv davinci-resolve-mcp, windows-mcp (>=3.14) |
| ffmpeg essentials | 9.1 gyan.dev | `C:\Tools\ffmpeg\bin` + **user PATH** | davinci-resolve-mcp `timeline_frame capture --max_width` |
| ripgrep | 16.0.0 | `C:\Users\user\bin\rg.exe` | todo-tree extension (`todo-tree.ripgrep.ripgrep` в settings.json) |
| DaVinci Resolve Studio | 20.3.1.6 | `C:\Program Files\Blackmagic Design\DaVinci Resolve` | davinci-resolve-mcp (только если нужна цветокоррекция) |
| davinci-resolve-mcp | v5.7.0 | `%LOCALAPPDATA%\davinci-resolve-mcp` (venv+src), ставится `npx davinci-resolve-mcp@5.7.0 setup --clients manual` | MCP davinci-resolve |

## Опциональные

- VS Code (`code` в PATH) — отдельный редактор, не обязателен.
- Playwright-браузеры для e2e: `npx playwright install` в корне репо (для `npm run test:e2e`); `@playwright/mcp` браузер качает сам.
- Unity MCP — сервер описан, но `disabled: true`; Unity не установлен.
- 21stdev MCP — `disabled: true`.

## Что синхронизируется БЕЗ установки программ

- Плагины аккаунта (`devin_playbooks`) — managed, подтягиваются сами после входа в тот же аккаунт Devin.
- Проектные MCP (playwright, vercel, shadcn) — `.devin/mcp_config.json` в репо.
- Skills проекта — `.devin/skills/проверка` в репо.
- Rules — `.windsurfrules` в репо.
- Пользовательские MCP/permissions — снапшоты в `devin-env/` (копируются в `%APPDATA%\devin\`).
- Расширения редактора — список в `devin-env/extensions.txt`, ставятся CLI-командой.
