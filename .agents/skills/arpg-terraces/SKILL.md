---
name: arpg-terraces
description: Создаёт и дорабатывает многоэтажные подземелья PathOfBydlo / voxkera-arpg по референсу или описанию, с лестницами и сменой обзора.
---

В `voxkera-arpg` меняй нужный StoreyPlan в `packages/game-content/src/terrace-plans.ts`. Для новой карты добавь запись с новым id и seed, свободной точкой atlas и целью brief. Атлас, коллизии, камера и босс подключаются автоматически.

Отдели схему референса от декора. Различай этажи планировкой и ориентирами. Для нелинейности веди ветви к разным входам или в обход к общей цели.

- floors сверху вниз — name, theme (ruins, cistern, crypt), rooms, paths, landmarks, falls. Комнаты [x,z,размер=8], координаты локальны, имена уникальны для карты. start наверху. Внизу arena размером 14 справа от gate на том же Z, вход только через gate.
- paths [откуда,куда,ширина=4] вдоль оси с зазором между краями. stairs в корне — такие же пары с одинаковым X от минимума Z верхнего этажа к максимуму Z следующего.
- groups [комната,mobId,число,необязательная?], до 6 групп и 12 врагов. landmarks [idol|tomb|chapel,x,z,y] вне пути. falls [x,z,высота,ширина] только у cistern, иначе [].

Из корня игры запусти [проверку связности](scripts/routes.mjs) и симуляцию, заменив ID карты.

```powershell
node --import tsx .agents/skills/arpg-terraces/scripts/routes.mjs ID
npm.cmd test -- terraces.test
```

Сверь обязательные лестницы с замыслом и проверь победу. Запусти `npm.cmd run dev` со свежей временной базой ARPG_DB, затем `node scripts/preview-terraces.mjs ID --save`. Осмотри обзор и floor-*.png в `artifacts/terraces/ID/`. Превью переносит героя. Пройди спуск и подъём, проверь переключение сцены на середине и обзор M только текущего этажа. Дай путь к лестнице и ссылку `http://127.0.0.1:5173/#/play/ID?mode=sandbox&class=witch`.
