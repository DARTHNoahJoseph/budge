# Budge 2 — Phase 1: Foundation — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Budge 2 opens on the founder's iPhone in Expo Go: launch is the ground color with the breathing orb, three native tabs switch, light/dark/true-black and Dynamic Type work, the orb's tap/hold gestures work, and a local SQLite store with undo and drafts sits underneath — with Budge's 112 logic tests plus the new ones green.

**Architecture:** Expo SDK 57 app in `~/Documents/budge-2`. Pure code (`src/logic/`, `src/design/` tokens, `src/data/` except the Expo adapter) has no React/Expo imports and is tested on Node's test runner, using Node's built-in `node:sqlite` as the database in tests. The app talks to SQLite through one small synchronous `Sql` interface with two adapters (Node for tests, `expo-sqlite` for the app).

**Tech Stack:** Expo SDK 57, React Native 0.86.3, React 19.2.3, TypeScript ~6.0.3, expo-router ~57.0.25 (native tabs), react-native-reanimated 4.5.1 + react-native-worklets 0.10.1, react-native-gesture-handler, react-native-svg, expo-sqlite, expo-haptics, expo-symbols, expo-glass-effect, expo-font + @expo-google-fonts/rubik + fraunces. Node 25 (`node:sqlite`) for tests.

**Spec:** `docs/superpowers/specs/2026-10-09-budge-2-design.md` (read §1, §2, §3.2, §4). Research: `docs/research/2026-10-09-great-apps-catalogue.md`.

## Global Constraints

- App name **Budge 2**, slug `budge-2`, scheme `budge2`, bundle id / package `com.darthnoahjoseph.budge2`. Dev server port **8082**.
- Never read from, write to, or import from `~/Documents/budge-app` at runtime or in code. Task 2 *copies* files once.
- No network, no backend, no analytics, no model calls. Nothing leaves the phone.
- `react-native-worklets` must resolve to **0.10.1** everywhere (`npm ls react-native-worklets`).
- Every native module must be included in Expo Go for SDK 57; install only with `npx expo install`.
- Copy rules (from Budge README): nothing scores the user; no copy implies doubt; no "push through"; light in delivery, heavy in substance.
- No spinners anywhere (spec Q1).
- Haptics only from the five-name vocabulary: `select`, `light`, `medium`, `success`, `warning`.
- Motion only from the two springs `snappy` and `calm`; Reduce Motion → crossfade (`CROSSFADE_MS`).
- Touch targets ≥ 44 pt.
- Checks before every commit: `npm test`, `npx tsc --noEmit`, `npx expo-doctor`, `npx expo export --platform ios --output-dir "$TMPDIR/b2-export"` (then delete that folder).
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **A write fails** (disk full, constraint error) → the screen goes back to what was saved and a plain message appears; nothing is half-written. Test: Task 4 `rolls back state when the write throws`.
2. **The app is killed while typing** → the draft is there on relaunch. Test: Task 4 `a draft survives a new store on the same file`.
3. **Undo after relaunch** → the last undoable action can still be undone after force-quit. Test: Task 4 `undo survives a new store on the same file`.
4. **A hold on the orb with a small finger jitter** → capture, not drag. Test: Task 6 `jitter under the slop is still capture`.
5. **An older database on first launch of a newer build** → a backup is made before migrating. Test: Task 3 `needsBackup` cases; the copy itself is checked on the phone (Task 8 checklist).

---

### Task 1: Project skeleton with Budge 2's identity

**Files:**
- Create: `package.json`, `app.json`, `tsconfig.json`, `tsconfig.test.json`, `babel.config.js`, `.gitignore`, `expo-env.d.ts`, `app/_layout.tsx`, `app/index.tsx`, `CLAUDE.md`, `README.md`

**Interfaces:**
- Produces: `npm test` script = `tsc -p tsconfig.test.json && node --test ".test-build/**/*.test.js"`; `npm start` = `expo start --port 8082`; path alias `@/*` → `src/*` (app only; tests use relative imports).

