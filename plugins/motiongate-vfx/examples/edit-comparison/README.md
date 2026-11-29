# Три версии одной реплики

Условный ведущий и схема нарисованы для демонстрации. Дорожка синтезирована с помощью [eSpeak NG](https://github.com/espeak-ng/espeak-ng) с русским голосом. Секунды в CAPS заданы для примера.

Из корня VFX-набора с установленными зависимостями:

```bash
python skills/motiongate-legion-vfx/scripts/compare_edits.py \
  --input examples/edit-comparison/source.mp4 \
  --mask examples/edit-comparison/mask.mkv \
  --captions examples/edit-comparison/captions.json \
  --variant "Ведущий" examples/edit-comparison/clean.json \
  --variant "Крупная перебивка" examples/edit-comparison/cutaway.json \
  --variant "Два яруса" examples/edit-comparison/split.json \
  --start 0.35 --seconds 3.9 --out edit-review
```

В `edit-review` появятся три MP4, контактный лист и JSON с числом кадров и контрольной суммой аудио.
