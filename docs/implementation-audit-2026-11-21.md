# Аудит реализации Voxkera ARPG — 21.11.2026

**Вердикт: основа игры работает, но ни S1, ни S2 нельзя принять по спецификации. S3 реализован фрагментарно.** В проекте есть настоящая симуляция, интеграция Voxkera, редактор и сервер. Одновременно есть воспроизводимые ошибки основных механик и незавершённые продуктовые функции. Проходящие 118 тестов этого не опровергают: несколько приёмочных тестов обходят реальную игру через debug.

Источники требований: [SPEC.md](../../SPEC.md), [COMBAT_SYSTEM.md](../../COMBAT_SYSTEM.md). Для боя приоритет у COMBAT_SYSTEM §0.2. Параметры с пометкой PROPOSED считаются предложенной реализацией прототипа; отличия настройки баланса сами по себе не объявлены дефектами. S3/S4 не смешиваются с обязательствами S1/S2.

## Проверенная сборка и границы аудита

- Workspace: `D:\projeckt\PathOfBydlo`, приложение: `voxkera-arpg/`.
- В корне и в `voxkera-arpg` нет доступного Git-репозитория; baseline commit установить нельзя. Сохранены SHA-256 исходников, спецификаций, lockfile и manifest: [source-manifest.json](../artifacts/spec-audit/source-manifest.json).
- Node `v24.13.0`, npm `11.6.2`, TypeScript `5.9.3`, Babylon `7.54.3`. Фактический браузер проверки: Chromium `157.0.8103.79`.
- Voxkera: шесть локальных vendored tarball-пакетов `0.1.0`, `local-unreleased-artifacts`. Установка проверена по manifest/integrity; это не утверждение о текущих публичных npm-пакетах.
- Проверены исходники domain, simulation, content, dungeon, editor, client/input/presentation, server, web и существующих тестов. Выполнены дополнительные headless/HTTP/browser probes.
- Для HTTP и UI использовались отдельные временные JSON-БД. Существующий `data/db.json` в аудите не использовался для записи.
- Полное прохождение обычным игроком до победы без debug **NOT_RUN**. Проверены реальные движение, спавн встречи, базовые атаки, нанесение/получение урона, редактор и публикация через UI. Подмена победы использована только в отдельной проверке освобождения серверной сессии.
- Физический телефон, физический геймпад, целевой GPU, 20 рестартов приложения, сравнение replay Node/Chromium **NOT_RUN**. Эмуляция стиков проверяет код адаптеров, не аппаратную совместимость.

## Фактические проверки

| Проверка | Статус | Что доказывает |
|---|---|---|
| `npm.cmd run verify` | PASS | TypeScript, boundary lint, 16 файлов / 118 тестов |
| `npm.cmd run build` | PASS | Собирается production web; главный JS chunk около 1.86 MB до gzip |
| `npm.cmd run smoke:engine` | PASS | Шесть integrity-checked tarballs, реальные public APIs character/template/pose/geometry |
| `node scripts/engine-browser-smoke.mjs --output artifacts/spec-audit/engine` | PASS | 25 simulation actors, реальные модели/prefabs, движение/cast, три clean lifecycle cycles; software WebGL |
| `npm.cmd run e2e` | FAIL | `ERR_MODULE_NOT_FOUND`: отсутствует `tests/e2e/ugc-flow.ts` |
| `npx.cmd tsx scripts/audit-game.ts` | Выполнено; 17 FAIL поведения | Дополнительные целевые проверки, [headless-report.json](../artifacts/spec-audit/headless-report.json) |
| `npx.cmd tsx scripts/audit-browser.ts` | Выполнено; 1 PASS / 7 FAIL поведения | Production UI + реальные input adapters, [browser-report.json](../artifacts/spec-audit/browser-report.json) |
| `npm.cmd run typecheck` после добавления audit scripts | PASS | Диагностические скрипты проходят проверку типов |
| Чистый `npm ci` в новом каталоге | NOT_RUN | Текущая установленная среда и engine integrity проверены; чистая установка отдельно не доказана |