- [ ] **Step 1:** Write `package.json` (`name: "budge-2"`, `main: "expo-router/entry"`, `private: true`, scripts above, `"expo": "~57.0.27"`, `"typescript": "~6.0.3"`, `"@types/node": "^22.10.0"`, `"@types/react": "~19.2.4"`). Write `app.json` with the identity in Global Constraints, `userInterfaceStyle: "automatic"`, `orientation: "portrait"`, `ios.supportsTablet: false`, `ios.config.usesNonExemptEncryption: false`, plugins `expo-router`, `expo-font`, `expo-sqlite`, and `expo-splash-screen` with `backgroundColor "#F2F4EE"` and `dark.backgroundColor "#0B1A17"` (no image — the orb is the launch). `experiments.typedRoutes: true`. No `icon` yet.
- [ ] **Step 2:** `tsconfig.json` as Budge's (`extends expo/tsconfig.base`, strict, `@/*` paths, exclude `**/*.test.ts` and `.test-build`). `tsconfig.test.json` as Budge's (target ES2022, module/moduleResolution `node16`, `types: ["node"]`, strict, skipLibCheck, `outDir .test-build`, `rootDir src`) but with `include: ["src/logic/**/*.ts", "src/design/**/*.ts", "src/data/**/*.ts"]` and `exclude: ["src/data/sqlExpo.ts", "src/design/haptics.ts", "src/design/useMotion.ts"]`. `babel.config.js` as Budge's. `.gitignore`: `node_modules/ .expo/ .test-build/ dist/ *.log .env`.
- [ ] **Step 3:** `npm install`, then `npx expo install expo-router react-native-screens react-native-safe-area-context expo-linking expo-constants expo-status-bar expo-splash-screen expo-font expo-sqlite expo-haptics expo-symbols expo-glass-effect react-native-reanimated react-native-worklets react-native-gesture-handler react-native-svg expo-system-ui @expo-google-fonts/rubik @expo-google-fonts/fraunces react react-dom react-native`.
- [ ] **Step 4:** `app/_layout.tsx` renders `<Stack />`; `app/index.tsx` renders "Budge 2" centered. Write `CLAUDE.md` (start at `docs/HANDOFF.md`; checks; rules: never touch budge-app; Global Constraints) and `README.md` (what Budge 2 is, the six rules from spec §1).
- [ ] **Step 5: Verify**
  Run: `npm ls react-native-worklets` → every line `0.10.1`. `npx tsc --noEmit` → no output. `npx expo-doctor` → "No issues detected". `npx expo export --platform ios --output-dir "$TMPDIR/b2-export"` → "Exported". (`npm test` has nothing to run yet — skip until Task 2.)
- [ ] **Step 6: Commit and publish**
  `git add -A && git commit -m "Budge 2: Expo SDK 57 skeleton with its own identity"`, then `gh repo create DARTHNoahJoseph/budge-2 --private --source . --push`.

### Task 2: Port Budge's pure logic with its tests

**Files:**
- Create (copied verbatim from `~/Documents/budge-app/src/`, same relative layout under `src/logic/`): `types/index.ts`; `services/{time,schedules,goals,brief,serial}.ts` + their `.test.ts`; `updates/{types,fromSchedule}.ts` + test; `today/{week,payload,summary,fan}.ts` + tests; `orb/{geometry,prefs}.ts` + tests; `theme/textPrefs.ts` + test.
- Create: `src/logic/PORTED.md` — one line per file: source path, Budge commit `3a6520b`, date.

**Interfaces:**
- Produces: everything those files export, unchanged (e.g. `composeMorningBrief`, `leaveByMinute`, `recoveryOptions` in `services/brief`; `buildWeekPayload` in `today/week`; `fanLayout` etc. in `today/fan`; `clampSize, defaultCenter, fromFractions, toFractions, step, describeSpot, DOTS, dotAt, ORB_MIN/MAX/DEFAULT, TOUCH_MIN` in `orb/geometry`; `parseOrbPrefs, DEFAULT_ORB_PREFS, OrbPrefs, MenuSide, onOrbPrefsChanged, notifyOrbPrefsChanged` in `orb/prefs`; `parseTextPrefs, FACES, SIZES, faceOf, scaleOf, nativeText` in `theme/textPrefs`).

