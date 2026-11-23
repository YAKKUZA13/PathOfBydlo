# Состояние реализации — 22.11.2026

Основание: [SPEC.md](../../SPEC.md), [COMBAT_SYSTEM.md](../../COMBAT_SYSTEM.md),
[исходный аудит](implementation-audit-2026-11-21.md). Исходный аудит сохранён
как история: его FAIL относятся к проверенной тогда версии.

Реализованы отсутствовавшие функции S1–S3 и устранены F01–F15. Пользовательский
интерфейс переписан: атлас, аккаунты, профиль, редактор, рейтинги, настройки и HUD.
Убраны прежние декоративные слои; используются общие поля, панели, состояния
загрузки/ошибок, нормальные размеры элементов и адаптивная раскладка. Проверенная
программная реализация не заменяет приёмку управления и производительности на
физических устройствах.

## Что изменилось после аудита

| Область | Реализация | Проверка |
|---|---|---|
| F01: доверенные сборки | Строгая структура, уникальность, бюджет, player skill allowlist, уровень и владение экипировкой/ключами | `platform.test.ts`, `audit-regressions.test.ts` |
| F02: неизменность боя | Полные skill/status definitions, tuning, assets, manifest в hash; сохранение каталогов и загрузка закреплённой версии | `catalog.test.ts`, `platform.test.ts`, UGC E2E |
| F03: сроки статусов | Истечение до intent/actions, reapplication immunity, mana/shield regen | `audit-regressions.test.ts`, combat tests |
| F04: комбо | Взрыв вокруг помеченной цели, правильная атрибуция и contribution | Regression и обычный победный trace |
| F05/F11/F12: ввод | Состояния источников ввода, release/disconnect/reset, focus pause, полный touch HUD, drag-cast, дальность точки геймпада, remapping | Input/gamepad tests, production UI smoke |
| F06/F08/F09/F10/F13 | Offensive snapshot для длительных атак, retarget в windup, корректный knockback, очистка предупреждений, Split Bolt | Combat/contact/regression tests |
| F14: checksum | RNG, queued commands, intent, ledger, cooldown, эффекты, encounter/rule runtime | Node replay и Node/Chromium comparison |
| F15: lifecycle | Удаление завершённой симуляции, idempotent result/abandon, idle expiry, лимит активных забегов, освобождение при shutdown | API tests и 20 renderer cycles |
| Аккаунты | Регистрация, пароль, истечение/отзыв сессии; demo auth только явно | Account integration tests и browser registration |
| Герой | XP/уровни, сохранённые сборки классов, 15 пассивов, supports, инвентарь, оружие/броня/талисман, penetration | Build/class tests, profile UI, E2E persistence |
| Ресурсы и свободные сборки | Essence/primal/focus; чужой secondary требует утверждённой конверсии | `classes-lifecycle.test.ts` |
| Контент S3 | Формы медведя/волка с моделями и механикой; лук/арбалет/копьё; 4×9 boss skill definitions, выбор трёх | Catalog/class tests, 40 renderer form switches |
| Временный прогресс | За комнату +5% урона до +15%, восстановление 10% маны; сброс с новым забегом | Simulation snapshot и command-only clear |
| Редактор | Три размера шаблона, авторские spawn zones, enemy/boss HP/damage/speed/resists/type, безопасные rules, undo/redo, camera controls | Schema/validator/editor tests, editor screenshot |
| Публикация | Серверная победа точного черновика + шесть class/seed trials; неизменяемая ревизия | UGC E2E, запрет незавершённого playtest |
| Награды и цепочки | First-clear cosmetic, XP, ключи; выбор косметики; цепочки автора и проверяемый доступ к шагу | Reward/chain tests, E2E |
| Рейтинги и модерация | Игроки/авторы/карты, оценки после clear, жалоба → решение → скрытие/восстановление | Platform tests и browser pages |
| Представление | Подсказки, звуковая обратная связь, quality/reduced motion, dev-only F3; production без debug mutations | Production UI smoke и renderer fixture |

36 boss skills используют девять общих семейств механик с отдельными параметрами,
геометрией, статусами и залпами архетипов. Это не заявление о 36 независимых
боевых алгоритмах. Автоматические испытания показывают исход каждого бота;
победа всех ботов не является условием публикации. Серверная победа автора и
статические ограничения обязательны.

## Матрица решений COMBAT §0.1

