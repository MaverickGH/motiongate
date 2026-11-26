# MotionGate skill 0.2.0

Этот каталог можно целиком установить в ~/.claude/skills/motiongate/ или .claude/skills/motiongate/ своего проекта. Node >=20.9, FFmpeg и ffprobe должны быть доступны отдельно.

Из ЭТОГО каталога:

```bash
npm ci
npx playwright install chromium
npm run doctor
npm run demo
```

Пример создаётся в examples/sine/out/. Не храните личные файлы в генерируемых папках out/frames. Список утилит: tools/build.mjs, render.mjs, stitch.mjs, contact.mjs, verify.mjs и отдельный audio.mjs. По умолчанию видео без аудио. Для своих сцен используйте отдельный каталог с piece.json и scene.js. Сохраняйте локальные изменения перед обновлением навыка.

Контракт переходов: sum(dur) − xf × (N−1), каждая сцена рисует полный фон синхронно. Сетка кадров не заменяет полного просмотра MP4. Техническая проверка не доказывает правильность содержания. Сцены и агент — исполняемый код с правами пользователя, не песочница. MIT © MaverickGH.

Полное руководство: https://cyber-space-chi.vercel.app/read/motiongate
