# MotionGate · Legion VFX Suite 3.8

Вкладки **CAPS** и **VFX** дают выбор из девяти начертаний с кириллицей. Образец показывает реплику или заголовок перед применением. Задайте шрифт субтитров для проекта или клипа, а шрифт графики — для проекта или выбранного эффекта. Шрифты и лицензии включены в ZIP.

Начиная с 3.7 в Ruby-редакторе можно независимо выбрать фон и знак каждого клипа. Длительность перехода задаётся на входящем клипе во вкладке «Цвет».

Версия 3.6 добавляет выбор фирменного фона и логотипа для всего проекта. Откройте **Цвет → Оформление Легиона** или выберите **Монтаж Легиона** во вкладке **Референс**. Файлы оформления входят в ZIP и работают локально.


20 скиллов: режиссура, подбор исходных материалов, крупные CAPS-субтитры, общий исполняемый backend и 16 семейств графики. Backend поддерживает 16 типов эффектов: glass, orbit, spotlight, panel, timeline, cta, kinetic, callout, transition, terminal, metrics, comparison, browser, diagram, notifications, focus.

Для технических роликов приоритет — настоящий интерфейс, код, оригинальные записи и данные, авторские векторные схемы. Сгенерированный арт необязателен; он не служит доказательством и не подставляется автоматически. Старые иллюстрации story-art относятся к отдельному сюжету о мошенничестве. В новом демонстрационном таймлайне они не используются.

Скопируйте папки skills/ в ~/.codex/skills/ для Codex или .claude/skills/ для Claude Code. Основной вход: $motiongate-vfx. commands/vfx.md можно установить как .claude/commands/vfx.md. Не удаляйте собственные ресурсы при обновлении.

Python 3.12, FFmpeg и ffprobe должны быть доступны. Установка из корня пакета:

```bash
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python skills/motiongate-caps-subtitles/scripts/captions.py transcript.json captions --font skills/motiongate-legion-vfx/assets/ubuntu-700.ttf
python skills/motiongate-legion-vfx/scripts/reference_motion.py --input source.mp4 --mask person-mask.mkv --captions captions.json --timeline timeline.json --limit 8 --output preview.mp4 --audit audit.json --srt-out composed.srt
```

Маска person-mask.mkv должна соответствовать исходному видео; её создание описано в skills/motiongate-legion-vfx/SKILL.md. Модель сегментации загружается отдельно. Расшифровка — Whisper.cpp JSON с word-level segments; названия проверяются по аудио и источникам. Для защищённых фраз есть --terms terms.json.

Субтитры: цель96px при ширине1080, минимум84px, максимум две строки, перенос по измеренной ширине, целевые группы2–3слова. Это редактируемые настройки. SRT сохраняет текст/время/переносы, оформление запекается рендерером. Три пресета: editorial,punch,glass в skills/motiongate-legion-vfx/presets/.

```bash
python skills/motiongate-legion-vfx/scripts/reference_motion.py --demo --timeline examples/effects-gallery.json --captions examples/gallery-captions.json --width 720 --output showcase.mp4
python -m unittest discover -s skills/motiongate-legion-vfx/tests -v
```

Демонстрационный стенд — графический объект, условные данные и синтетическое время субтитров. Он проверяет возможности сборки, а не качество маски человека или распознавание речи. example-timeline.json — минимальный самостоятельный пример; examples/effects-gallery.json показывает все16типов.

API и профессиональные критерии: skills/motiongate-legion-vfx/references/timeline-schema.md и expert-quality.md. Проверяются смысл сцены, источники, движение, края маски, мобильная читаемость, звук и итоговый сжатый файл. Автоматические тесты не оценивают художественное качество.

Стандартный путь — 2D/2.5D с перспективными преобразованиями и отдельной маской человека. Передние карточки непрозрачны и могут перекрывать ведущего; задние проходят за ним; смена плоскостей только за экраном. Это не решённая 3D-камера. В этом пути нет автоматического трекинга, temporal motion blur, линейного цветового композитинга или отдельного саунд-дизайна. Для сложных кадров применяются подходящие инструменты и дополнительная проверка. Отдельный native3D режим описан в backend SKILL.md.

Включены Legion v3 и Ubuntu Bold/Mono с лицензией UFL. Модели, node_modules, персональные видео, маски и расшифровки не входят в дистрибутив. Проверенная среда — macOS/Apple Silicon; другие платформы требуют пробного запуска.

