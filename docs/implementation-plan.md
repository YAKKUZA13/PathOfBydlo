# Реализация спецификации

Запрос владельца 21.11.2026: реализовать всё отсутствующее из аудита и спецификаций S1–S3. Источник требований: ../../SPEC.md и ../../COMBAT_SYSTEM.md; для боя приоритет у последнего. S4 остаётся последующим развитием. Существующие сохранения не удалять; несовместимые content revisions сохранять явно.

## Последовательность и приёмка

- [x] 1. Боевые дефекты F03/F04/F06/F08/F09/F10/F13/F14: expiry, combo geometry, offensive snapshots, retarget, knockback, cancellation, modifiers, complete checksum; regression tests.
- [x] 2. Доверенные данные F01/F02/F15: strict builds, полный catalog/ruleset hash, pinned catalog, завершение/expiry сессий, транзакции, server progression/ownership.
- [x] 3. Ввод F05/F11/F12: active-device composition, focus pause, release, touch layout/ground placement/all commands, rebinding, quality/accessibility.
- [x] 4. S1 acceptance: обычный seeded command-only clear, death/reset, 20 scene cycles, cross-runtime replay, telemetry/audio/tutorial/debug в dev.
- [x] 5. Аккаунты/профили: регистрация/password auth/logout/expiry, persistent builds/tree/modifiers, XP/levels/inventory/equipment и ресурсные условия без class locks.
- [x] 6. S3 content: формы Друида, оружие Ranger, отдельные boss skills, run-local bonuses.
- [x] 7. UGC: combat authoring caps, templates/spawn authoring, multi-seed/build validation, completed-playtest evidence, chains/keys/artifacts, reviews/player/author ratings/moderation.
- [x] 8. Полный browser E2E с двумя аккаунтами, reward once, reload/pinning, renderer/device gates; README/ADR/current implementation-status.

Проверять каждый блок appropriate tests/typecheck; после интеграции verify/build/engine/browser/E2E. PASS означает выполненную проверку, NOT_RUN — недоступное физическое устройство, BLOCKED — внешний обязательный gate. Не объявлять полную готовность по definitions или debug-победам.

## Решения по реализации

- Поддерживать чистую simulation/domain и публичные vendored engine artifacts.
- JSON store остаётся single-process persistence; запись с rollback и атомарной заменой. PostgreSQL не требуется для локального запуска.
- Все награды/XP/unlocks/build entitlements и результаты авторских playtests принадлежат серверу.
- Локальный sandbox без persistent rewards. Старые demo identities доступны только при явном demo mode; обычный режим — реальные локальные аккаунты с password hashes.
- Подробный исходный аудит не переписывать: новые результаты фиксировать в implementation-status.md.

## Завершённая программная проверка

Результаты и ограничения приёмки: [implementation-status.md](implementation-status.md). Проверки физических устройств и субъективного баланса остаются NOT_RUN и не скрываются отметками реализации кода.
