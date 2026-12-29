# Боевое подземелье по заданию агента

Из корня репозитория с Node.js 24 и установленными зависимостями запустите
`node_modules/.bin/tsx scripts/generate-dungeon.ts`. CLI читает один JSON из
stdin (также `-`) или по единственному пути к файлу. На выходе — обычный
`DungeonDefinitionV1`, который принимает `parseValidateCompile(json, CONTENT_CATALOG)`.

## Пример задания

> Создай «Ледяной дозор» в малом склепе с seed 42. Нужны три боя по три
> противника и босс frost-warden. Лимит сложности 80. Сохрани JSON только
> после успешной проверки. Сообщи хеш ревизии и доступность выхода.

```bash
node_modules/.bin/tsx scripts/generate-dungeon.ts > dungeon.tmp.json <<'JSON' && mv dungeon.tmp.json dungeon.json
{
  "title": "Ледяной дозор",
  "seed": 42,
  "theme": "glacier",
  "templateId": "crypt-small-v1",
  "encounterCount": 3,
  "packSize": 3,
  "maxBudget": 80
}
JSON
```

Для повторного запуска из сохранённого задания используйте
`node_modules/.bin/tsx scripts/generate-dungeon.ts request.json`.
При одинаковом запросе, коде и каталоге вывод воспроизводится побайтно.

## Параметры

| Поле             | Допустимые значения                                                                     |
| ---------------- | --------------------------------------------------------------------------------------- |
| `seed`           | Обязательное целое 0…2147483647 в пределах V1                                           |
| `theme`          | Обязательно `glacier` (frost-warden), `furnace` (ember-widow) или `grove` (bone-tyrant) |
| `templateId`     | `crypt-small-v1` по умолчанию, также `crypt-wide-v1` и `crypt-long-v1`                  |
| `title`          | 1…80 символов после удаления пробелов по краям. По умолчанию название экспедиции        |
| `encounterCount` | Целое 1…4, по умолчанию 3. Босс отдельно                                                |
| `packSize`       | Целое 1…6 для каждой волны. Без этого поля численность задаёт экспедиция                |
| `maxBudget`      | Число больше 0 и не выше 120. По умолчанию предел оценки игры 120                       |

Неизвестные поля и числа в строках отклоняются. При успехе код выхода 0,
в stdout только определение, в stderr одна строка JSON с `dungeonRevisionHash`,
`difficulty`, `reachability` и предупреждениями. При ошибке код 1, stdout пуст,
в stderr JSON с `ok: false` и массивом `diagnostics` с кодами и JSON Pointer.
Например, при `DIFFICULTY_BUDGET` уменьшите `packSize` или `encounterCount`.
Лимит проверяется после компиляции, генератор сам не сокращает волны.

В TypeScript вызовите `generateDungeon(request, CONTENT_CATALOG)` из
`@arpg/game-dungeon`. При `result.ok` доступны `definition`, `compiled`,
`reachability` и `diagnostics`. Сериализуйте только `definition`.

## Границы первой версии

`generateExpedition` задаёт состав и порядок групп, размеры и ориентиры комнат,
босса и три способности. Генератор размещает группы и укрытия в двух залах
перед ареной выбранного склепа. Геометрия коридоров и `environment.themeId`
принадлежат шаблону склепа. Временный шаблон экспедиции не нужен при загрузке.
Действуют обычные последовательные волны V1, стандартные множители и награда
`standard`. Черновик не публикуется и не добавляется в каталог.

Проверка доступности охватывает зоны боя, арену и выход от точки старта.
Статическая оценка сложности не гарантирует победу конкретного персонажа.
Тесты запускаются из корня командой
`node_modules/.bin/vitest run packages/game-dungeon packages/game-simulation/test/expedition.test.ts`.