Для серийных вставок с реальным интерфейсом можно указать `shots` в эффекте `browser`: скриншоты сменяются по абсолютному времени, а рамка, заголовок и зона субтитров сохраняют положение. Для многосценного монтажа есть [шаблон режиссуры](skills/motiongate-legion-vfx/references/motion-brief.md).

Обновление 2.1 добавляет пресет Legion Creator, поэтапные редакционные плашки, раскрытие скриншотов и шрифты Geist, Inter, IBM Plex Mono и Albert Sans. Роли шрифтов и схема анимации описаны в [справочнике](skills/motiongate-legion-vfx/references/creator-system.md).

В 2.2 доступны титр с металлическим градиентом и окном ведущего, а также движущаяся галерея на основе приёмов Presenter Tech. [Исходники, применение и лицензии](skills/motiongate-legion-vfx/references/kinetic-tech.md).

В 2.6 плашки выбираются кликом по кадру или замечанию, перемещаются мышью и меняют размер за углы. Доступны отмена правки и показ предыдущей версии на той же секунде.

В 2.5 редактор умеет делить и объединять реплики, сдвигать момент смены и проверять голову ведущего по локальному треку.

В 2.4 появился [редактор превью](skills/motiongate-legion-vfx/references/preview-editor.md) для CAPS, кропа и плашек. Правки перерисовывают выбранное окно до четырёх секунд. Можно проверить текущий отрезок или весь ролик с направляющими Reels и Shorts.

В 2.3 добавлены [выбор монтажного подхода и A/B-сравнение](skills/motiongate-legion-vfx/references/edit-approaches.md), фиксированный двухъярусный кадр с заданным кропом ведущего и крупные иконки в орбите. Скрипт сравнения создаёт отдельные MP4 и лист синхронных кадров, проверяет совпадение аудио и оставляет выбор за монтажёром.

[Конвейер от исходника до MP4](skills/motiongate-legion-vfx/references/production-pipeline.md) описывает 10 инструментов и команды для подготовки речи, CAPS и сравнения монтажа. Готовый условный пример входит в папку `examples/edit-comparison`.

[Витрина для роликов](skills/motiongate-legion-vfx/references/showcase.md) включает выезд телефонов, финал с крупным адресом, схемы с импульсами и набор векторных пиктограмм.


В 2.7 редактор собирает монтаж из клипов, сохраняет тайминг CAPS на склейках, смешивает речь, музыку и эффекты и анимирует VFX по ключам. Переносимый ZIP включает исходники проекта и открывается из любой папки после распаковки. [Демо редактора 2.7](https://github.com/MaverickGH/motiongate/releases/tag/v2.7.0).

## Запустить демо в редакторе

Из корня комплекта после установки Python-зависимостей из `requirements.txt`, FFmpeg и Ruby с WEBrick:

```bash
ruby skills/motiongate-legion-vfx/scripts/preview_editor.rb \
  --input examples/edit-comparison/source.mp4 \
  --mask examples/edit-comparison/mask.mkv \
  --captions examples/edit-comparison/captions.json \
  --timeline examples/edit-comparison/split.json \
  --project editor-demo/project.json
```

На демо используется нарисованный объект и синтезированная реплика. [Документация редактора](skills/motiongate-legion-vfx/references/preview-editor.md).

В 2.8 добавлены покадровая обрезка и масштаб таймлайна, привязка к курсору, склейкам и границам CAPS, звуковые волны трёх дорожек и проверка пиков микса до лимитера. [Управление таймлайном](skills/motiongate-legion-vfx/references/preview-editor.md#покадровая-обрезка-и-проверка-звука).

[Релиз MotionGate 2.8 и ZIP со скиллами](https://github.com/MaverickGH/motiongate/releases/tag/v2.8.0)

В 3.0 можно перенести цвет и оформление CAPS из референса, уточнить их в инспекторе и перетащить реплику прямо в превью. Исходные слова и таймкоды остаются в проекте.

В 2.9 ключи VFX можно двигать и копировать прямо на таймлайне. В инспекторе для каждого исходящего участка доступны разгон, торможение и сила плавности.

[Релиз MotionGate 3.0, демо и ZIP](https://github.com/MaverickGH/motiongate/releases/tag/v3.0.0)