`PASS` здесь относится к указанной проверке кода, а не к субъективному качеству
баланса или замеру на недоступном телефоне.

| Решения | Код | Проверенное основание |
|---|---|---|
| 01, 04: timing/positioning/commitment | PASS | Phases, movement locks, обычный clear; feel требует игровой оценки |
| 02, 03, 05: WASD, manual aim, isometry | PASS | Browser smoke, aim/camera/retarget tests |
| 06: desktop/gamepad/mobile | PASS по адаптерам; устройства NOT_RUN | Desktop Chromium, landscape UI, gamepad emulation/release |
| 07–10: dodge/cancel/no stamina/walk/sprint | PASS | Movement/combat/input tests |
| 11–17: slots/combo/tree/free build/resources/basic | PASS | Три active, tree UI, conversion, hit-ledger tests, clear с тремя навыками |
| 18–22: damage types/penetration/stagger/defense/status | PASS | Damage/status/combat/class tests |
| 23: 10–25 врагов | PASS по лимиту и рендереру; device FPS NOT_RUN | Шаблоны до 25, fixture с 25 реальными актёрами |
| 24–27: AI/boss/telegraphs/attempts | PASS по сценариям | LOS/kiting/phase/stagger/reset tests, victory trace |
| 28–30: caps/reward/safe rules | PASS | Strict schema, validation, authority checks и UGC E2E |
| 31, 32: solo/knockback/collisions/destructibles | PASS | Session ownership, contact, reset/destruction tests |

## Выполненные проверки

| Проверка | Результат | Артефакт |
|---|---|---|
| TypeScript + dependency boundaries | PASS | `artifacts/acceptance/verify.log` |
| Unit/integration | PASS: 139 тестов, 21 файл | `artifacts/acceptance/verify.log` |
| Production build | PASS | `artifacts/acceptance/build.log` |
| Prettier | PASS | `artifacts/acceptance/format-check.log` |
| Engine integrity/public APIs | PASS: шесть tarball | `artifacts/acceptance/engine.log` |
| Dev F3 / profiler | PASS: очередь, фаза, геометрия, LOS, AI/rules/resists, история шага и CPU; GPU только при наличии timer query | `artifacts/acceptance/debug/report.json` |
| Новый интерфейс desktop/mobile | PASS, без page errors | `artifacts/acceptance/ui/report.json`, screenshots |
| Обычный clear без debug | PASS: seed 42, 6804 тика, 0 смертей, 7 kills, все три навыка, 5 combo | `artifacts/acceptance/run.json`, `trace.json` |
| Node ↔ Chromium replay | PASS: 6804 тика, 20993 команды, 23 совпавших checkpoint | `artifacts/acceptance/replay/report.json` |
| Renderer lifecycle | PASS: 20 restart cycles, 25 actors, 40 form switches, ноль scene resources после disposal | `artifacts/engine-consumer/browser-report.json` |
| Два аккаунта → публикация → clear → reward once → restart | PASS | `artifacts/acceptance/ugc/report.json` и traces |

E2E использует фиксированные тестовые ID/seed и исходную сборку при повторном
clear; рабочие аккаунты получают случайные ID. Бой выполняется обычными командами
на сервере, сверяется с локальным реплеем. Отдельные unit tests переходов состояния
по-прежнему используют debug fixtures; их нельзя выдавать за обычное прохождение.

## Открытые условия приёмки

- **NOT_RUN:** физический телефон 6–7", notch/gesture interruptions, реальный
  геймпад, измеренные input latency/FPS/GPU memory на целевых устройствах.
- **NOT_RUN:** пользовательская оценка баланса, сложности и удобства новых экранов.
- Публичное развёртывание и работа нескольких API-процессов не проверялись.
  JSON-хранилище рассчитано на один локальный процесс.
- S4 остаётся будущим развитием: пользовательские модели, кооператив, масштабное
  хранение/рекомендации/streaming. Они не объявлены выполненными.

Команды повторения и порядок запуска приведены в [README](../README.md),
решения по данным и серверу — в [ADR](architecture-decisions.md).

TTK мобов/босса, длительности фаз, secondary overflow, источники урона и последняя причина смерти сохраняются как детерминированные боевые показатели. CPU/AI/nav timings живут отдельно от checksum и не влияют на результат реплея. `sourceAssetBytes` в profiler — размер сериализованных исходных assets, а не заявленный расход GPU-памяти; неподдерживаемый GPU timer возвращает `null`.
