# Lab Next — ЭКЦЕПРИ 3D

P4 принят владельцем 29.11.2026. [CI 46273377841](https://github.com/EvasDaeDev/biovshi_3D/actions/runs/46273377841), коммит `2a10826402d796c4d911a7b0291a1428868e87de`: 390/390 core-тестов, 60-секундный аудит авторских арен, шесть сценариев боя TS + Rapier, полный Chromium smoke и Pages deploy успешны.

- [Быстрый бой](https://evasdaedev.github.io/biovshi_3D/3d/lab-next/play.html) — выбор арены, 2–8 пациентов, подготовка, результат и повтор.
- [Стенд](https://evasdaedev.github.io/biovshi_3D/3d/lab-next/rig.html) — диагностика, камеры, ручное управление.
- [Редактор поз](https://evasdaedev.github.io/biovshi_3D/3d/lab-next/pose-editor.html) — 12 слотов, общая T-поза и авторская боевая стойка.

Сборка из корня:

```sh
npm install --prefix 3d/core
npm --prefix 3d/core test
npm --prefix 3d/core run preview:stage
python3 -m http.server 8000 --directory _site
```

Открыть http://localhost:8000/3d/lab-next/play.html. Эталон 04.1 остаётся в `3d/lab/`; ранняя Canvas-диагностика не является игровым интерфейсом.

Документы: [срез сборки](../docs/BUILD_SLICE.md), [дорожная карта](../docs/ROADMAP.md), [статус P5](../docs/DELIVERY_STATUS.md).