- [ ] **Step 1:** Copy the files (`cp`, preserving relative paths). Do not edit them, except: if a copied file imports something not in this list, stop and report — don't widen the port.
- [ ] **Step 2: Verify**
  Run: `npm test` → `ℹ tests 112`, `ℹ pass 112`, `ℹ fail 0`. `npx tsc --noEmit` → clean.
- [ ] **Step 3: Commit** `"Budge 2: port Budge's tested logic (112 tests) from budge-app 3a6520b"`.

### Task 3: Design tokens and the database schema

**Files:**
- Create: `src/design/palette.ts`, `src/design/type.ts`, `src/design/space.ts`, `src/design/motion.ts`, `src/design/design.test.ts`
- Create: `src/data/sql.ts`, `src/data/sqlNode.ts`, `src/data/schema.ts`, `src/data/schema.test.ts`

**Interfaces:**
- Produces (`src/design/palette.ts`): `type ThemeName = 'light' | 'dark' | 'black'`; `interface Palette { ground; surface; surfaceSunken; ink; inkSoft; inkFaint; line; accent; accentBright; onAccent; done; attention; stop }` (all `string`); `PALETTES: Record<ThemeName, Palette>`; `CHARACTER` (Budge's `character` object, same six hexes); `contrastRatio(fg: string, bg: string): number` (WCAG 2.x relative luminance; accepts `#rrggbb`).
  - light = Budge's `light` + `onAccent '#FFFFFF'`; dark = Budge's `dark` + `onAccent '#FFFFFF'`; black = dark with `ground '#000000'`, `surface '#0E0F0F'`, `surfaceSunken '#151717'`.
- Produces (`src/design/type.ts`): `FONTS = { ui: 'Rubik_400Regular', uiMedium: 'Rubik_500Medium', uiBold: 'Rubik_700Bold', display: 'Fraunces_600SemiBold' }`; `TYPE: Record<'largeTitle'|'title'|'title2'|'headline'|'body'|'callout'|'subhead'|'footnote'|'caption', { size: number; lineHeight: number; font: keyof typeof FONTS }>` with iOS sizes 34/41 display, 28/34 display, 22/28 uiBold, 17/22 uiMedium, 17/22 ui, 16/21 ui, 15/20 ui, 13/18 ui, 12/16 ui.
- Produces (`src/design/space.ts`): `SPACE = { xs: 4, s: 8, m: 12, l: 16, xl: 20, xxl: 24, xxxl: 32 }`, `RADIUS = { s: 10, m: 14, l: 22 }`, `PAGE_MARGIN = 20`, `TOUCH_MIN = 44`.
- Produces (`src/design/motion.ts`): `SPRINGS = { snappy: { damping: 36, stiffness: 320, mass: 1 }, calm: { damping: 14, stiffness: 90, mass: 1 } }`, `CROSSFADE_MS = 180`, `dampingRatio(s: { damping: number; stiffness: number; mass: number }): number` (= damping / (2·√(stiffness·mass))).
- Produces (`src/data/sql.ts`): `type SqlValue = string | number | null`; `interface Sql { exec(sql: string): void; run(sql: string, params?: SqlValue[]): void; all<T>(sql: string, params?: SqlValue[]): T[]; get<T>(sql: string, params?: SqlValue[]): T | undefined; transaction(fn: () => void): void }`.
- Produces (`src/data/sqlNode.ts`, tests only): `openNodeSql(path: string): Sql` over `node:sqlite` `DatabaseSync` (`':memory:'` allowed); `transaction` = `BEGIN` / `COMMIT`, `ROLLBACK` and rethrow on error.
- Produces (`src/data/schema.ts`): `MIGRATIONS: readonly string[]` (migration *n* is `MIGRATIONS[n-1]`); `LATEST: number`; `userVersion(db: Sql): number`; `migrate(db: Sql): { from: number; to: number }` (runs pending migrations inside one transaction each, sets `PRAGMA user_version`); `needsBackup(current: number): boolean`.
  Migration 1 creates spec §4.3's tables exactly: `spaces(id TEXT PK, name TEXT NOT NULL, color TEXT NOT NULL, position REAL NOT NULL)`; `folders(id TEXT PK, title TEXT NOT NULL DEFAULT '', color TEXT, symbol TEXT, gravity INTEGER, pinned INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, touched_at INTEGER NOT NULL, completed_at INTEGER, deleted_at INTEGER)`; `folder_spaces(folder_id, space_id, PK both)`; `blocks(id PK, folder_id NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('text','heading','check','schedule')), body TEXT NOT NULL DEFAULT '', checked INTEGER NOT NULL DEFAULT 0, position REAL NOT NULL)`; `schedules(id PK, folder_id NOT NULL, recur TEXT NOT NULL CHECK(recur IN ('once','daily','weekly')), days TEXT, date TEXT, start TEXT, end TEXT, travel_minutes INTEGER, travel_source TEXT)`; `checkins(id PK, schedule_id NOT NULL, date TEXT NOT NULL, choice TEXT NOT NULL CHECK(choice IN ('done','not_today','tomorrow','later_week')), at INTEGER NOT NULL)`; `drafts(key TEXT PK, body TEXT NOT NULL, updated_at INTEGER NOT NULL)`; `kv(key TEXT PK, value TEXT NOT NULL)`; `undo(seq INTEGER PRIMARY KEY AUTOINCREMENT, op TEXT NOT NULL)`; indexes `folders(deleted_at, touched_at)`, `blocks(folder_id, position)`, `schedules(folder_id)`, `checkins(schedule_id, date)`.

- [ ] **Step 1: Write the failing tests**
  `design.test.ts`: `every palette has the same keys` (keys of light = dark = black); `body text is AAA on every ground` (`contrastRatio(p.ink, p.ground) >= 7` for each theme); `secondary text is AA` (`contrastRatio(p.inkSoft, p.ground) >= 4.5`); `the accent reads as a control` (`contrastRatio(p.accentBright, p.surface) >= 3`); `onAccent is AA on the accent` (`contrastRatio(p.onAccent, p.accent) >= 4.5`); `contrastRatio of black on white is 21` (`Math.abs(contrastRatio('#000000','#FFFFFF') - 21) < 0.01`); `snappy never overshoots` (`dampingRatio(SPRINGS.snappy) >= 1`); `calm is soft but settles` (`dampingRatio(SPRINGS.calm)` between 0.6 and 0.95); `type sizes never go below 12` and `line heights exceed sizes`.
  `schema.test.ts`: `a fresh database migrates to LATEST` (`migrate(db)` → `{ from: 0, to: LATEST }`, `userVersion(db) === LATEST`); `all spec tables exist` (`sqlite_master` names ⊇ `['spaces','folders','folder_spaces','blocks','schedules','checkins','drafts','kv','undo']`); `migrating twice is a no-op` (second call → `{ from: LATEST, to: LATEST }`); `kind and choice are checked` (inserting `blocks.kind = 'video'` throws); `needsBackup only for an older, non-empty database` (`needsBackup(0) === false`, `needsBackup(LATEST) === false`, `needsBackup(LATEST + 1) === false`, `needsBackup(LATEST - 1) === (LATEST > 1)`).
- [ ] **Step 2:** `npm test` → the new tests FAIL (modules missing).
- [ ] **Step 3:** Implement the files with the interfaces above. If a Budge palette value fails a contrast test, adjust that value minimally (darken ink / lighten on dark) and note the change in a comment naming the test.
- [ ] **Step 4:** `npm test` → all pass (112 + new). `npx tsc --noEmit` clean.
- [ ] **Step 5: Commit** `"Budge 2: design tokens (contrast-tested) and the database schema"`.

### Task 4: The store — instant writes, undo, drafts, settings

**Files:**
- Create: `src/data/ids.ts`, `src/data/store.ts`, `src/data/store.test.ts`

**Interfaces:**
- Consumes: `Sql`, `migrate` (Task 3).
- Produces (`src/data/ids.ts`): `newId(now?: number): string` — `now.toString(36)` + 8 random base-36 chars; sortable by time.
- Produces (`src/data/store.ts`):
  - `interface Folder { id: string; title: string; color: string | null; symbol: string | null; gravity: number | null; pinned: boolean; createdAt: number; touchedAt: number; completedAt: number | null }`
  - `interface State { folders: Record<string, Folder>; kv: Record<string, string>; drafts: Record<string, string> }` (deleted folders are not in `folders`)
  - `type FolderPatch = Partial<Pick<Folder, 'title' | 'color' | 'symbol' | 'gravity' | 'pinned' | 'completedAt'>>`
  - `interface Store { getState(): State; subscribe(cb: () => void): () => void; createFolder(input?: { title?: string; color?: string | null }): Folder; updateFolder(id: string, patch: FolderPatch): void; deleteFolder(id: string): void; undo(): boolean; canUndo(): boolean; setKv(key: string, value: string): void; setDraft(key: string, body: string): void; clearDraft(key: string): void }`
  - `createStore(db: Sql, opts?: { now?: () => number; onError?: (e: Error) => void }): Store` — calls `migrate(db)` first, then loads state (folders where `deleted_at IS NULL`, all kv, all drafts) and the undo stack.
  - `UNDO_LIMIT = 50`.
- Behaviour: each mutation (1) computes the new state, (2) replaces `state` and notifies subscribers, (3) writes to SQL in one `transaction` together with its undo entry, (4) on throw restores the previous state, notifies, calls `onError` — and no undo entry exists. `createFolder`/`updateFolder`/`deleteFolder` push an inverse op (JSON: `{ t: 'delete', id }`, `{ t: 'patch', id, patch: <previous values> }`, `{ t: 'restore', id }`) and trim the `undo` table to the newest `UNDO_LIMIT`. `deleteFolder` sets `deleted_at`. `undo()` pops the newest entry, applies it without recording a new entry, returns `false` if empty. `updateFolder` and `createFolder` set `touchedAt = now()`. kv and drafts are not undoable; `setDraft` writes `drafts` immediately (`updated_at = now()`).

- [ ] **Step 1: Write the failing tests** (each uses `openNodeSql(':memory:')`, or a temp file from `fs.mkdtempSync(os.tmpdir())` where named):
  `createFolder shows at once` (state has it before any other call; `title === ''` default); `updateFolder patches and touches` (fake `now` 1000 → 2000, `touchedAt === 2000`); `deleteFolder hides it`; `undo reverses create, update and delete in order` (create → update title "A"→"B" → delete; three `undo()` calls step back each; fourth returns `false`); `undo survives a new store on the same file` (temp file; update; new `createStore` on a new `openNodeSql(samePath)`; `undo()` → title restored); `a draft survives a new store on the same file`; `kv round-trips`; `rolls back state when the write throws` (wrap an `Sql` so `transaction` throws on the 2nd call; `updateFolder` → state equals the pre-call state, `onError` called once, `canUndo()` reflects only the first op); `undo stack keeps the newest 50` (51 updates → `select count(*) from undo` = 50, and 50 undos succeed, the 51st returns `false`); `subscribers hear every change and can unsubscribe`.
- [ ] **Step 2:** `npm test` → new tests FAIL.
- [ ] **Step 3:** Implement `ids.ts` and `store.ts` to the interfaces.
- [ ] **Step 4:** `npm test` → all pass. `npx tsc --noEmit` clean.
- [ ] **Step 5: Commit** `"Budge 2: local-first store with undo (survives relaunch), drafts and settings"`.

### Task 5: The app's runtime: SQLite adapter, theme, motion, haptics, UI primitives

**Files:**
- Create: `src/data/sqlExpo.ts`, `src/data/StoreProvider.tsx`
- Create: `src/design/haptics.ts`, `src/design/useMotion.ts`, `src/ui/ThemeProvider.tsx`, `src/ui/Text.tsx`, `src/ui/Pressable.tsx`, `src/ui/Screen.tsx`, `src/ui/Empty.tsx`, `src/ui/index.ts`
- Create: `src/strings.ts` (all user-facing copy in one place)

**Interfaces:**
- Consumes: `Sql`, `createStore`, `Store`, `State`, `needsBackup`, `userVersion` (Tasks 3–4); `PALETTES`, `TYPE`, `FONTS`, `SPACE`, `SPRINGS`, `CROSSFADE_MS` (Task 3).
- Produces:
  - `openExpoSql(name = 'budge2.db'): Sql` over `expo-sqlite`'s `openDatabaseSync` (`execSync`, `runSync`, `getAllSync`, `getFirstSync`, `withTransactionSync`), sets `PRAGMA journal_mode = WAL`. Before returning, if `needsBackup(userVersion(db))`, it copies the file to `budge2.backup-v<version>.db` with `expo-file-system` (spec §4.3).
  - `<StoreProvider>` opens the db once, creates the store with `onError` → shows a one-line toast from `strings.saveFailed`; `useStore(): Store`; `useStoreState<T>(select: (s: State) => T): T` (via `useSyncExternalStore`).
  - `type Haptic = 'select' | 'light' | 'medium' | 'success' | 'warning'`; `haptic(kind: Haptic): void` → `selectionAsync`, `impactAsync(Light)`, `impactAsync(Medium)`, `notificationAsync(Success)`, `notificationAsync(Warning)`; errors swallowed.
  - `useMotion(): { reduceMotion: boolean; spring(name: 'snappy' | 'calm'): WithSpringConfig }` (reads `AccessibilityInfo.isReduceMotionEnabled` + change listener).
  - `<ThemeProvider>`: theme = kv `theme` (`'system' | 'light' | 'dark' | 'black'`, default `'system'`; system → light/dark by `useColorScheme`); `useTheme(): { name: ThemeName; p: Palette }`. Sets the root background with `expo-system-ui` so no white flash.
  - `<Text variant={keyof TYPE} color?: keyof Palette>`: Dynamic Type on (`allowFontScaling`, **no** `maxFontSizeMultiplier`), font from `FONTS`.
  - `<Pressable onPress haptic?: Haptic accessibilityLabel (required) ...>`: pressed state = scale 0.97 + opacity 0.85 on `snappy` (crossfade-only with Reduce Motion), hit area ≥ `TOUCH_MIN`.
  - `<Screen>`: safe-area top, `PAGE_MARGIN` sides, `p.ground` background, `ScrollView` with `contentInsetAdjustmentBehavior="automatic"`.
  - `<Empty title body />`: centered empty state, `Text` title + body, no illustration yet.
  - `strings.ts`: `export const S = { appName: 'Budge 2', saveFailed: "That didn't save — it's back to how it was.", homeEmptyTitle: 'Nothing here yet', homeEmptyBody: 'Hold the orb and let go to catch a thought.', todayEmptyTitle: 'A clear day', todayEmptyBody: "When something's scheduled, the day lays out here.", calendarEmptyTitle: 'Your week', calendarEmptyBody: 'Day, week and month arrive in Phase 3.', captureTitle: 'Catch a thought', capturePlaceholder: "What's on your mind?" } as const` (Phase-labelled copy is dev-only; Phase 3 replaces it).

- [ ] **Step 1:** Implement the files. No Node tests (they import React Native); correctness is `tsc` + the phone check.
- [ ] **Step 2: Verify** `npx tsc --noEmit` clean; `npm test` still all pass; `npx expo export --platform ios --output-dir "$TMPDIR/b2-export"` → "Exported".
- [ ] **Step 3: Commit** `"Budge 2: runtime — SQLite adapter with pre-migration backup, theme, motion, haptics, UI primitives"`.

### Task 6: Orb gestures and menu (logic, test-first)

**Files:**
- Create: `src/logic/orb/gesture.ts`, `src/logic/orb/gesture.test.ts`, `src/logic/orb/menu.ts`, `src/logic/orb/menu.test.ts`

**Interfaces:**
- Produces (`gesture.ts`): `HOLD_MS = 300`; `MOVE_SLOP = 8`; `type OrbIntent = 'menu' | 'capture' | 'drag' | 'cancel'`; `classifyOrbRelease(e: { heldMs: number; movedPt: number }): OrbIntent`; `isDragging(e: { heldMs: number; movedPt: number }): boolean` (true once held ≥ `HOLD_MS` **and** moved ≥ `MOVE_SLOP` — used live during the gesture).
- Produces (`menu.ts`, replaces Budge's): `type MenuId = 'home' | 'today' | 'calendar' | 'settings'`; `MENU: readonly { id: MenuId; label: string; path: '/' | '/today' | '/calendar' | '/settings'; symbol: string }[]` = Home `/` `house`, Today `/today` `sun.max`, Calendar `/calendar` `calendar`, Settings `/settings` `gearshape`; `currentMenu(pathname: string): MenuId | null`.

- [ ] **Step 1: Write the failing tests**: `quick tap opens the menu` (`{heldMs: 120, movedPt: 2}` → `'menu'`); `hold and let go captures` (`{300, 0}` → `'capture'`); `jitter under the slop is still capture` (`{450, 7.9}` → `'capture'`); `hold and move drags` (`{320, 8}` → `'drag'`); `a quick swipe cancels` (`{150, 30}` → `'cancel'`); `isDragging needs both` (`{299, 50}` false, `{300, 7}` false, `{300, 8}` true); menu: `four entries in order`, `currentMenu('/today') === 'today'`, `currentMenu('/folder/x') === null`.
- [ ] **Step 2:** `npm test` → FAIL. **Step 3:** implement. **Step 4:** `npm test` → PASS.
- [ ] **Step 5: Commit** `"Budge 2: orb gesture rules (tap = menu, hold = capture, hold+move = drag) and menu"`.

### Task 7: The shell — tabs, the orb, launch, capture stub

**Files:**
- Create: `app/_layout.tsx` (replace), `app/(tabs)/_layout.tsx`, `app/(tabs)/index.tsx`, `app/(tabs)/today.tsx`, `app/(tabs)/calendar.tsx`, `app/settings.tsx`, `app/capture.tsx`
- Create: `src/orb/Orb.tsx` (adapted copy of Budge's `src/orb/Orb.tsx`), `src/orb/OrbLayer.tsx`, `src/orb/OrbMenu.tsx`
- Delete: `app/index.tsx`

**Interfaces:**
- Consumes: everything from Tasks 3–6.
- Produces: routes `/` (Home), `/today`, `/calendar` as native tabs; `/settings` (stack, minimal: Theme picker System/Light/Dark/True black writing kv `theme`); `/capture` (`presentation: 'formSheet'`, detents `[0.5, 1]`, grabber visible).

- [ ] **Step 1: Root layout.** Load fonts (`Rubik_400Regular, Rubik_500Medium, Rubik_700Bold, Rubik_900Black, Fraunces_600SemiBold`); hold `SplashScreen.preventAutoHideAsync()` until fonts and the store are ready, then hide it — the first frame after the splash is the ground color with the orb big and centered (Budge's loading behaviour: 2.4× in the centre, then glides to its spot with `calm`; Reduce Motion: crossfade). Mount `GestureHandlerRootView` → `StoreProvider` → `ThemeProvider` → `Stack` (tabs group, `settings`, `capture`) → `OrbLayer` above all. Record `performance.now()` at module start and when the first tab paints; in `__DEV__`, `console.log('[b2] cold start ms', n)`.
- [ ] **Step 2: Tabs.** `expo-router/unstable-native-tabs` with Home (`house`), Today (`sun.max`), Calendar (`calendar`); system Liquid Glass on iOS 26 (nothing custom). Each tab screen = `<Screen>` + large title (`TYPE.largeTitle`, `FONTS.display`) + `<Empty>` from `S`. Home additionally lists folders from `useStoreState(s => s.folders)` sorted by `touchedAt` desc, each a `Pressable` row with its title or "Untitled" — enough to see captures land.
- [ ] **Step 3: Orb.** Copy Budge's `Orb.tsx`, replacing its theme imports with `useTheme()` / `CHARACTER`, and its `Haptics` calls with `haptic()`. `OrbLayer` positions it with `defaultCenter` / `fromFractions` from kv `orb.v1` (JSON `OrbPrefs`, parsed by `parseOrbPrefs`), and drives a `Gesture.Pan().minDistance(0)` + timing: live `isDragging` → move the orb (on release save `toFractions` to kv, `haptic('medium')`); on release, `classifyOrbRelease` → `'menu'` opens `OrbMenu`, `'capture'` → `haptic('light')` + `router.push('/capture')`. Hide the orb while the keyboard is open and on `/capture`. VoiceOver: label "Budge", hint "Opens the menu", custom actions "Catch a thought" and Move up/down/left/right (`step`, `describeSpot`).
- [ ] **Step 4: Orb menu.** A small glass panel (`GlassView` from `expo-glass-effect` when `isLiquidGlassAvailable()`, else `p.surface` with a hairline) beside the orb on `OrbPrefs.side`, listing `MENU` with `SymbolView` icons; current entry highlighted via `currentMenu(pathname)`; tap → navigate (`router.navigate`), `haptic('select')`; tap outside or swipe it away closes. Opening/closing on `snappy`.
- [ ] **Step 5: Capture stub.** `app/capture.tsx`: `TextInput` with `autoFocus`, placeholder `S.capturePlaceholder`, value from `drafts['capture']`, every change → `setDraft('capture', text)`; a "Save" button (`haptic('success')`) → `createFolder({ title: text.trim() })` (only if non-empty), `clearDraft('capture')`, `router.back()`. Swiping the sheet down keeps the draft. (Phase 2 replaces this with the real capture.)
- [ ] **Step 6: Verify** `npm test` all pass; `npx tsc --noEmit` clean; `npx expo-doctor` no issues; `npx expo export --platform ios …` → "Exported".
- [ ] **Step 7: Commit** `"Budge 2: shell — native tabs, the orb (tap menu / hold capture / drag), launch, capture stub"`.

### Task 8: Phone check, handoff, push

**Files:**
- Create: `docs/HANDOFF.md`, `docs/PHONE-CHECK-P1.md`, `.claude/launch.json`

- [ ] **Step 1:** `.claude/launch.json` with `{ name: "budge-2 dev", runtimeExecutable: "npx", runtimeArgs: ["expo","start","--tunnel","--port","8082","--clear"], port: 8082 }`. Start it in a terminal tab titled **"Budge 2 dev server (tunnel)"**; record the `exp://…` URL.
- [ ] **Step 2:** `docs/PHONE-CHECK-P1.md` — a table (Do / Expect) covering: cold launch (ground + big orb → glides to spot, no white flash, `[b2] cold start ms` logged < 1000); tap orb → menu (Home/Today/Calendar/Settings, current highlighted, haptic); hold orb ≥ ⅓ s and let go → capture sheet, keyboard already up; type, swipe the sheet down, reopen → text still there; force-quit while typing, relaunch, reopen capture → text still there; Save → folder appears on Home; hold and drag the orb → moves, sticks after relaunch; tabs switch with Liquid Glass bar; Settings → True black; iOS Settings → Display → Larger Text at max → titles and empty states wrap, nothing clipped; Reduce Motion on → no glide, crossfades; VoiceOver on the orb → label, hint, actions; Budge (v1) still opens normally beside it.
- [ ] **Step 3:** `docs/HANDOFF.md` — state of Budge 2 after Phase 1 (what exists, where, checks, dev server URL, how it's kept apart from Budge, next: Phase 2 plan), in Budge's HANDOFF style.
- [ ] **Step 4:** Run all checks; commit `"Budge 2: Phase 1 handoff and phone checklist"`; `git push`.
- [ ] **Step 5:** Walk the founder through `docs/PHONE-CHECK-P1.md`; collect what's off; fix after the pass (Phase 1 isn't done until it's clean).