17 headless и 8 browser checks выбраны для проверки подозрительных мест. Это **не выборка для расчёта процента готовности** и не 24 независимых дефекта: часть проверок подтверждает одну причину на разных уровнях. Audit scripts сохраняют фактические результаты и завершаются с кодом 0 при успешном сборе отчёта; FAIL нужно читать в JSON. Они не подменяют существующий CI gate.

## Ошибки, которые необходимо исправить

P1 — ломает основную механику, доверенность рейтинга или публикации. P2 — существенный дефект управления, обратной связи, диагностики или lifecycle. Ниже только находки с конкретной причиной и проверкой; отсутствующие функции перечислены отдельно.

### F01 · P1 · Сервер принимает усиленный клиентом билд и навыки врагов

**Воспроизведение:** `duplicate-passives`, `enemy-skills-in-build`, `ranked-build-server-validation`. Отправка 200 копий `w.start` даёт 2120 HP вместо 130; API `/api/runs` отвечает 200. В том же билде принимаются `boss.mech.sector_slam`, `boss.mech.void_burst`, `boss.mech.radial_shards`.

**Причина:** [build.ts:110](../packages/game-domain/src/balance/build.ts#L110) использует Set для проверки связности, но resolver повторно применяет каждую запись исходного массива. Превышение бюджета — warning ([строка 152](../packages/game-domain/src/balance/build.ts#L152)), RunManager отбрасывает только error ([runs.ts:78](../apps/server/src/runs.ts#L78)). Нет player-allowed каталога навыков: исключается utility, но принимаются enemy active skills. Нет строгого runtime schema для всего PlayerBuildV1; HTTP использует cast `body.build as never`.

**Нужно:** server-owned допустимый профиль/кап билда, strict schema, уникальность пассивов/модификаторов и maxStacks, обязательный бюджет, разрешённый набор player skills. Свобода межклассовых билдов не означает доступ к внутренним навыкам босса. Тестировать через HTTP; сохранить корректные Druid→Witch комбинации.

### F02 · P1 · Hash опубликованной карты не фиксирует параметры боя

**Воспроизведение:** `catalog-hash-pins-skill-data`. При изменении урона базового снаряда `14 → 114` повторно вычисленный реальным модулем `catalogHash` остаётся `30c1ce21b221b784`; hash Crypt of Ashes остаётся `a3c74e766eda5e7e`.

**Причина:** [catalog.ts:299](../packages/game-content/src/catalog.ts#L299) хеширует только `Object.keys(skills)` и `Object.keys(statuses)`. Сами definitions, damage, duration и другие параметры не входят в hash. Сохранённая JSON-ревизия карты есть, но это не обеспечивает неизменность её боевых правил после обновления каталога.

**Нужно:** hash всего нормативного combat content, привязка к ruleset/tuning и версиям необходимых assets; хранение и загрузка версии каталога, с которой опубликована карта. Отдельная политика миграции старых ревизий по COMBAT §13.6. Проверка должна менять реальные параметры и проверять изменение hash, а не только его формат.

### F03 · P1 · Статусы не заканчиваются

**Воспроизведение:** `status-expiration`. `frozen` с duration=3 на tick 10 всё ещё имеет `remainingTicks:3` и блокирует действия.

**Причина:** [status.ts:81](../packages/game-simulation/src/status.ts#L81) проверяет `remainingTicks <= 0`, но нигде не уменьшает remainingTicks. DoT продолжает тикать, контроль, метки и debuffs сохраняются до иной очистки/смерти.

**Нужно:** единая конвенция истечения `[start,end)`, удаление истёкших статусов до чтения эффектов тика, тесты expiry/refresh/DoT/freeze и иммунитета после снятия. Нужен тест через обычное наложение статуса, а не только чистую функцию stacking.

### F04 · P1 · Комбо взрывается вокруг Ведьмы

**Воспроизведение:** `combo-at-marked-enemy`. Помеченный враг стоит на x=6, сосед на x=6.5, игрок на x=0. Событие ComboTriggered есть, но сосед сохраняет 1000 HP.

**Причина:** [combat.ts:626](../packages/game-simulation/src/combat.ts#L626) вызывает `applyAreaDamage(world, source, null, ...)`; функция ищет цели вокруг source. COMBAT §8.4 требует burst рядом с помеченным врагом.

**Нужно:** отдельный центр эффекта и отдельный damage owner/attribution; тест на дальнюю группу вне радиуса заклинателя и на отсутствие повторного рекурсивного burst. Наличие события ComboTriggered недостаточно для приёмки.

### F05 · P1 · Удержание touch/gamepad стика не обеспечивает движение

**Воспроизведение:** `touch-continuous-movement`, `real-touch-adapter-hold`, `real-gamepad-adapter-hold`. Первый sample возвращает x=1, следующий — x=0 при удерживаемом стике.

**Причина:** [keyboardMouse.ts:124](../packages/game-client/src/input/keyboardMouse.ts#L124) отправляет move каждый tick, включая нулевой. Touch и gamepad отправляют move только при изменении. [CompositeInput:22](../packages/game-client/src/input/index.ts#L22) сливает только команды текущего sample. На следующем тике остаётся нулевой move клавиатуры. PlayView всегда подключает все три источника.

**Нужно:** явная политика активного устройства либо хранение состояния каждого источника, согласованные continuous intents и release/disconnect. Проверить touch/gamepad удержание, отпускание и переключение устройства в реальном CompositeInput.

### F06 · P1 · Снаряды и зоны теряют множитель урона action

**Воспроизведение:** `projectile-action-multiplier`. При multiplier=3 ожидается 44.1, фактически 14.7.

**Причина:** actionRecord сохраняет multiplier, но [updateProjectiles:779](../packages/game-simulation/src/combat.ts#L779), попадание в destructible и [updateZones:867](../packages/game-simulation/src/combat.ts#L867) передают `damageMultiplier:1`. Это затрагивает skill modifiers и авторские damage multipliers для соответствующих типов атак; melee/disk и projectile/zone масштабируются по-разному.

**Нужно:** фиксировать resolved offensive snapshot в созданном projectile/zone; не зависеть от текущего билда и жизненного цикла caster. Парные тесты normal/boosted projectile, zone, boss/mob override и modifier penalty.

### F07 · P1 · Playtest gate подтверждает регистрацию вместо испытания

**Воспроизведение:** `publish-unplayed-map`: playtest HTTP 200, publish HTTP 200, runCount=0. В UI удалось скопировать карту, открыть playtest, сразу выйти и опубликовать revision 1.

**Причина:** [publishing.ts:169](../apps/server/src/publishing.ts#L169) сразу записывает playtest record и `lastPlaytestHash`; publish проверяет только эту запись и совпадение hash. Сгенерированные seeds не используются для симуляции/доказательства результата. Формулировки UI про «playtests pass» не соответствуют проверке.

**Нужно:** отделить начало теста от его результата, сохранять доказательство тестирования именно этой версии, определить необходимый успешный результат и много-seed validation. Это не обязательно должен быть ranked run, но авторский JSON/hash без игрового следа не доказывает испытание.

### F08 · P2 · Изменение aim в windup не меняет направление навыка

**Воспроизведение:** `retarget-during-windup`. Basic с allowRetarget сначала направлен по +x; aim до active изменён на +z. Снаряд всё равно летит по +x.

**Причина:** [actions.ts:187](../packages/game-simulation/src/actions.ts#L187) фиксирует aimPoint/direction при старте, `advanceActions` их не обновляет. `StageRules.allowRetarget` вычисляется, но не применяется к action. Требования COMBAT §5.1–5.2 и свойства самого контента расходятся с поведением.

**Нужно:** применять retarget только в разрешённых фазах, после spawn сохранять fixed trajectory; телеграф должен показывать окончательную геометрию.

### F09 · P2 · Knockback притягивает цель

**Воспроизведение:** `knockback-away`. Игрок (0,0), враг (0,2); направление knockback `(0,-1)`.

**Причина:** [combat.ts:506](../packages/game-simulation/src/combat.ts#L506) повторно использует вектор source-target, вычисленный для защиты/угла блока. Для отбрасывания требуется противоположное направление. Сам movement правильно добавляет переданный вектор.

**Нужно:** направление target-source; тест расстояния после удара с препятствиями, а не только наличия компонента knockback.

### F10 · P2 · Отменённый cast сохраняет телеграф

**Воспроизведение:** `cancel-removes-telegraph`. После dodge в том же тике остаётся одна active telegraph, события только ActionCancelled/DodgeStarted, TelegraphEnded отсутствует.

**Причина:** [cancelAction:572](../packages/game-simulation/src/combat.ts#L572) очищает action, но не telegraphsActive. Успешное окончание в `advanceActions` делает очистку, отмена её обходит. Renderer удаляет визуал лишь по исходному времени истечения. COMBAT §18.2 требует убирать warning при cancellation/death.

**Нужно:** единый lifecycle telegraph при cancel/stagger/death/reset, проверка событий и мешей. Дополнительно код renderer фиксирует геометрию предупреждения при создании, хотя часть атак следует за caster; соответствие предупреждения фактическому сектору требует отдельного visual regression.

### F11 · P2 · Нет автопаузы при потере фокуса

**Воспроизведение:** `auto-pause-on-blur` в production browser. За 350 ms после blur tick вырос `42 → 63`, pause plate не появилась.

**Причина:** [keyboardMouse.ts:45](../packages/game-client/src/input/keyboardMouse.ts#L45) очищает клавиши/мышь, PlayView не останавливает simulation по blur/visibilitychange. COMBAT §2.4 требует auto pause в локальном S1.

**Нужно:** остановка fixed tick и таймера, сброс accumulator и всех удерживаемых intents, release controls при pointercancel/background. Отдельная явная политика ranked pause/heartbeat.

### F12 · P2 · Touch HUD не предоставляет все обязательные действия

В [TouchControls.tsx](../apps/web/src/components/TouchControls.tsx) только Tonic, Bolt, три skills, Roll, Pause. Нет sprint и доступных текущему билду guard/parry. Нет ground-target drag placement; метод `setAimPoint` не подключён к этому UI. `touch-sprint-control` и `touch-guard-parry-controls` подтверждают отсутствие кнопок.

`touch-sprint-release` также показывает, что [TouchInput:75](../packages/game-client/src/input/touch.ts#L75) умеет посылать enabled:true, но не release=false для sprint/guard. При подключении этих действий без исправления они будут залипать. На скриншоте 844×390 touch-кнопки перекрывают обычный skill HUD; health panel пересекается с move stick.

**Нужно:** законченный touch layout, все команды без клавиатуры, полноценный release lifecycle и placement. Затем физическое устройство и замеры задержки/кадров.

### F13 · P2 · Split Bolt не добавляет снаряд

**Воспроизведение:** `split-bolt-adds-projectile`: modifier даёт multiplier 0.85, но projectile count остаётся 1.

**Причина:** [modifiers.ts:111](../packages/game-domain/src/balance/modifiers.ts#L111) обновляет volley только если у исходного skill уже был volley. У базового Void Bolt его нет. Для навыков с существующим volley resolver начинает extraProjectiles с 1, что тоже требует проверки семантики «добавить» против «заменить».

**Нужно:** считать количество от исходного count/default=1 и формировать валидный volley для одиночного projectile. Penalty должна реально доходить до projectile damage — см. F06.

### F14 · P2 · State checksum не покрывает состояние, влияющее на следующие тики

**Воспроизведение:** `checksum-includes-future-driving-state`: изменение moveIntent оставляет hash `39445a7ac88c798b` прежним.

**Причина:** [snapshot.ts:142](../packages/game-simulation/src/snapshot.ts#L142) не хеширует moveIntent, velocity, aim, dodge state, projectile direction/lifetime, большую часть scheduler/AI state и очередь команд. Это не опровергает повторяемость уже проверенного trace, но такой hash недостаточен для проверки полного состояния и раннего поиска рассинхронизации.

**Нужно:** определить нормативный сериализуемый sim state и checksum над ним; отдельно проверять изменение каждого влияющего на будущее поля и replay в Node/Chromium.

### F15 · P2 · Завершённые серверные забеги удерживают живую симуляцию

**Воспроизведение:** `finished-session-disposed`: после finalize `getSimulation(runId)` всё ещё возвращает объект.

**Причина:** [runs.ts:270](../apps/server/src/runs.ts#L270) сохраняет результат, но не делает dispose/delete. В abandon это есть. Растут `sessions` и `lastRewards`; нет lifecycle timeout/квоты активных сессий. Каждая live session удерживает entities и накопленные combat collections.

**Нужно:** финальный snapshot/result обслуживать из durable store, закрывать живую sim, добавить expiry/лимит активных сессий и cleanup при shutdown. Отдельно ограничить/очищать hitLog/actionRecords/order при долгой игре; текущий тест стабильного entity count этого не проверяет.

## Что присутствует, но ещё не является готовой функцией

| Область | Фактическое состояние | Требование и вывод |
|---|---|---|
| Авторизация | Три demo identity; любой передаёт публичный userId и получает token. Так это прямо названо в Login UI. `real-authentication` возвращает HTTP 200 без секрета | Это сознательная demo-заглушка, а не завершённая авторизация S2. Отдельного production auth режима нет. Для общего сервиса нужны реальные независимые аккаунты/сессии |
| Дерево и сборка героя | Есть 15 passive definitions, modifiers и resolver. PlayView всегда вызывает default `buildForClass` | Нет пользовательского выбора пассивов, смены loadout/supports и сохранения билда. Данные дерева не равны работающему дереву |
| Прогрессия | `level=10` в demo build, profile сам обозначает persistent progression как S3 | Нет сквозной XP/level progression и inventory/equipment системы |
| Классы | Три внешности и profiles, у Друида свой basic/roots, у Ranger basic/volley; остальные слоты частично Witch | Это частичный контент трёх классов. У Друида нет трансформаций/форм, у Ranger нет полного набора оружия и соответствующих механик S3 |
| Боссы 4×9 | Четыре archetype definitions по девять ability IDs; выбор трёх и pool validation есть | Все четыре используют одни и те же девять `boss.mech.*`, меняя параметры/разрешённые типы. Полное разнообразие и проверка каждого набора не доказаны; объявлять «36 уникальных готовых атак» нельзя |
| Ресурсы | Две числовые шкалы, costs, basic-hit grants | Профили названы essence/primalCharge/focus, но secondary cost общий; нет явного resource conversion/generation contract для чужого ресурса. Пассивный mana/shield regen в tick отсутствует; это разрыв с предложенной моделью COMBAT §9.1/§10.4 |
| Penetration | Есть pure damage formula и unit test | Runtime hit всегда начинает с EMPTY_SCALING и не получает penetration из resolved player skill/build. Поддержка формулы есть, доступной игровой механики пробивания нет |
| Настройки UGC боя | Можно выбрать boss/type/skills, mob/count/готовую spawn zone и map rules; schema знает часть multipliers | Нет editor controls HP/damage/speed/resists; у мобов нет author-selectable damage type в schema. У boss resistanceDelta при compile всегда `{}`. Автор не может настроить весь подтверждённый COMBAT §13.1 набор |
| Геометрия редактора | Prefabs, сетка, вращение, spawn/exit, undo/redo, save, diagnostics | Только один `crypt-small-v1`; enemy spawn меняется выбором фиксированной zone, произвольной перестановки зон нет. Выбор шаблона/размера из SPEC §2.2/§5.3 не реализован |
| Difficulty/reward | Статическая эвристика, tier check, server grants, first-clear records | Нет scripted multi-build/multi-seed проверки. Static score не учитывает в полном объёме compiled enemy overrides, скорость/резисты/DPS/временную динамику hazards. Список seeds при playtest сам по себе не dynamic validation |
| Авторские цепочки/артефакты | Косметические reward definitions и список grants в profile | Нет AuthorChain/edges, ключей/условий перехода, использования артефакта в следующей карте |
| Рейтинги | Оценки карт, статистика авторов, leaderboard авторов/карт | Нет полноценного рейтинга игроков. Метрика uniqueClears автора сворачивает пользователей по всем его картам и не равна количеству уникальных player×map completions |
| Модерация | unlisted в модели данных | Нет пользовательских жалоб и рабочего moderation workflow; это часть требований платформы/S3 |
| Представление | Реальные Voxkera assets, animation bridge, VFX, HUD | Нет игрового tutorial из SPEC §7. Нет audio feedback, настроек accessibility/quality в UI. PlayView всегда задаёт quality='high'; onDebug — пустая функция, F3 overlay из COMBAT §19.2 отсутствует |
| Телеметрия | Базовые counters/hashes, отдельный engine smoke report | Нет полного CPU/GPU/AI/nav/latency dashboard и реальных device profiles. `damageTakenByType` при mixed hit прибавляет весь урон каждому типу; comboDamageContribution не заполняется |
| Документация | engine-integration.md и TODOS.md | Нет README, implementation-status.md и заявленных ADR/acceptance evidence. TODOS остаётся почти полностью незакрытым и ссылается на отсутствующие `docs/SPEC.md`, `docs/COMBAT_SYSTEM.md`; реальные спецификации находятся на уровень выше |

## Матрица 32 подтверждённых решений

PASS ниже означает подтверждённую узкую часть в проверенном окружении; PARTIAL — каркас/часть реализации без полной приёмки; FAIL — доказанное нарушение. Это статусы требований, не проценты продукта.

| № | Решение COMBAT §0.1 | Статус | Основание |
|---|---|---|---|
| 01 | Методичный бой/позиционирование | PARTIAL | Action phases есть; feel/баланс не принят, F03/F04/F09 |
| 02 | WASD + мышь | PASS | Реальный browser movement/basic/hit; headless manual aim |
| 03 | Полностью ручной aim | PARTIAL | Auto-target игрока не найден; F08 ломает разрешённый retarget |
| 04 | Движение зависит от навыка | PARTIAL | Stage move rules есть, hard-lock/slow интеграция повреждается F03 |
| 05 | Фиксированная изометрия | PASS | Orthographic camera, inputs.clear, browser screenshot |
| 06 | ПК + gamepad + mobile | FAIL | F05/F12, физические устройства NOT_RUN |
| 07 | Бесплатный dodge без CD | PASS | Tuning/actions, существующие dodge tests |
| 08 | Dodge прерывает атаки | PARTIAL | Отмена action работает; F10 оставляет ложный warning |
| 09 | Нет общей stamina | PASS | В state/action model нет stamina |
| 10 | Walk/sprint/roll | PARTIAL | Desktop есть; sprint недоступен touch |
| 11 | 3–4 active slots | PASS | 3 active + отдельные basic/roll/heal |
| 12 | Системные комбинации | FAIL | Mark/consume/event есть, центр burst неверен, F04 |
| 13 | Passive tree + skill modifiers | PARTIAL | 15 definitions, нет рабочего build UI; F01/F06/F13 |
| 14 | Межклассовая свобода | PARTIAL | Другие player skills принимаются; нет полноценного resource conversion/условий |
| 15 | Mana + уникальный ресурс | PARTIAL | Две шкалы есть, generation semantics упрощены |
| 16 | Ресурсы/cooldowns навыков | PARTIAL | Cost/cooldown/actions есть; нет полной валидации эффектов modifiers |
| 17 | Basic восстанавливает ресурс | PASS | Actual-hit grants, oncePerAction, существующие tests; это не проверка общего баланса |
| 18 | Восемь самостоятельных damage types | PASS | Enum, resistances, component damage formula и unit tests |
| 19 | Penetration/множители/debuffs | PARTIAL | Pure math есть; F06, F03; penetration не подключён к gameplay build |
| 20 | Полный stagger только босса | PASS | Boss gauge/duration/immunity, отдельный mob hit reaction, tests |
| 21 | HP/armor/resist/roll/block/parry/shield | PARTIAL | Слои есть, нет экипировки/полного resource lifecycle; touch defense отсутствует |
| 22 | Статусы/проклятия/метки | FAIL | F03 — бессрочные effects |
| 23 | Сценарий 10–25 врагов | PARTIAL | Engine fixture 25 PASS; playable template cap=12; реальные профили NOT_RUN |
| 24 | Тактический AI | PARTIAL | Melee approach/flank, ranged kite/LOS, zone avoidance; полноценный narrow-passage/load acceptance отсутствует |
| 25 | Boss DPS/мощные навыки | PARTIAL | Фазы/stagger/выбор атак есть; боевой баланс и полный run не приняты |
| 26 | Читаемые предупреждения | FAIL | F10, неполная geometry/lifecycle связь, audio отсутствует |
| 27 | Ограниченные попытки | PASS | Три смерти → defeat, boss/reset code и tests; checkpoint UX отдельно не принят |
| 28 | Авторские caps HP/damage/speed/resists | PARTIAL | Schema/compile частично есть, UI и часть настроек отсутствуют, F06 |
| 29 | Автор предлагает/server утверждает reward | PARTIAL | Server reward policy есть, F01/F07 и неполный difficulty validation |
| 30 | Декларативные правила без user code | PASS | Approved rule IDs, strict schema, bounded numeric params, неизвестные поля отклоняются |
| 31 | Solo | PASS | Один player в session, multiplayer entities не требуется |
| 32 | Knockback/collisions/destructibles | PARTIAL | Swept geometry/destruction работают в tests; F09 |

## Приёмка по этапам

| Этап | Вердикт | Что мешает принять |
|---|---|---|
| S0 | Технический consumer PASS; документальная приёмка PARTIAL | Сцена/герой/ввод работают, engine smoke PASS; нет Git baseline/полного implementation-status |
| S1 | FAIL | F03/F04/F06/F08/F09/F10/F11, неполный пользовательский build/resource слой; отсутствуют полный обычный clear и измеренная приёмка на целевом железе |
| S2 | FAIL | F01/F02/F05/F07/F12/F15, demo auth, неполный editor tuning/validation, сломанный E2E entrypoint, device gates |
| S3 | NOT_IMPLEMENTED целиком | Есть заготовки классов/боссов/рейтингов; нет требуемой прогрессии, форм Друида, inventory, author chains, полной модерации |
| S4 | DEFERRED | Не оценивается как долг S1/S2 |

## Почему существующие тесты создают завышенное впечатление

1. [flow.test.ts:13](../packages/game-simulation/test/flow.test.ts#L13) очищает комнаты через teleport и debug.kill. Проверяет переходы encounter, но не возможность выиграть бой обычными действиями.
2. [ugc.test.ts:248](../tests/integration/ugc.test.ts#L248) выдаёт победу, вызвав серверные debug.spawnBossNow/debug.kill. Это полезный unit/integration тест выдачи награды, но не полная проверка «второй игрок прошёл карту».
3. Combo test ставит врага близко к игроку и проверяет событие/уменьшение HP. Неправильный центр burst остаётся незаметным.
4. Нет tests input composition при удержании стика, expiry status, увеличении числа projectile модификатором или изменении combat data при том же ID.
5. Determinism replay tests подтверждают одинаковый результат одного trace на Node. Они не доказывают полноту stateHash и отсутствие одинакового hash у состояний с разным будущим.
6. Engine browser smoke имеет корректно описанные границы: он сам debug-spawn'ит 25 актёров и не проверяет весь UI/UGC. Его PASS нельзя расширять на готовность игры.

## Порядок исправления и критерии повторной проверки

1. **Восстановить боевой S1:** F03/F04/F06/F08/F09/F10, проверить отмены/телеграфы/статусы через обычные команды. Для каждой найденной ошибки добавить поведенческую regression-проверку в основной test suite.
2. **Закрыть доверенность данных:** F01/F02, strict build/DTO schemas, player skill whitelist без class lock, полные content hashes и pinned catalog revision. HTTP tests должны отвергать повторные passives/forged builds; изменение любого нормативного параметра должно менять hash.
3. **Доказать один обычный clear:** seeded trace только CombatCommand, без teleport/kill/forceOutcome. Проверить 2 типа mobs, boss 3 attacks, combo, heal/secondary, 3 deaths/reset; затем повторить в браузере с обычным UI. Сохранить trace, результат и screenshot/video.
4. **Довести ввод/UX:** F05/F11/F12, touch/gamepad release/switch, читаемый landscape HUD, настройки quality/accessibility. Принять физический телефон/геймпад и измерить задержку/кадры.
5. **Замкнуть UGC S2:** F07, реальные auth/accounts, недостающие combat controls/limits, dynamic difficulty validation, lifecycle F15. Восстановить настоящий browser E2E: автор меняет карту → сохраняет/валидирует/тестирует → публикует → другой аккаунт проходит → reward once → автор видит статистику.
6. **После приёмки S1/S2 расширять S3:** build UI/tree, XP/inventory/forms, разнообразие классов/боссов, chains/artifacts, player ranking/moderation. Не считать эти функции выполненными по наличию types/catalog entries.

Полная перепись проекта не обоснована этим аудитом: чистые package boundaries, большая часть geometry, damage math, seeded sim и реальная Voxkera integration уже полезны. В первую очередь нужны исправления связей между подсистемами и честная сквозная приёмка.

## Артефакты и воспроизведение

Из `D:\projeckt\PathOfBydlo\voxkera-arpg`:

```powershell
npm.cmd run verify
npm.cmd run build
npm.cmd run smoke:engine
npx.cmd tsx scripts/audit-game.ts
npx.cmd tsx scripts/audit-browser.ts
node scripts/engine-browser-smoke.mjs --output artifacts/spec-audit/engine
```

Audit scripts: [audit-game.ts](../scripts/audit-game.ts), [audit-browser.ts](../scripts/audit-browser.ts). Browser script использует уже собранный production `apps/web/dist` и сам поднимает временные API/preview. На машине нужен установленный Playwright Chromium либо Chrome channel. Временные БД сохранены в системном temp для проверки; настоящие токены в отчёты не выводятся.

Доказательства: [headless JSON](../artifacts/spec-audit/headless-report.json), [browser JSON](../artifacts/spec-audit/browser-report.json), [engine lifecycle JSON](../artifacts/spec-audit/engine/browser-report.json), [source hashes](../artifacts/spec-audit/source-manifest.json).

Скриншоты: [атлас](../artifacts/spec-audit/atlas.png), [игра desktop](../artifacts/spec-audit/game-desktop.png), [контакт с мобами](../artifacts/spec-audit/combat-desktop.png), [touch landscape 844×390](../artifacts/spec-audit/game-mobile-landscape.png), [редактор](../artifacts/spec-audit/editor.png).
