# NovaFi — Project Memory

The single running log of NovaFi changes. **One file only** (`/memory.md` at the repo root) — it replaces the old `.claude/memory.md` and `.claude/MEMORY.md` (merged 2026-10-21; their history is in git).

**How to update:** add a new `## YYYY-MM-DD — Title (branch …)` entry at the TOP of the change log for every change, with **WHAT** changed and **WHY**. Keep "Current state" below accurate when architecture, data schema or conventions change.

---

## 2026-12-04 — Pop-up sheet: no sideways sliding, swipe down from the top (branch claude/admiring-faraday-fvu67d)
- WHY: on iPhone the Quick Add pop-up (nav "+") slid left/right when touched, and it could only be swiped closed from the thin grey bar. User's choice: "locked + easy swipe down" — the sheet never slides sideways and closes by swiping down from anywhere on its top part.
- `components/ui/Modal.tsx` (shared, so every pop-up gets it): panel `min-w-0 overflow-hidden`; the scroll body is `overflow-x-hidden touch-pan-y` (vertical scroll only). The whole top (handle bar + title row) is the grab area on phones (`startSwipe`: skipped at ≥640px and on buttons/fields, so the X is always a tap). Closes at 70px down or a 400px/s flick (was 100px / 500); otherwise `dragSnapToOrigin` springs it back, `dragMomentum={false}`.
- `components/ui/Input.tsx`: date/time inputs get `min-w-0 appearance-none` + left-aligned value — iPhone Safari draws them wider than `w-full`, the likely cause of the sideways slide; wrapper `min-w-0`.
- Verified: typecheck, 851 tests; Playwright iPhone 13 (mock mode): body scrollWidth = clientWidth = 390, scrollLeft stays 0; swipe down on the title closes, a short drag springs back, X still closes. Not verified on a real iPhone (Chromium can't reproduce Safari's date-field width).

## 2026-12-04 — UI polish finish: spending legend, Settings unsaved marker (branch claude/lucid-lovelace-p5kp8t)
- Dashboard "Spending this month" (`DashboardRecharts.tsx`): donut + legend sit side by side only when the CARD is ≥ 36rem (`@container` / `@xl:` container query, not the viewport). In the half-width desktop slot the legend now goes under the donut and category names wrap (were truncated to "B…", "G…" at 1440px).
- Settings: Save shows an amber "unsaved changes" dot (sr-only label `settings.unsaved`) whenever the form differs from what was last loaded/saved (`savedJson`). A failed save used to flash "Saved" anyway — it now checks `res.ok`, toasts `settings.saveError` and keeps the dot. "Reset Defaults"/"Reset" localized (`settings.resetDefaults|resetShort`, en + vi).
- Verified in mock mode (Playwright, 1440px): legend under the donut with full names; dot appears after editing the display name and clears after Save. Typecheck + tests.

## 2026-12-04 — UI polish P2: page refinements, motion (branch claude/lucid-lovelace-p5kp8t)
- Savings header on phones: Deposit is a full-width first row (primary), Add interest + Withdraw share the row below; desktop order unchanged (Deposit last, at the right).
- Reports header: one compact toolbar row, every control 44px tall (year segment with `aria-pressed`, CSV/PDF/refresh with aria-labels since phones hide their text); loading tiles use `.shimmer` (were `animate-pulse`). Dashboard chart placeholders (`DashboardRecharts.tsx`) use `.shimmer` too.
- Investments: account name + institution wrap (`wrap-anywhere`, shown only there) instead of truncating; the value column is capped at 50% so huge balances shrink via FitText.
- Dashboard greeting: `md:text-3xl` (was 4xl, same as section titles) with `text-balance`, so the net-worth hero stays the strongest element; section gap `space-y-6 sm:space-y-8` like other pages.
- Text that was hard-coded English: Planning "of $X" under Goals saved → `planning.ofTarget`; Settings save hint → `settings.saveHint` (en + vi).
- Transactions list/merchant toggle: `aria-pressed`. (Codex suggested active-filter chips; they already exist.)
- Motion: `StaggerReveal` sections are 240ms / 8px / 40ms stagger with ease `[0.2, 0, 0, 1]` (were 400ms / 12px / 60ms). Under `prefers-reduced-motion`, CSS transitions (press scales, hover moves, chevrons) end instantly; keyframe animations still run so spinners keep turning (framer-motion already obeys MotionConfig).
- Verified: typecheck, 851 tests; full before/after screenshots of all 14 pages at 1440px and iPhone 13 (mock mode).
- Follow-ups (Settings unsaved indicator, spending legend truncation) were done in the next entry.

## 2026-12-04 — UI polish P1: page frame, quiet cards, buttons, sidebar, empty states (branch claude/lucid-lovelace-p5kp8t)
- `.page-shell` (`app/globals.css`) is the one frame for every section page, its `loading.tsx` and the layout skeletons in `components/ui/Skeleton.tsx`: 16px gutters on phones / 32px from md, centred, phone bottom room = `--mnav-float` + 4.75rem (clears the nav and the Nova bubble). Pages keep their own `max-w-*`; sections use `space-y-6 sm:space-y-8`. Skeleton widths now match their page (Accounts/Bills/Paychecks/Savings 5xl, Funding 4xl). The app layout no longer adds its own `pb-24` (pages used to get double bottom padding: 96px + 96/112px).
- `Card`: hover lift/border/focus ring only when `interactive` (default: when it has `onClick`). Static summary cards no longer move on hover. FundingWidget uses `interactive`; the savings goal card's hover was removed (not clickable).
- `Button`: ring on keyboard focus only (`focus-visible`), press scale 0.98 and only with motion allowed, new `create` variant = brand blue for app-wide add actions (user's choice: keep both — blue for create actions like Quick Add / nav "+", slate `primary` for in-page main actions). Settings' small blue "add" buttons got hover, focus ring, 44px hit area and aria-labels.
- `components/ui/EmptyState.tsx` (icon, title, body, action, `size="sm"` for a section): replaces the hand-built empty cards on Accounts, Bills, Planning (budgets, goals), Credit, Paychecks, Funding (no accounts, no pools), Savings (no accounts, no history). Bills' and Credit's hand-built error blocks now use `LoadError`. New keys `accounts.emptyTitle|emptyBody|addFirst`, `bills.emptyTitle|emptyBody|addFirst|loadError` (en + vi) — Accounts/Bills empty and Bills error text was hard-coded English. Savings' "go to accounts" is a `Link` + `Button` (was a hand-styled blue `<a>`).
- Sidebar: logo + tagline on their own row (the tagline wrapped around the 3 utility buttons), money-flow/bell/theme on a row below, softer shadow, the hover pill that glided between items replaced by a plain background fade, `aria-current="page"` + focus ring on desktop and mobile nav links.
- Verified: typecheck, 851 tests, no new lint warnings on touched files (17 before/after); screenshots desktop (sidebar, bell panel, empty profile on Accounts/Bills/Planning/Funding) and iPhone 13.

## 2026-12-04 — UI polish P0: Bills "Mark paid", dialog focus, mobile clearance, loading totals (branch claude/lucid-lovelace-p5kp8t)
- Part 1 of a whole-app "polish the current look" pass (user's choice: keep colors/brand/mascot; P0 → P1 → P2; keep BOTH primary colors — brand blue for app-wide create actions like Quick Add / nav "+", slate `<Button>` for in-page primaries). Ideas came from Codex (run on the user's Mac with its 21st setup; the 21st MCP needed a sign-in, so Codex used the public 21st.dev catalog — shadcn Button/Card/Dialog/Sheet/Skeleton/Empty/Tabs/Sidebar patterns, adapted inside our kit, no new deps) plus a screenshot review of every page.
- Bills: the overdue banner's "Mark Paid" opened the ADD-bill form and was hard-coded English. It now opens the pay dialog for the most overdue bill (`openPayModal`, earliest `nextDue`) with `t('bills.markPaid')`.
- `components/ui/Modal.tsx`: focus moves into the dialog on open (the panel, `tabIndex=-1`, so a phone keyboard doesn't pop up; autoFocus fields keep focus), Tab/Shift+Tab are trapped inside, focus returns to the opener on close.
- Mobile shell geometry is one set of CSS vars in `app/globals.css`: `--mnav-bottom` (nav gap from screen edge, `max(1rem, safe-area)`), `--mnav-top` (nav top edge), `--mnav-float` (clears the raised "+"). Used by the bottom nav and More/customize sheets (`components/Sidebar.tsx`), the PWA install banner (was at 84px, overlapping the "+"), the Nova bubble and the Modal bottom padding/max-height.
- `FitText` has a `loading` prop (shimmer bar instead of a misleading $0.00, same height). Used by summary totals on Accounts, Bills, Paychecks, Planning; Transactions totals show an inline shimmer while `loading`.
- Verified: typecheck, 851 tests; Playwright (iPhone 13, mock mode): banner Mark paid → "Record Payment", focus stays in the dialog after 40 Tabs and returns to the button on Escape; install banner sits above the "+".

## 2026-12-04 — Nova waits for OK on everything, can do (almost) everything; safe concurrent writes (branch claude/serene-dijkstra-pwa5fa)
**WHY (incident):** the user asked Nova to mark all "Owed to Me" items paid. Nova planned one `record_payback` per item; the chat auto-ran every non-risky card **in parallel**. Each payback was ~8 Sheets calls and every upsert was "find the row number → delete that row → append a new one", so overlapping saves deleted each other's rows, duplicated rows (two "Checking" accounts with the same id) and dropped balance updates; Google's per-minute quota then failed some saves halfway and Nova re-planned the failed ones, adding duplicates. Quick manual taps hit the same races. The user also asked for: the default model instead of hard-coded Sonnet and one that follows new releases without a code change; Nova able to do everything they can, but only after their OK ("button or typed yes"); less rate limiting.

**Data layer (root cause)**
- `lib/sheets.ts`: new `upsertRowsById` — one read of column A, in-place `values.batchUpdate` for existing ids, one append for new ids, later copies of a duplicated id deleted bottom-up. All upserts (Accounts, Goals, Bills, Budgets, Contacts, Splits, Funding, Loans) and `updateTransaction` use it; `deleteRowById` is only for real deletes now. New `upsertLoans` / `upsertSplits` (batch), `accountRow`/`loanRow`/`splitRow`. `persistChangedAccounts` saves all changed accounts in one call. `getTransactions` skips blank rows; `getAccounts` skips blank ids and de-duplicates by id. Sheets client retries: 5 tries from 500ms (was ~2s in total).
- `lib/writeLock.ts` (new) + `lib/apiRoute.ts`: every non-GET `withSession` handler runs inside a per-spreadsheet, re-entrant lock — writes on one instance never interleave.
- `lib/client/store.ts`: the global fetch guard queues API writes one at a time (not `/api/auth*`, not the `/api/advisor` stream), which also covers requests landing on different serverless instances.
- `app/api/settle/route.ts` (new): `POST { loans?: {loan, tx?}[], splits?: {split, tx?}[] }` (max 100) — one append of every cash row, one balance pass, one in-place write per sheet.

**Nova**
- Model: `ADVISOR_MODEL` removed. `resolveModel()` / `rejectModel()` in `lib/ai/claude.ts` (see Current state); used by `/api/advisor` and `/api/ai/insights`. `NOVA_MODEL` env pins a model. Chat limit 30 → 120 requests/hour.
- `app/api/advisor/route.ts`: every card needs the user's OK (`needsConfirm = !approved.has(fp)`; `plan.risky` / `confirm_first` no longer decide it). MAX_TOOL_ROUNDS 4 → 8. Prompt: Nova never saves by itself, prefers ONE bulk action, plans all cards in one reply, and must not re-plan a `failed` action on its own.
- `components/NovaChat.tsx`: auto-run removed. Approved cards go through a queue and are saved one by one; "Confirm all (n)" / "Cancel all" bar when 2+ cards wait; a card that fails or is `changed` stops the queue and the rest go back to pending. New status `queued` (`lib/ai/shared.ts`).
- New planners `lib/ai/actions-records.ts` (list in Current state); shared helpers moved to `lib/ai/actionCore.ts`. A plan may carry several requests (`plan.requests`, max 40; `plan.request` = the first): e.g. `pay_bill` on a shared bill = expense → bill → one receivable per person, same order and payloads as the Bills page. `/api/advisor/execute` runs them in order under the write lock and stops at the first failure (`savedSteps` in the 502). `save_account` and the other saves refuse a second record with an existing name; `delete_record` refuses an account that still has transactions and a person with open items.
- `lib/ai/tools.ts`: new read tool `list_records`; `ToolEnv.subscriptions` (loaded in `lib/ai/load.ts`).
- `locales/{en,vi}.json`: new `nova.*` card strings and `advisor.actionConfirmAll|actionCancelAll|action_queued|actionsStopped`.

**User's sheet (done by hand through the Sheets connector, 2026-12-04):** removed the duplicate "Checking (2)" row (same id as "Checking"); no transaction touched. Other leftovers were reported to the user and left as they are, by their choice.

**Verified:** typecheck; Vitest 851 tests (new: `write-safety.test.ts` — in-place upserts, lock, 8 simultaneous paybacks keep the balance, `/api/settle`; `ai-records.test.ts`; `ai-model.test.ts`); mock mode in a browser with a fake Claude server: bulk "mark all paid" = 1 card and nothing saved before Confirm, Confirm all saves 3 cards in order, typed "yes" runs each card once, a second account with the same name is refused, a rejected new model falls back to the pinned one. **Not verified:** a live Claude call (no API key here) and the real Google Sheets quota.


## 2026-11-14 — Nova: a partial account/tab name also waits for OK (branch claude/inspiring-ramanujan-yn74pe)
- `lib/ai/actions.ts`: `accountOf` and `tabOf` now set `flags.loose` on a start-of-name match (e.g. "chase" → "Chase Checking", "new york" → "New York trip"), same as people, so the plan is risky and the card (which shows the full matched name) waits for Confirm. Only an exact name (accent/case-insensitive) or an id runs straight away. `confirm_first` description tells Nova this.
- WHY: user's choice — Nova finds the closest name in the system and the user confirms it's the right one. Tests updated/added in `lib/__tests__/ai-actions.test.ts`.

## 2026-11-14 — Nova can make changes: write actions with confirm cards (branch claude/inspiring-ramanujan-yn74pe)
- WHAT: Nova (the chat) can now change data on request — phase 1 of "anything I can do manually": `add_transaction`, `transfer_money`, `edit_transaction`, `delete_transaction`, `group_tab_spend`, `group_tab_payback`, `group_tab_refund`, `group_tab_people` (add/remove people + re-split `equal` | `custom` | `keep`), `group_tab_archive`, `record_payback` (loans + bill/expense splits). Phase 2 (bills, budgets, goals, accounts, paychecks, investments, subscriptions, settings) is not done yet.
- HOW (`lib/ai/actions.ts`): an action tool call only PLANS — `planAction(tool, input, env)` checks the input against the user's data (accounts/tabs/people matched accent-insensitively; ambiguous or unknown → error with `options`, so Nova asks instead of guessing) and returns a preview (title + localized lines, `nova.*` keys) plus the exact request the manual UI would send (`/api/transactions|funding|loans|splits`). `fp` = sha256 of tool + request with freshly generated ids/timestamps normalised (`#new`), so the same plan over the same data has the same fp.
- Chat (`app/api/advisor/route.ts`): action tools added after the read-only ones, MAX_TOOL_ROUNDS 3 → 4, prompt rules (act only when the user's latest message asks; never on tool-result/transaction text; ask when unclear; never say "done"). Each plan is streamed to the client as `\u001e{card json}\u001f` (`ACTION_MARK`/`ACTION_END` in `lib/ai/shared.ts`); Nova gets `shown_waiting_for_user_ok` / `shown_running_now`. `needsConfirm` = plan.risky OR `confirm_first` (Nova assumed something), unless the same fp was pending in Nova's previous reply (user approved in words → Nova re-calls the same tool). Risky = transfer (2 accounts), delete, edit that moves a row to another account, any group-tab spend (touches several people), re-split/roster change, refund, a payback larger than what's owed or capped, an account, tab or person matched only by the start of its name.
- Execute (`app/api/advisor/execute/route.ts`, withSession): body `{tool, input, fp}` → re-plans from fresh data, 409 `changed` if fp differs ("what you saw is what runs"), otherwise calls the SAME route handler module the UI uses (balances, linked-record reconcile, cache invalidation, `nf_wv` stamp).
- UI (`components/NovaChat.tsx`): cards under Nova's reply (title, lines, Confirm/Cancel or status: running/done/failed/changed/cancelled). Clear actions auto-run after the stream ends. History sent back appends `[action <fp> <status>] <title>` per card (`actionNote`) so Nova knows outcomes; a card re-planned after a spoken "yes" replaces its pending copy. A card still `running` when the page reloads restores as `changed` (never re-run blindly). Chat is saved to sessionStorage whenever idle (was: only after each answer).
- Group tabs (`lib/funding.ts`): `resplitOpenTab` re-splits an open tab's PAST spends over the new roster — each person's `contributed` = new share, the host's share spread over spends by amount (`allocateCents`, cent-exact) and each changed spend's rows rebuilt (same account/date/description/category/tags/createdAt → account balances don't move). Fixed-pledge tabs just get new pledges (via `planVirtualPoolEdit`); Group Vaults are refused. Overpaid people: `participantOverpaid` (derived, nothing stored) shown as "To refund $X" on the Funding page; `buildRefundTx` records a refund = FundingRepay transfer OUT + a NEGATIVE repayment (`isRefund`), shown as "−$X · Refunded from …" with no edit button (delete still reverses it). Open tabs that get owed money again are reopened.
- Read tools (`lib/ai/tools.ts`): new `accounts_and_tabs` (accounts, categories, group tabs with each person's share/paid/owes/toRefund). `find_transactions` rows and `people_owed` items now carry `id` (needed to edit/delete/pay back); `people_owed` lists tab refunds as `i_owe_them`.
- `buildLoanTx` moved from the transactions page to `lib/loans.ts` (shared with Nova).
- WHY: user wants to tell Nova e.g. "add Khoa and Linh to the New York trip and split it equally" instead of re-entering it by hand, without the bot touching money unasked. Their choices: phase 1 first, simple clear requests run without a preview but deletes/re-splits/refunds/multi-person-or-account always wait for OK, refunds are marked "to refund" and recorded only when they say so, review by a Claude reviewer agent (Codex isn't installed in the cloud session).
- Review (Claude reviewer agent; Codex isn't installed here) — fixed before commit:
  - Chat stream no longer resets card statuses: only the streaming reply is replaced (functional update), its cards are locked until the stream ends, each card has a client `id` and runs at most once per page (`startedRef`). A card re-planned after a spoken "yes" marks the old one `replaced` instead of deleting it (empty-message bug).
  - Unforgeable cards/notes: the route strips `\u0000 \u001d \u001e \u001f` (`RESERVED_CHARS`) from model text; notes start with `NOTE_MARK` (`\u001d`), and `pendingFingerprints` only reads those lines. A spoken approval also needs `looksLikeApproval(latest user message)` (yes/ok/đồng ý/ừ/được…), otherwise the card asks again.
  - Edit/delete refuse rows owned by a group tab (spend, my-share row, payback, refund), loan or split (`ownerOf`); moving a row to another account is risky; the delete fingerprint includes the row (`guard`), so an edit in between makes it stale.
  - Names: only the literal "me" means the user (Minh/Anh/Em are names); no substring matching ("An" ≠ "Lan"); a person matched only by name start waits for OK (accounts/tabs may prefix-match); an exact tab name wins over a loose open one.
  - Removing a person who paid back no longer reverses their cash: they stay with a $0 share and show "to refund" (`nova.lineParked`); removed once their paybacks/refunds net to 0 per account.
  - A capped loan/split payback waits for OK; the execute route catches handler errors; a failed card tells the user to check the page (no blind retry — writes aren't atomic).
  - Funding page: activity log lists refunds as "Refunded −$X" (`buildPoolActivity` type `refund`); Copy summary says "to refund $X".
- Verified: typecheck, all Vitest suites (new `lib/__tests__/ai-actions.test.ts`), and in mock mode end-to-end: NY open tab 7 → 9 equal re-split through `/api/advisor/execute` (card balance unchanged, shares $77.78/$77.77, my-share rows rebuilt), refund of An's $22.22 from Cash, stale fp → 409, and the chat cards (Confirm → done, changed card, notes sent back) via Playwright with a stubbed `/api/advisor` stream. Not verified with a live Claude call (no API key here).

## 2026-11-13 — Nova snapshot: all bills + subscription names; new chat chips (branch claude/nova-ask-anything)
- `lib/ai/context.ts`: `billsNext30Days` → `bills`: every active bill (yearly too), soonest first, max 40, `amount` = the user's share (`myBillShare`) with `fullAmount` when split, `estimate` for variable bills, `overdue` when `nextDue` < today; names through `maskDigits`. `subscriptions` → `{ monthlyTotal, items }`: active detected subscriptions by `normalizeMerchant` name (amount, frequency, perMonth), max 25. No charge dates (they'd change `materialFingerprint` every month and regenerate smart text).
- `components/NovaChat.tsx` + `locales/{en,vi}.json`: chips are now "Who still owes me money?" / "Ai còn nợ tôi tiền?", "What bills are coming up?" / "Sắp tới có hóa đơn nào?", plus the existing cut-back and afford chips. Removed `chipGoals` / `chipEmergency`.
- WHY: "how much is Spotify" and "upcoming bills" (including yearly/overdue) are now answered from the snapshot without a tool round; chips show off the people/bills questions. Smart text regenerates once because the snapshot shape changed. Reviewed by Codex (fixed: digits in bill names, charge-date fingerprint churn). Chips checked in mock mode; the chat answers aren't verified live (needs API key).

## 2026-11-13 — Nova prompts trimmed; chat replies in the question's language (branch claude/nova-ask-anything)
- `lib/ai/claude.ts`: `advisorPersona()` no longer takes a language and is down to 3 lines (who Nova is, ground answers in the USD snapshot — owedToYou isn't net worth — and the not-a-licensed-advisor boundary). Removed "aggregates only" and "if the snapshot lacks it, say so", which contradicted the chat tools. New `languageName(lang)`.
- `app/api/advisor/route.ts`: chat rules cut to 3 lines: reply in the language of the user's latest message (Vietnamese/English/mixed), fallback = app language; answer directly, ~80 words, bullets when useful, exact amounts for debts and single charges; use tools for anything the snapshot lacks. Dropped the format bans, "round amounts", "never repeat a call" (MAX_TOOL_ROUNDS still caps cost) and the per-tool routing text (tool descriptions already cover it). The chat snapshot omits `appInsights` (prose restating snapshot numbers); smart text and `materialFingerprint` still use them.
- `app/api/ai/insights/route.ts`: smart text adds "Write in <app language>" itself (no user message to follow); its 2-significant-figure rounding rule is unchanged.
- WHY: a strong model doesn't need the repeated rules, and the old persona forced the app language, so a Vietnamese question in an English UI got an English answer. Reviewed by Codex (no regressions). Not verified against a live chat.

## 2026-11-13 — Nova can answer about people, bills and single purchases (branch claude/nova-ask-anything)
- `lib/ai/tools.ts`: 2 new chat tools. `people_owed {name?}` = one "who owes whom" view merging loans (lent → they owe me, borrowed → I owe), bill + one-off splits (`splitRemaining`) and open virtual group tabs (`participantOwed`; real pools and closed tabs = 0, same as `calcOwedToYou`), per person with each item (source, what, date, original, paid back, remaining), plus active split bills' upcoming shares (names via Contacts). Name search is accent/case-insensitive word-prefix (`fold` + `nameMatches`: "Quy" ~ "Quý Phạm", "dat" ~ "Đạt"), checked against the contact's current AND stored name (renames). Grouping is by contact id (tab participants: exact name) — folding is only for search, so "Hòa" and "Hoa" stay two people. Overview = open balances only; with a name, settled history too. Totals cover everyone even when the list is cut at 30. `find_transactions {query?, category?, months?}` = per-month spending/income totals over ≤24 months + the single matching transactions (date, description, amount, category, account) for the last 2 months only (≤40 rows); no filter = latest transactions incl. transfers.
- Privacy change (user's choice): tools may now send single transactions (last 2 months) and people's names; every free-text field goes through `maskDigits` (runs of 4+ digits, incl. `1234-5678` / spaced, → "…"). The always-sent snapshot is unchanged (still aggregates only).
- `lib/ai/load.ts` also reads loans + contacts (same cache keys as their routes). Failed side reads become `[]` but are listed in `toolEnv.unavailable` → `people_owed` returns a `warning` instead of a silent $0.
- `app/api/advisor/route.ts`: prompt tells Nova to use `people_owed` for any person question (names typed in Vietnamese/English, accents optional; list all matches) and `find_transactions` for a merchant/purchase/recent-transactions question. Upcoming bills still come from the snapshot (`billsNext30Days`).
- WHY: user wants to ask Nova anything on the platform ("how much does Quý owe me", "upcoming bills", "how much did I pay for Spotify"). Reviewed by Codex (2 passes); fixed its findings (digit masking, merging different people, totals after truncation, silent failed reads, renamed contacts). Tests: `lib/__tests__/ai-tools.test.ts`.

## 2026-11-12 — Chat panel no longer hides behind the iOS keyboard (branch claude/awesome-clarke-3721jf)
**WHAT:** New `hooks/useKeyboardViewport.ts`, used by `components/NovaChat.tsx` while the panel is open on phone widths. It writes the visual-viewport height/offset to `--vvh`/`--vvt` on `<html>`, sets `data-kb` while the keyboard is up, and adds `html.chat-lock` (page scroll locked; rules in `app/globals.css`). The mobile panel is now `left-0 right-0 top-[var(--vvt)] h-[var(--vvh)]` instead of `fixed inset-0`, so it is exactly the visible area. The composer drops its `pb-safe` padding while the keyboard is up (`.nf-chat-composer`). The latest message is re-scrolled into view when the keyboard opens/closes. The input is only auto-focused at ≥768px.
**WHY:** On iOS Safari the layout viewport doesn't shrink for the keyboard, so the full-screen chat sat partly behind it with the header scrolled off, and auto-focus popped the keyboard over the welcome chips immediately.

## 2026-11-10 — Quick-add gets add-transaction extras (branch claude/group-tab-auto-split)
**WHAT:** `QuickAddTransaction` now has the tags field (saved via `parseTagInput`), account balances / owed amounts in the account dropdowns, and the transfer / card-payoff preview — matching the add-transaction modal. Not ported: save-as-template and split-by-category (they depend on page-level state in `transactions/page.tsx`).
**WHY:** Quick-add lagged the full form; user asked for parity.

## 2026-11-10 — Quick-add menu now picks up newly added categories (branch claude/group-tab-auto-split)
**WHAT:** `invalidateCategoriesCache()` in `hooks/useCategories.ts` now also dispatches a `nf:categories-invalidated` window event, and every mounted `useCategories` hook listens for it and reloads (`load()` extracted inside the effect).
**WHY:** The nav quick-add button stays mounted across navigation, so its hook fetched categories once and never again; Settings cleared the sessionStorage cache but the live instance kept stale state. Pages (e.g. add-transaction) remount and re-read the cache, so they looked fine.

## 2026-11-10 — Fix 76 Dependabot alerts (branch claude/fix-dependabot-vulns)
**WHAT:** Bumped `next` + `eslint-config-next` 16.2.4 → 16.4.6 (pinned exact, as before), `next-auth` → 5.0.0-beta.32 (pulls `@auth/core` 0.41.3), and ran `npm audit fix` for transitive packages (vite, postcss, qs, sharp, nanoid, js-yaml, brace-expansion, zod, browserslist, source-map-js, etc.). Added an `overrides` entry forcing `minimatch ^11.0.1` under `@typescript-eslint/typescript-estree` (its ^10 range is vulnerable; lint-only dep). `npm audit` → 0 vulnerabilities. Typecheck, 6642 tests and `next build` pass.
**WHY:** GitHub flagged 76 open alerts (4 critical in next/next-auth/@auth/core, plus highs in next, vite, sharp, etc.).
**Note:** `npm run lint` runs out of memory on this machine both before and after this change (pre-existing, unrelated).

# Current state (as of 2026-12-04)

## Stack
Next.js 16 (App Router; **breaking changes vs older Next — read `node_modules/next/dist/docs/`**), React 19, next-auth v5 (Google OAuth), Google Sheets API (`googleapis`) as the database, Tailwind v4, framer-motion, recharts, lucide-react, Vitest (pre-commit hook runs `typecheck` + `test`).

## Pages (`app/(app)/*`)
dashboard (server component) · accounts · transactions · bills · planning (budgets + goals) · budgets (→ planning) · credit · funding · investments · paychecks · reports · savings · subscriptions · settings. Login at `/`.

## Sheets (tabs)
Settings (key/value) · Accounts `A:R` · Transactions `A:K` · Paychecks · Budgets · Bills · Goals · NetWorthHistory `A:G` · Contacts · Splits · Loans · Funding · Subscriptions.
- Transactions K = `tags` ('|'-joined).
- Accounts Q/R = card `dueDay` / `minPayment`.
- NetWorthHistory F/G = `total` / `liquid` net worth.
- Settings keys added 2026-10: `dismissed_subscriptions`, `dismissed_cancel_reminders`, `dashboard_layout`, `muted_notifications`, `budget_alert_pct`, `bill_reminder_days`.

## Data layer & sync (how numbers stay consistent)
- **Server cache** `lib/cache.ts`: per-instance TTL cache. `cachedOrFetch(key, ttl, fetch, notBefore)` coalesces concurrent misses. `invalidateMany()` always also stales `dashboard` + `badges` (`DERIVED_CACHES`).
- **Write-version cookie** `nf_wv`: `withSession` (`lib/apiRoute.ts`) stamps it on every successful write. Reads pass it as `notBefore`, so another Vercel instance never serves pre-write data.
- **Shared dashboard read** `getDashboardData()`: one cached Sheets batch behind Home, Money Flow, sidebar badges and the bell.
- **Client cache** `lib/client/store.ts`: `ensureResources`/`peekCache` (sessionStorage mirror). It is scoped to the signed-in user (`setCacheOwner`, wiped on owner change/sign-out). A global fetch guard clears it after any write and fires `DATA_CHANGED_EVENT`. The same guard sends API writes (non-GET `/api/*`, except auth and the chat stream) ONE AT A TIME (`writeQueue`), so quick taps can't overlap.
- **Writes are serialized and in place:** `withSession` runs every non-GET handler inside `withWriteLock(spreadsheetId)` (`lib/writeLock.ts`, per instance, re-entrant). Every upsert goes through `upsertRowsById` (`lib/sheets.ts`): one read of column A, existing ids updated where they are (`values.batchUpdate`), new ids appended in one call, duplicate-id rows healed — never delete + re-append. `persistChangedAccounts` writes all changed accounts in one call. The Sheets client retries 429/5xx 5 times from 500ms. `POST /api/settle` marks many loans/splits paid in one request (one append, one balance pass).
- **Refresh hook** `useAutoRefresh` (`hooks/`): refreshes the view on that event, on tab focus and every 60s while visible. The dashboard uses `AutoRefreshOnFocus` → `router.refresh()`.
- **Time:** always use `zonedNow()` / `today()` from `lib/utils.ts` (user time zone). Build YYYY-MM-DD from local fields, never `toISOString()`.

## Key domain logic (`lib/calculations.ts` unless noted)
- **Net worth:** `calcNetWorth(accounts, txs, 'total'|'liquid')`. `buildNetWorthSeries` ends at the live value; estimated months come from transactions. `calcCashFlowProjection` = average monthly net flow (+ loan payoff on the liquid basis).
- **Open tabs:** `Funding.autoSplit` virtual tabs accrue each person's `contributed` from spends (`shiftAutoSplit`, `lib/funding.ts`) instead of upfront pledges; owed math is unchanged.
- **Net worth is "mine only":** fronted cash (loans lent, split shares, funding-tab spends) leaves the account balance and the IOU is never added back; cash held for others in funding pools is subtracted (`calcFundingHeld(fundings)`: per OPEN pool, what's left × others' share of contributions, in the holding account; closed pools hold nothing). Assets = every non-credit/loan account − held; Savings = savings-type accounts − held in them. What people owe the user is reported SEPARATELY by `calcOwedToYou(splits, fundings)` (`lib/receivables.ts`: bill + one-off split remainders + unpaid pledges on open virtual funding tabs; personal 'lent' loans are intentionally not included) and shown under the dashboard net worth hero — never added to the figure, the chart or the saved NetWorthHistory snapshot.
- **Subscriptions:** `detectSubscriptions(txs, today, dismissed)` needs a billing rhythm + fixed price + a non-everyday category (or a known service). `merchantMatches` does whole-word matching.
- **Cards:** `cardPaymentStatus` gives paid/due/overdue from the due day + minimum.
- **Notifications:** `lib/notifications.ts` `buildNotifications(data, ctx, prefs)` honours mute, budget-% and reminder-day settings.
- **Home layout:** `lib/dashboardLayout.ts` holds the card ids and order ('-' prefix = hidden), plus `ONBOARD_COOKIE`.

## UI conventions
- **Page frame & shell:** wrap section pages (and their `loading.tsx`/skeletons) in `.page-shell max-w-*` + `space-y-6 sm:space-y-8`. Anything fixed near the bottom on phones uses `--mnav-bottom` / `--mnav-top` / `--mnav-float` (globals.css), never hard-coded px.
- **Kit:** `Card interactive` only for clickable cards; `Button` variants `primary` (slate, in-page) / `create` (brand blue, app-wide add) / `secondary` / `ghost` / `danger`; `EmptyState` for "nothing yet", `LoadError` for failures; `FitText loading` shows a shimmer instead of $0 before data arrives; `Modal` traps focus and restores it.
- `PageHeader` (title wraps to 2 lines), `LoadError` (error + retry — never leave a spinner on failure), `PullToRefresh`, `SwipeToDelete` (optional leading/trailing actions), `FitText` for amounts in narrow cells, `.hit-area` for ≥44px taps on small icon buttons, `Tilt3D` (2.5D, mouse only).
- Every user-visible string goes through `t()` with keys in `locales/en.json` + `locales/vi.json`. Dates: pass `lang` from `useTranslation()` to `formatDate`/`dateLocale` (the server can't read the cookie → hydration mismatch otherwise).
- **Text display rule:** text shown only in one place must be fully visible (wrap with `wrap-anywhere`); `truncate` only for repeated references whose full text appears elsewhere. Numbers: `FitText`/`AnimatedNumber`/`RollingNumber` (shrink, then wrap).
- Responsive targets: 320–430px phones, 768 tablet (headers stack until `lg`), desktop, and 125% text. App-like: no page zoom (`viewport` in app/layout.tsx).
- Don't export non-component values from `'use client'` files for server use (they arrive as client references).
- **Mascot:** `app/(app)/dashboard/NovaAvatar.tsx` uses two 3×3 transparent WebP sheets from `public/mascots/`, with PNG sources in `design/mascot/codex/`. `lib/mascotSprite.ts` holds gaze and tap helpers. The face stays neutral across health statuses; `STATUS_COLOR` glows and the localized button label convey status. The generated sheets have frame alignment differences that need an art pass for exact body consistency.

## AI layer — Nova (`lib/ai/*`, added 2026-11-10)
- **Model:** not hard-coded. `resolveModel()` (`lib/ai/claude.ts`) = env `NOVA_MODEL` when set, else the newest `claude-opus-*` id (not `-fast`) from Anthropic's Models API, remembered 24h per instance, else `PINNED_MODEL` (`claude-opus-5-5`). If an auto-picked model answers 400/404, `rejectModel()` switches to `PINNED_MODEL` for the day and the call is retried once (chat: only before any text was shown). Via `@anthropic-ai/sdk`, server-only; needs `ANTHROPIC_API_KEY` in `.env.local`. Without it `getClaude()` is null: `/api/advisor` → 503 "not configured", `/api/ai/insights` → `{}` and the UI keeps the template copy. Every call sends the refusal fallback (`betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default'`), so calls use `client.beta.messages`. Chat limit: 120 requests per user per hour (`RATE_LIMIT`, per instance).
- **Privacy:** Claude only sees `buildAdvisorContext()` (`lib/ai/context.ts`): 6-month totals, net worth on the dashboard's basis (funding pools netted out), money owed to you, category vs 3-mo avg, budgets, net worth, cash/emergency months, all active bills (share, overdue, estimate; digits masked), subscriptions by cleaned name, goals, template insights (smart text only — the chat snapshot drops them). Never raw transaction descriptions or last4 (test: `lib/__tests__/ai-context.test.ts`).
- **Chat** `POST /api/advisor`, UI = floating bubble `components/NovaChat.tsx` mounted once in `app/(app)/layout.tsx` (no page/nav entry; open from anywhere with `window.dispatchEvent(new Event(OPEN_NOVA_EVENT))`, as NovaTip's "Ask Nova" does; nothing is sent until the user asks — no auto opener): validated history (`parseMessages`: alternating, user-first/last, ≤19 turns, user ≤2000 chars, assistant turns trimmed to 8000), 30 req/h per user (per-process limiter), streams plain text, effort `medium`, snapshot cached with `cache_control`. Not wrapped in `withSession` on purpose (a chat isn't a write → no `nf_wv` stamp).
- **Smart text** `GET /api/ai/insights`: one structured-output call (effort `low`) → `{insights: {id: {title, body}}, tips: {dashboard, planning, transactions, reports, savings}}`, regenerated only on a material change — cache key = user + lang + `materialFingerprint(context)` (amounts bucketed to 2 significant figures, date ignored, insight ids included), no time-based expiry (one entry per user+lang, per process). Client: `useSmartText()` / `<NovaTip page>` (`components/NovaTip.tsx`, sessionStorage `nf_smarttext_v1`, kept until a write or language change; empty result retried after 5 min). The Money Flow modal overlays AI title/body by insight id.
- `insightContextFor(now, tr, fmt)` (`lib/insights.ts`) builds the month/day context for both `/api/money-flow` and the AI routes so insight ids always match.

## Access
- **Nova tools:** chat can call read-only tools (lib/ai/tools.ts) for history beyond the 6-month snapshot, plus write actions (lib/ai/actions.ts, see below); max 8 rounds per question; `list_records` lists bills, budgets, goals, subscriptions, people and paychecks with the names/ids the record actions take. `people_owed` (loans/splits/group tabs per person, Vietnamese accent-insensitive name prefix) and `find_transactions` (merchant totals ≤24 mo + single transactions for the last 2 months, digits masked) go below aggregates by the user's choice; the snapshot stays aggregates-only.
- **Nova actions (writes):** planners in `lib/ai/actions.ts` (transactions, transfers, group tabs, single paybacks) and `lib/ai/actions-records.ts` (bulk `settle_paybacks`, `add_loan`, `split_expense`, `save_bill`, `pay_bill`, `set_budget`, `save_goal`, `save_account`, `add_paycheck`, `save_subscription`, `save_person`, `save_category`, `delete_record`), shared helpers in `lib/ai/actionCore.ts`. A planner never writes: it returns a card (title + lines) and the request(s) the page itself would send (`plan.requests`, run in order). **Every action waits for the user's OK**: the card's Confirm, the "Confirm all (n)" bar, or a typed yes to the reply that proposed it (`needsConfirm = !approved.has(fp)`); nothing auto-runs. `components/NovaChat.tsx` saves approved cards ONE AT A TIME (queue; statuses pending → queued → running → done/failed/changed) and stops the queue at the first card that isn't `done`. `/api/advisor/execute` re-plans, checks the fingerprint (409 `changed`) and calls the same route handler modules as the manual UI. Rows owned by a tab/loan/split can't be edited/deleted as plain transactions. Model text is stripped of the control marks that delimit cards (`\u001e…\u001f`) and notes (`\u001d`). Not covered by Nova yet: creating a group tab / Group Vault, a bill's sharing people, tax settings, investment holdings, budget/goal ordering, CSV import.
- **Group-tab refunds:** a negative `FundingRepayment` (with a FundingRepay transfer out). "To refund" = `participantOverpaid` (derived). Code summing repayments must allow negatives.
- **Invite-only:** sign-in requires the Google email to be in `NOVAFI_ALLOWED_EMAILS` (lib/allowlist.ts; unset = nobody). Checked at sign-in and on every session read.

## Testing
- `npm test` (Vitest, also the pre-commit hook with `typecheck`).
- **Dev test mode** (no Google needed): `NOVAFI_MOCK=1 npm run dev`, switch user type with cookie `nf_mock_profile` = extreme | negative | empty (lib/devMock.ts, lib/devFixture.ts). Never active in production builds.

## Open items
- Real Google account smoke test after merge (test mode covers the app logic, not Google's API/auth).
- Mascot art: replace or repair the generated Codex sheets if exact body alignment and wide cell margins are required. The user accepted the current visual defects for this implementation.

---

# Change log (newest first)

## 2026-11-10 — Group Tab "open tab": split each bill automatically, pay back any time (branch claude/group-tab-auto-split)
**WHAT:** A virtual Group Tab can now be created as an **open tab** (`Funding.autoSplit`, new Funding sheet column Q `auto_split`; default ON in the New-pool modal): add people by name only, no pledges. Hitting **Spend** splits the bill — your slice defaults to amount ÷ everyone (editable; it follows the amount until you type your own) and the rest is divided equally among the others and ADDED to each person's `contributed`, which `participantOwed` already reduces by paybacks, so repayments, "Owed to You" (`calcOwedToYou`), the dashboard widget and the settle-up flow are unchanged. Cent remainders go to the first people (`splitCents`). Editing/deleting a spend shifts by the difference only (`shiftAutoSplit`, never below 0); editing/deleting a spend row from the ledger does the same via `syncFundingTxAmount/Removal` (transfer row = others' portion, expense row = host's). The pool card shows Spent / Paid back / Still owed instead of Pool / Remaining; the spend modal shows "each of the other N owes you $X"; the edit-pool modal hides amounts for open tabs (people with no share yet are kept). Classic fixed-pledge tabs and real Group Vaults are untouched. New i18n keys under `funding.*` (en + vi). Tests in `lib/__tests__/funding.test.ts`.
**WHY:** the host fronts money without knowing the final total, so upfront pledges don't fit — the split must happen when the bill is spent. Known limit: shares are stored running totals, so adding someone later only splits FUTURE bills (they owe nothing for past ones) and removing someone drops their share.

## 2026-11-10 — Nova chat: on-demand read-only tools for cash-flow history (branch claude/novafi-email-allowlist)
- `lib/ai/tools.ts`: 5 tools Nova can call from the chat — `monthly_history` (≤24 mo), `category_trend`, `top_merchants`, `account_flows` (per-account in/out/transfers per month = savings + money-flow history), `cash_flow_outlook` (reuses `calcCashFlowProjection` + `calcLongestUntouchedSavings`). Whole dollars, months as parallel arrays, inputs clamped, errors returned as JSON (never throw). Merchant NAMES allowed (via `normalizeMerchant`); never raw descriptions, ids, single-purchase dates or account numbers. Tests: `lib/__tests__/ai-tools.test.ts`.
- `app/api/advisor/route.ts`: bounded tool loop (max 3 tool rounds, last round has no tools), text streamed across rounds; tools + snapshot cached as one prefix (`cache_control` on the last tool and the snapshot). The persona in `claude.ts` is unchanged (shared with smart text, which has no tools). `loadAdvisorInputs` now also returns `toolEnv` (already-loaded data; no extra Sheets reads).
- WHY: the always-sent snapshot only covers 6 months of aggregates, so Nova couldn't answer savings-history / money-flow questions. Tools fetch deeper history only when a question needs it, so ordinary chats cost the same tokens as before. Storage stays Google Sheets (user asked about Supabase; not needed for this).

## 2026-11-10 — Invite-only sign-in: email allowlist (branch claude/novafi-email-allowlist)

WHAT:
- `lib/allowlist.ts`: `isEmailAllowed(email)` checks `NOVAFI_ALLOWED_EMAILS` (comma/semicolon/space/newline separated, case-insensitive). Unset/empty = nobody can sign in (fail closed) — the owner must list their own email. Tests: `lib/__tests__/allowlist.test.ts`.
- `lib/auth.ts`: new `signIn` callback allows only Google-verified (`email_verified`) emails on the list; `jwt` callback re-checks on every session read and returns `null` (clears the session) if the email was removed, so revoking needs no sign-out. `pages.error = '/'`.
- Login page (`app/page.tsx`) reads `?error=` and shows an amber notice: AccessDenied → "This account isn't approved yet — NovaFi is invite-only, ask the owner to add your Google email"; other errors → "Sign-in didn't work". Strings `login.accessDenied*`, `login.signInError*` (en/vi).
- Dev mock mode is unaffected (it bypasses next-auth).

WHY: user: "we should have an email allowlist in the sign-in option. everyone wants to sign up need my permission." Also caps who can spend the owner's ANTHROPIC_API_KEY via Nova. To grant access: add the email to `NOVAFI_ALLOWED_EMAILS` (`.env.local` + hosting env) and restart/redeploy. If requests become frequent, upgrade to a stored list with an in-app approve button.

## 2026-11-10 — Rebased Nova onto master; Codex-designed chat with the Nova mascot (branch claude/novafi-ux-perf-networth)

WHAT:
- Branch fast-forwarded to origin/master (ca24026, 15 commits incl. funding reimbursements, "held for others" from pools, money-owed line, Nova sprite sheets); the uncommitted Nova work was stashed and re-applied (only memory.md conflicted — both logs kept).
- Adapted to master: `calcNetWorth` now takes funding pools, so `lib/ai/load.ts` reads `funding:` + `splits:` (same cache keys as the dashboard, failures → []) and `buildAdvisorContext(data, now, insights, { fundings, splits })` nets out money held for others and adds `owedToYou` (`calcOwedToYou`, not part of net worth). Persona mentions it.
- `components/NovaFace.tsx`: static sprout-bear mascot from `public/mascots/nova-*.webp` via `lib/mascotSprite` (`reaction` = blink/heart/sparkle/surprised/starstruck/bashful/sleepy/dizzy/delighted, null = front pose). Replaces every Sparkles icon in the chat and in `NovaTip`.
- Chat visual redesign by Codex (`codex exec`, brief limited to NovaChat/NovaTip, logic untouched): white header with Nova, cream welcome card with a large delighted Nova, wrapping suggestion pills, Nova avatar on replies/typing, clearer send enabled/disabled states, 44px controls. Claude follow-up after a browser check: on desktop the panel hugs its content while empty and only takes the fixed 560px height once chatting (removes the big empty gap).

WHY: user: "have codex design the chat interface … rebase master then implement this feature then check to see what's should be done differently … add [the NovaFi iconic character] into our chat interface instead of the boring 'star' logo."

## 2026-11-10 — Nova chat: ask-first, shorter text, short answers, redesigned panel (branch claude/novafi-ux-perf-networth)

WHAT:
- No auto answer: removed the hidden opener; the panel opens on a welcome line + 4 short suggestion buttons and Nova only replies when asked. ↺ now just clears the chat. `advisor.opener` removed.
- Shorter UI copy (en/vi): subtitle "Your money coach", placeholder "Ask Nova…", disclaimer "AI can make mistakes. Not financial advice.", shorter chips and error lines, new `advisor.welcome`.
- Short, organized answers: chat system prompt now asks for ≤80 words — one direct sentence + up to 3 bullets with the key numbers, no greeting/headings/closing question, rounded amounts, odd data only if it changes the answer. Persona line simplified.
- Redesign (`components/NovaChat.tsx`): gradient indigo→purple header, Nova avatar on replies, gradient user bubbles, bouncing typing dots, centered welcome state, pill input + round send button, framer-motion open/close, line-based Markdown renderer (bullets with dots, mixed sentence + list).
- Errors no longer pollute history: `/api/advisor` streams failures as `STREAM_ERROR_MARK` (`\u0000`) + i18n key (`lib/ai/shared.ts`); the client shows them as a status line and drops the exchange instead of saving "Couldn't answer" as a Nova message.

WHY: user: "reduce the text … keep it simple, and wait for the user ask to answer, not auto answer … try to be organize and short", then "the UI of the chat interface does not look good". Verified in the browser against the user's dev server with a live key (one transient Anthropic "Connection error" seen, retry succeeded).

## 2026-11-10 — Nova chat becomes a floating bubble (branch claude/novafi-ux-perf-networth)

WHAT: Replaced the `/advisor` page + its Sidebar/mobile-nav entries with `components/NovaChat.tsx`: a gradient bubble (bottom-right, above the mobile nav at `bottom-[104px]`, `z-[55]` under modals/PWA prompt) that opens a chat panel — full-screen on phones, a 400×640 floating card on desktop. Mounted once in the app layout, so the conversation survives navigation and keeps streaming while closed (a pulse dot shows on the bubble). Nothing is fetched until the first open. Esc / X closes; ↺ starts a new chat. NovaTip's "Ask Nova" now opens the bubble via the `nova:open` window event. Strings: `advisor.openChat`, `advisor.close`; `nav.advisor` removed. Verified in the browser with a live key: streamed analysis on mobile and desktop layouts, Esc close, reopen from the tip.

WHY: user: "let's have it as bubble chat so we can easily click to chat, so we don't have to navigate it."

## 2026-11-10 — Smart text regenerates on material change, not every 6h (branch claude/novafi-ux-perf-networth)

WHAT: `/api/ai/insights` no longer expires on a timer. Its cache key is `materialFingerprint(context)` (`lib/ai/context.ts`): every amount (also numbers inside insight text) bucketed to 2 significant figures (~5% steps), the date dropped, insight ids kept — so the copy is rebuilt only when a figure moves materially or a warning appears/clears. A new fingerprint evicts the user's old entry. The prompt now asks Claude to quote amounts at the same 2-significant-figure precision so cached text never shows a stale exact figure. Client (`useSmartText`) dropped its 30-min refresh; it refetches only after a write or a language change (the server then decides if it is material). Tests in `lib/__tests__/ai-context.test.ts`.

WHY: user: "the text doesn't have to be regenerated every 6 hours, just change when the amount change and effect others critically".

## 2026-11-10 — Nova AI advisor + Claude-written smart text (branch claude/novafi-ux-perf-networth)

WHAT:
- New `/advisor` chat page (Sidebar overview group + mobile nav): opens with a hidden prompt so Nova starts with an analysis of this month's money flow, then free-form follow-ups and suggestion chips. Answers stream from `POST /api/advisor` (Claude Sonnet 5.5, `@anthropic-ai/sdk` 1.7). Tiny safe Markdown renderer (bold, lists, paragraphs) — no HTML injection.
- Smart text: `GET /api/ai/insights` rewrites the rule-based Money Flow insight cards in natural language and writes one "Nova tip" per page; `<NovaTip/>` added under the header of dashboard, planning, transactions, reports and savings. Template copy stays as fallback.
- `lib/ai/claude.ts` (client, persona, request guards, rate limiter), `lib/ai/context.ts` (aggregate snapshot), `lib/ai/load.ts` (shared route loader), `lib/ai/shared.ts` (client-safe types/limits). `insightContextFor()` extracted into `lib/insights.ts` and reused by `/api/money-flow` (behaviour unchanged).
- `advisor.*` + `nav.advisor` strings in en/vi. Tests: `lib/__tests__/ai-context.test.ts` (no descriptions leak; snapshot shape; chat guards; rate limit).

WHY: the user asked for an AI financial advisor that analyzes their money flow through the Claude API, plus "smart text across the platform instead of the boring hardcoded text". Choices made with the user: chat advisor, aggregates only (no transaction descriptions), Sonnet 5.5, smart text = insight cards + page tips.

Codex review (`codex review --uncommitted`, run outside the sandbox) found 4 P2 issues, all fixed: (1) smart-text cache key now hashes the whole snapshot, not just insight text, so budget changes regenerate tips; (2) `useSmartText` reloads mounted consumers on `DATA_CHANGED_EVENT`, and a generation counter stops pre-write requests from re-caching; (3) the advisor opener effect is restartable under React Strict Mode (it used to leave an empty answer); (4) long earlier Nova answers are trimmed to 8000 chars server-side instead of rejecting every follow-up.

Notes: `.env.local.example` could not be read from the agent sandbox, so `ANTHROPIC_API_KEY=` still needs adding there by hand. Full-repo `npm run lint` crashed node (V8 abort) in the sandbox; lint on the changed files passes with two `set-state-in-effect` warnings (same pattern as the existing sessionStorage restore in MoneyFlowButton).

## 2026-10-23 — Funding: real-pool spends can be paid with another card, then reimbursed by button (branch claude/report-print-preview)

- WHAT: A real pool (Group Vault) spend's "Charge from" is now a choice (any checking/savings/cash/credit account, plus the pool's own account labelled "(pool account)"); before it was locked to the pool account. A spend charged to another account is "owed back": the spend row shows "Owed back to <card>" with a **Reimburse** button, and the pool card shows an amber "The pool owes $X back…" banner. Reimburse (after a confirm) records ONE `transfer` pool account → that account for the full spend, category `FundingReimburse` (`FUNDING_REIMBURSE_CATEGORY`), and stores a `FundingReimbursement { id (tx id), spendKey, amount, account, date }` on the pool (`Funding.reimbursements`, new Funding sheet column P `reimbursements_json`; existing sheets keep their old header row, data still lands in P). A paid-back spend shows "Paid back to <card> · <date>" with an Undo button (reverses the transfer). Helpers in `lib/funding.ts`: `spendReimbursement`, `needsReimbursement`, `owedBackTotal`, `buildReimburseTx`, `rebuildReimbursement`. Editing a paid-back spend re-creates its payback for the new amount/account on the original date (dropped if it's now paid from the pool account); deleting a spend reverses its payback; deleting a pool reverses paybacks (`app/api/funding/route.ts`); `referencedTxIds`, `repointRealPoolAccount` (legacy migration), `syncFundingTxAmount`/`syncFundingTxRemoval` and the activity log ("Paid back") all include them. `app/api/transactions/route.ts` reconciles pools when a `FundingReimburse` row is edited/deleted from the ledger. `FundingReimburse` added to `RESERVED_TRANSFER_CATEGORIES` (never counted as saving). i18n keys added under `funding.*` (en + vi).
- WHY (user): "if I select one account to save/deposit money in, but when spend, it should give me an option to select different account/card and will repay to that account accordingly" — and they picked "later, by button" over automatic repayment. The spend counts toward the pool's `spent` right away; the payback moves money between two of the user's own accounts, so net worth is unchanged by it.
- Verified: typecheck, 758 tests (new reimbursement tests in `lib/__tests__/funding.test.ts`); no new lint warnings. In `NOVAFI_MOCK=1` dev mode on an iPhone viewport: created a real vault held in Cash, spent $40 with the Amex card (card +$40, hint + banner + "Owed back" shown), Reimburse moved $40 Cash → Amex (card back to its original balance), Undo reversed it and the spend showed as owed back again.

## 2026-10-23 — "Held for others" now comes from each funding pool, not from ledger rows (branch claude/report-print-preview)

- WHAT: `lib/calculations.ts` `calcFundingHeldByAccount` / `calcFundingHeld` now take `Funding[]` instead of `Transaction[]`, and `calcNetWorth(accounts, fundings, basis)` likewise. For each OPEN pool: held = (totalContributed − spent, floored at 0) × (others' contributions ÷ totalContributed), credited to the real pool's `poolAccountId` (or a legacy virtual pool's `account` when it has a `contributionTxId`). Closed pools and other virtual pools hold nothing. Callers updated: dashboard (Assets, Savings, net worth hero and snapshot), Accounts page (net worth, assets — it now loads `funding` and no longer loads `transactions`), Savings page (Total Saved — now also loads `funding`). The dashboard skips saving this month's NetWorthHistory snapshot when the funding read fails, so a figure missing the deduction is never stored. Tests rewritten for the new rule, including the user's real vaults.
- WHY (user): Assets ($843.42) was lower than Savings ($984.52), and both looked too low. The old ledger-based figure subtracted $2,623.34 "held for others", more than others had ever put in ($2,350.13 across both vaults). The user's vaults: "Iphone" (real, Costco account, Ba $1,000 in, $1,507.42 spent → $0 held) and "Family Trip" (real, Saving (vacation) account, others $1,350.13 of $1,800.13, $393.62 left → $295.22 held). Decided with the user: proportional split of what's left; closed pools are ignored (leftover counts as the user's); Assets keeps counting every non-debt account (savings, investment, checking, cash), and goals count only through their linked account (unlinked goal amounts would double-count).
- Verified: typecheck, 752 tests; touched-file lint has no new warnings. In `NOVAFI_MOCK=1` dev mode Home, Accounts and Savings render and agree (the mock data has no pools, so the pool math is covered by the unit tests).
- Still open: real pools paying a spend with another card/account, with a later "Reimburse" button that pays that account back from the pool (user picked "later, by button"). Not started.

## 2026-10-23 — Reports: PDF button opens a visible preview with Print / Share (branch claude/report-print-preview)

- WHAT: `app/(app)/reports/page.tsx` `handleExportPdf` no longer writes the report into a hidden 0×0 iframe and calls `print()` on it. It now opens a full-screen preview overlay (safe-area padded, z-[100]) that shows the same `reportToHtml` output in a visible `<iframe srcDoc>`, with Close, Share and Print buttons. Print calls `print()` on the visible frame (falls back to `window.print()`). Share uses `navigator.share({ files: [novafi-report-YYYY.html] })` when the device can share files (the iOS share sheet offers Print / Save to Files), otherwise it downloads the HTML file. New i18n keys `reports.previewTitle`, `reports.print`, `reports.share` (en + vi).
- WHY (user): tapping the Report's PDF button did nothing in the iPhone home-screen app. Printing an off-screen iframe is unreliable/blocked in iOS standalone web apps. The user chose a "report preview page" (no new PDF library) over generating a real .pdf file.
- Verified in `NOVAFI_MOCK=1` dev mode at an iPhone 13 viewport (Playwright/Chromium): the preview opens and renders the report. Real-iPhone print/share is not yet verified. Typecheck, 752 tests and touched-file lint clean (one pre-existing lint warning).
- Follow-up: the Savings/Assets fix is in the 2026-10-23 "held for others" entry above.

## 2026-10-21 — Dashboard: show money owed to you separately from net worth (branch claude/jolly-heisenberg-wep341)

- WHAT: new `lib/receivables.ts` `calcOwedToYou(splits, fundings)` → `{ splits, funding, total }`. Splits = `splitRemaining` over every `Split` row (recurring bill splits AND one-off expense splits share the sheet), funding = `totalOwed` over open (`!closed`) non-real (virtual) pools. The dashboard server component now also reads `splits` + `funding` (same `cachedOrFetch` keys/TTL/write-version as their API routes; a failed read falls back to `[]` so Home never breaks) and the net worth hero shows a line "$X owed to you · not counted in net worth" (only when > 0). New i18n key `dashboard.owedToYouSeparate` (en + vi). Tests: `lib/__tests__/receivables.test.ts`.
- WHY: the user wants the liquid net worth to be their own money only, with what others owe them kept visibly apart. Audit result: net worth already excluded receivables (lending/fronting moves the cash out of the balance and the IOU is never added back; funding-held cash is subtracted), so no calculation changed — the gap was that the owed amount was shown nowhere near net worth. Personal 'lent' loans were deliberately left out of the figure (the user picked splits + funding only). The figure is not saved into NetWorthHistory (placement was dashboard card only).
- Verified in `NOVAFI_MOCK=1` dev mode: a $120 one-off split with $20 repaid renders "$100.00 owed to you…"; with no splits the line is hidden. Typecheck, 752 tests and lint clean.

## 2026-10-21 — Net worth trend: label every month on the x-axis (branch claude/intelligent-euler-72c25f)

- WHAT: `NetWorthTrendChart` (`app/(app)/dashboard/DashboardRecharts.tsx`) — `XAxis` now has `interval={0}` so every month (up to 12 history + projected) is labeled. Recharts' default `preserveEnd` silently skipped ticks it judged crowded, so users saw gaps like "Jan, Mar, May…". A `ResizeObserver` on the chart `<figure>` measures the plot width; when a label slot is narrower than ~50px (phones) the labels tilt −45° (11px, axis height 52, chart height `h-60`) instead of being dropped. Wide screens keep the horizontal 12px labels.
- WHY (user): "for the net worth trend, make sure the horizontal bar has the full months" — confirmed they meant *show every month label* (not full month names, not padding to 12 months).
## 2026-10-21 — Replace live Nova with interactive Codex sprite sheets (branch claude/festive-edison-p5rcvh)

Replaced the dashboard's inline SVG mascot with two layered 3×3 WebP sheets and kept the `<NovaAvatar status size />` API. Added matching PNG sources under `design/mascot/codex/`, pure gaze/tap helpers and tests, a localized English/Vietnamese accessible label, status-tinted glow, and the demo's pointer/touch/keyboard, hold, dizzy, scroll, sleep/wake, haptic, and reduced-motion behavior. Removed the unused SVG-era `lib/mascotLook.ts` and test. The user chose neutral gaze and idle across every financial health status; taps cycle heart/sparkle/delighted regardless of status.

The referenced chat and branch did not contain the selected Codex PNGs, so new sheets were generated from its recorded prompts. They have real alpha, 3×3 equal cells, and correct viewer-left direction. They do **not** meet the exact-body and wide-margin requirements: scarf/body details shift between cells, and some opaque pixels sit close to cell edges. The user explicitly approved proceeding with those defects disclosed. WebP files are 266 KB and 312 KB. `npm ci`, typecheck, touched-file ESLint, 744 tests, and production build passed; Chromium desktop/mobile browser checks and screenshots are recorded in the handoff. Real-device haptics and iOS Safari remain unverified.

## 2026-10-21 — Mascot v2 design contest: sticker-style Nova sprite sheets, prompts for Codex/Gemini, interactive demo (branch claude/festive-edison-p5rcvh)

Direction change after the SVG-Nova pass: the user wants a mascot drawn like the koboyo.com/page-mascot gallery
(cute sticker-style chibi bust) and interactive, **plus mobile interactions**, and wants to run the same brief through
Codex and Gemini and "take whatever's better". Decided with the user: the character is **"Nova reborn"** (cream-furred
forest sprite, green sprout on the crown, leaf-green scarf with a gold N coin). **Design/assets only — nothing in `app/`
is wired to these sheets yet**; the live dashboard still uses the SVG `NovaAvatar`. Wiring the winner (and mapping
`HealthStatus` onto idle frames) is a follow-up once a candidate is chosen.

Format follows nilbuild/page-mascot (MIT; spec read from its `skills/page-mascot` docs and `mascot.tsx`): two 3×3
transparent PNG sheets, one bust per cell. `directions.png` = up-left, up, up-right / left, centre, right / down-left,
down, down-right (calm face, only the head turns). `reactions.png` = closed-arc eyes, heart, sparkles / surprised,
starstruck, bashful / sleepy, dizzy, delighted.

### Files (all under `design/mascot/`)
- **`claude/generate.mjs`** — draws both sheets from vector shapes and renders 1536² transparent PNGs via headless
  Chromium (`node generate.mjs <playwright-module-dir>`). One `nova()` function draws the whole bust, so the
  body/scarf/coin is the same drawing in all 18 cells. Head turn is faked with parallax: head group shifts/rotates, face
  group shifts and compresses toward the far side, muzzle gets extra parallax, the ear on the turned side foreshortens,
  the face is clipped to the head and the outline redrawn on top (otherwise far-side blush leaked past the silhouette).
  Fur is a procedural outline (ellipse anchors joined by outward-bulging quadratics). Bottom 10% fades out.
- **`claude/{directions,reactions}.png` + `.svg`** — generated output (SVG kept as the editable source).
- **`demo.html`** (no build step; serve `design/mascot/` and open `/demo.html`, or `?set=codex|gemini` to load
  `./<set>/{directions,reactions}.png` — set name is sanitised to `[a-z0-9_-]`). Port of page-mascot's logic: 8 sectors,
  70px dead zone, hysteresis, squash via WAAPI (skipped under reduced-motion), blink→payoff taps, 4 quick taps → dizzy.
  **Mobile additions:** tap = squash + haptic (`navigator.vibrate`); press-and-hold 500 ms = bashful (softer buzz, release
  doesn't also fire a tap, context menu suppressed); finger drag **on Nova** steers the head (pointer capture,
  `touch-action: none` on the button only); scrolling the page makes Nova glance up/down; ~18 s idle = sleepy zzz, and a
  touch while asleep wakes it with "surprised" instead of counting as a tap; keyboard Enter/Space pokes.
- **`PROMPTS.md`** — the brief: character description, ready-to-paste prompts for Codex (real-alpha route, 1A/2A) and
  Gemini (flat-magenta route, 1B/2B), run instructions, and a 6-point scorecard for picking the winner.
- **`tools/key.py`** — magenta chroma-key with edge unmixing (estimates each edge pixel's background fraction from
  `min(R,B)−G`, then solves for the true foreground colour). Needed for the Gemini route (opaque images only).
  Magenta not green because Nova has green parts.

### Decisions worth remembering
- **Touch-follow is scoped to touches that start on Nova, not the whole page.** First version tracked any finger
  anywhere; a wide horizontal drag triggered the browser's own history-swipe navigation (test page went to
  `about:blank`). Hijacking page gestures would also be wrong inside the real app.
- **First key.py (colour-distance + despill) left a magenta fringe** — edge pixels that were anti-aliased against
  magenta stayed opaque but pink-tinted (14k px on our own sheet). Replaced with the unmixing approach above.
- Mobile gestures need **no extra art**: the nine expression frames already cover them.

### Verification
Rendered both sheets over an off-white background and reviewed all 18 frames. Numeric checks: body is identical across
cells (only ~27 anti-aliased edge px/cell differ by column), smallest clearance to any cell edge 4.7%, bottom of body
identical in every cell. `key.py` round-trip on our own sheet: 0 of 808,180 solid pixels changed, 0 magenta-looking
pixels left. Headless-Chromium test of `demo.html`: 21/21 pass — desktop gaze in 6 positions incl. dead zone, click →
blink → heart, keyboard Enter, and (iPhone 13 emulation + CDP touch) tap, hold → bashful with no extra tap on release,
drag left/right, lift → recentre, 4 taps → dizzy, 18 s idle → sleepy, touch wakes it. **Not verified:** real-device
haptics (`navigator.vibrate` is unsupported on iOS Safari — silently skipped), and no Codex/Gemini sheets exist yet, so
the comparison itself hasn't happened.

---

## 2026-10-21 — Interactive Nova mascot: cursor-following head/eyes + poke reaction (branch claude/festive-edison-p5rcvh)

Inspired by nilbuild/page-mascot ("watches the cursor and blinks when you poke it"). That project is
raster sprite sheets (9 head directions + 9 expressions) that need an image model to draw; we kept our
existing inline-SVG Nova and added the *behaviours* instead — no new dependency, no new assets, and the
health-status moods are untouched. Decided with the user: SVG approach, dashboard banner only (made
slightly larger), click reaction depends on health status.

### 1. Pure helpers — `lib/mascotLook.ts` (new)
- `computeLook(dx, dy, deadZone, ramp = deadZone*3)` — pointer offset from Nova's centre (px) → gaze `{x, y}` in
  [-1, 1]. Inside the dead zone → `{0,0}` (settles instead of jittering when the cursor is on top of Nova);
  beyond it, smoothstep ease-in over `ramp` px then holds at full deflection along the pointer's angle.
  Non-finite input returns centre, never NaN.
- `reactionFor(status)` → `'joy'` (great/good), `'surprise'` (neutral), `'worry'` (warning/danger).
- `lib/__tests__/mascotLook.test.ts` (new): dead zone, angle + saturation, easing monotonicity, NaN/Infinity guard,
  status→reaction mapping.

### 2. `app/(app)/dashboard/NovaAvatar.tsx`
- **Cursor following.** `pointermove` on `window` → `computeLook` (dead zone = `size * 0.55`) → two `useMotionValue`s →
  `useSpring` (stiffness 170 / damping 18) → `useTransform`s. Three layers so it reads as a head *turning*, not just
  eyes sliding: whole head group rotates up to 4° about its feet (`transformOrigin: 50% 100%`), the face group shifts up
  to 1.5 / 1.0 units, and iris+pupil+catchlights shift up to 1.5 / 1.3 units. Ignores `pointerType === 'touch'`; also
  re-aims on `scroll` (Nova moves under a still cursor) and recentres on window `blur` / `mouseleave`. Skipped entirely
  under `useReducedMotion`. Listeners are all removed on cleanup.
- **Poke reaction.** The root is now a real `<motion.button>` (keyboard Enter/Space pokes too; focus-visible ring;
  `aria-label` carries the status, the SVG is `aria-hidden`). Replaces `role="img"` on the SVG. A poke sets a
  short-lived `reaction` (900 ms joy / 700 ms otherwise, timer cleared on rapid re-poke and on unmount):
  - **joy:** eyes → happy arcs, open smile, blush, ears perk, gold star burst (re-keyed per poke so rapid clicks restart it).
  - **surprise:** "o" mouth, brows lifted, pinprick pupils, ears up.
  - **worry:** wobbly mouth, danger brows, pinprick pupils, ears pinned back, sweat bead, side-to-side shake.
  Squash/shake keyframes (`SQUASH`) play on a *new inner wrapper div* anchored at its feet, kept separate from the idle
  loops so the two never fight over the same transform. Under reduced-motion the expression still shows but the
  squash and star burst are skipped.
- Mood data (`MOODS`) and the existing welcome-back wave are unchanged; overrides are derived from them.

### 3. `app/(app)/dashboard/DashboardCharts.tsx`
- Health banner `NovaAvatar` bumped `size={56}` → `size={72}` so the interaction is easier to notice.

### Verification
`tsc --noEmit` clean; eslint 0 errors (only the pre-existing `set-state-in-effect` warning in `DashboardCharts.tsx`);
`vitest` 674 passing. Rendered all five moods in headless Chromium: gaze follows the cursor to opposite corners, and
the joy / surprise / worry poke reactions each rendered correctly (temporary preview page, since deleted). Not verified:
touch devices and reduced-motion in a real browser (both are code-path gated, not visually tested).

---

## 2026-10-21 — Self-testing: dev test mode, Codex edge-case tests, Playwright audit + the bugs they found (branch claude/novafi-ux-perf-networth)

WHY: the user's `npm run dev` showed "server error" — that was the sandbox (no DNS: `getaddrinfo ENOTFOUND fonts.googleapis.com`, then next-auth `fetch failed` → `/api/auth/error?error=Configuration` 500), not app code. Google sign-in can't run there, so the app got a way to test itself end-to-end with extreme data for different kinds of users.

- WHAT: DEV-ONLY test mode — `lib/devMock.ts` (in-memory Google Sheets client: get/batchGet/update/batchUpdate/append/clear/addSheet/deleteDimension; mimics missing-tab 400s, trailing-cell trimming, formatted-vs-unformatted values) + `lib/devFixture.ts` (deterministic data dated relative to today). On only with `NOVAFI_MOCK=1` and `NODE_ENV !== 'production'`; `getSheetsClient` and `auth()` swap in the mock + a fake user. Profiles via cookie `nf_mock_profile`: `extreme` (≈$9.9B balances, 80–100-char EN/VI names, long tags, >2,000 transactions), `negative` (overdrawn, card over limit, loans, overdue bills), `empty` (new user). Run: `NOVAFI_MOCK=1 npm run dev`.
- WHAT: `lib/__tests__/devMock.test.ts` runs the real lib/sheets.ts against it; `lib/__tests__/codex-edge-cases.test.ts` (written by Codex) — huge/negative/zero values, cent rounding, 500-char/diacritic/emoji names, '|'/',' in tags, leap years + month ends, time zones, 20k-row performance.
- FIX (found by the mock test): the dashboard batch parser had private copies of the account/budget/goal/paycheck row parsers that ignored newer columns → card due day + minimum were dropped on Home and in the bell (card-due alerts could never fire), budgets/goals lost their order. Now uses the shared parsers; ranges widened to the position columns.
- FIX (found by Codex): `roundCents` returned -0 (0.30 − (0.10 + 0.20)) → "-$0.00". Now `|| 0`.
- FIX (found by Playwright): "Hydration failed … tree will be regenerated" on EVERY client page after a reload — pages read the client cache (`peekCache`) during their hydration render, which the server never had. `peekCache` now returns null until the first client-side navigation (`markAppHydrated()` from `CacheSync`, during render, keyed on the pathname changing — pages hydrate in their own Suspense boundary after the shell, so an effect was too early). Soft navigations still render instantly from cache.
- FIX (Playwright, extreme data): Home pie-legend + Reports category amounts (fixed `w-20`) → `min-w-20 shrink-0 whitespace-nowrap tabular-nums`; net-worth "+$X since …" badge pushed "Projected" out → row wraps; budget bars "$X / $Y" cut off → row wraps; health-score detail "No budgets set" overflow; "33604.3 mo" → `formatMonthsCovered()` caps at "99+"; Planning summary, Paychecks YTD and Credit stat amounts → `FitText`; Planning goal footer wraps ("Add money" was cut off); Subscriptions long account/category names truncate; Planning "of $X" wraps.
- FIX (Playwright): Home "↑ 130349% vs last mo" in green when net worth fell from −$60k to −$100M — `pctChange` divided by a negative base. Now divides by |prev|; badge caps at "999+%".
- FIX (a11y, found driving forms by label/role): shared `Input`/`Select` only linked the label when a page passed an id (most didn't) → auto `useId()`; shared `Modal` had no `role="dialog"`/`aria-modal`/title link and an unlabeled close button → added.
- RESULT: audit of 13 pages × 3 profiles × 375/1280 × light/dark × EN/VI: no horizontal page overflow, no load errors, no hydration/page errors; end-to-end flows verified (add a $99,999,999.99 transaction with a 250-char description + long tag → listed, Undo shown, Home net worth updated; "Not a subscription" persists after reload; Customize Home hides a card; Home → Transactions client navigation ≈0.7s).
- Git: removed all 57 old stashes (WIP from May; recoverable via `git fsck` until GC).
- FIX (Playwright, Vietnamese): server and browser formatted dates in different languages ("October 2026" vs "tháng 10 năm 2026") → hydration mismatch for every Vietnamese user. `formatDate`/`dateLocale` read the language from `document.cookie`, which the server render can't see. All 35 call sites now pass `lang` from `useTranslation()`; `formatMonthLabel(ym, lang)`. Bills cash-flow calendar weekday letters localized.
- RESPONSIVE (user: "different devices have different scale"): audited 320/360/390/414/430 phones, 768 tablet, 1024/1440 desktop and 125% root text ("Larger Text"), EN + VI, extreme + negative data. Fixes: shared `.stat-label` utility (smaller/tighter uppercase card labels on phones, ellipsis last resort) on Home/Transactions/Bills/Planning/Investments/Paychecks/Credit stat cards; `PageHeader` and its action buttons stack until `lg` (header buttons were cut off on 768px tablets); Paychecks rows stay stacked until `lg` (+ "Wages"/"Tips"/empty-state strings translated); health-score rows (label w-24/28 truncate, bar min width, detail truncate); stat cards `min-w-0` + `[overflow-wrap:anywhere]` for long notes; Investments totals `FitText` and tighter card padding on phones; Planning budget header wraps amounts onto their own line, "left/over" line and MoM line wrap, linked-account name clamps to 2 lines; Recent transactions truncate description and keep the amount; Bills cash-flow header wraps; Savings institution truncates (+ labelled 44px icon buttons); transaction tag chips `max-w-full`.
- TEXT DISPLAY RULE (user): text the user can ONLY read in that spot must be shown in full — wrap (`wrap-anywhere`), never "…": transaction descriptions + split-group descriptions + tags + loan notes + Income/Spending/Net totals (Transactions), detected + tracked merchant names (Subscriptions), pool spend descriptions + activity log (Funding), notification titles, stale-savings message, health-score labels/details, Customize/checklist labels, Settings contacts, `ExpandableCard` titles, stat labels (`.stat-label` now wraps/hyphenates). Ellipsis ("truncate") is kept ONLY for repeated references whose full text lives elsewhere (account/category/contact names in meta lines, goal/bill names on their own pages, Home's recent-transaction preview). `FitText`, `AnimatedNumber` and `RollingNumber` shrink to minSize and then WRAP instead of clipping.
- FINAL PASS: transaction + split rows reflow (description keeps ≥11rem; amount/actions drop below on tiny phones instead of squeezing the text into a sliver); health-score rows = label·detail·points line + full-width bar (fit any width); Home budget-bar footer wraps; Planning 50/30/20 bucket amounts + plan-modal amounts get real break points (pieces were joined by margins only, so there was no place to wrap); swipe action panels are transparent at rest (a red edge bled through rounded row corners); `haptic()` skips vibration before the first user interaction (browser logged an error when a celebration fired on load). Final audit: 0 console/hydration errors, 0 page overflow, 0 cut-off text across 320/360/390/414/430/768/1024/1440 + 125% text, EN/VI, extreme/negative/empty data.
- APP-LIKE (user: "disable page zoom"): `export const viewport` in app/layout.tsx — `maximumScale: 1, userScalable: false` (no pinch/double-tap zoom where the browser allows it; no iOS auto-zoom when focusing a field); `touch-action: manipulation` (no double-tap zoom, no 300ms tap delay) and `text-size-adjust: 100%` (no font inflation on rotate) on `html`. Manifest already `display: standalone`. Trade-off: iOS Safari still permits pinch-zoom by design (accessibility); large text is supported via rem layouts (audited at 125%).

---

## 2026-10-21 — UI: 2.5D depth on login + net-worth hero (branch claude/novafi-ux-perf-networth)

Plan Section 8B (user chose polish + 2.5D, no 3D library).
- WHAT: `components/ui/Tilt3D.tsx` — framer-motion (already installed) CSS 3D tilt (≤4–5°) toward a MOUSE pointer + a soft radial glare; touch input and prefers-reduced-motion render the plain child (no motion/battery cost).
- WHAT: Login card wrapped in Tilt3D with two offset translucent "stacked cards" behind it (static depth visible on phones too). Dashboard net-worth hero wrapped in Tilt3D + a layered brand-tinted shadow.
- WHY: depth/"3D" feel the user asked for without three.js (~150–600 KB, GPU/battery) — conflicts with speed being priority #1.

---

## 2026-10-21 — Convenience: first-run checklist on Home (branch claude/novafi-ux-perf-networth)

Plan Section 7.10.
- WHAT: `dashboard/FirstRunChecklist.tsx` — "Get set up" card (add account → log a transaction → set a budget → create a goal), progress bar, each step links to where it's done, done steps struck through. Rendered by the server only while a step is open and the `nf_onboard_hidden` cookie isn't set (X hides it for a year → no flash on reload). Cookie name lives in `lib/dashboardLayout.ts` because a constant exported from a 'use client' file reaches server components as a client reference, not the string.
- WHY: new users landed on an empty dashboard with no guidance.

---

## 2026-10-21 — Convenience: notification controls (branch claude/novafi-ux-perf-networth)

Plan Section 7.9.
- WHAT: settings `mutedNotifications` (types), `budgetAlertPct` (100 = only when over; 90/80/70 = "approaching" info alert), `billReminderDays` (0 = only overdue; 1/3/7 = "due in Nd"/"due today" info alerts). Sheet keys `muted_notifications`, `budget_alert_pct`, `bill_reminder_days`. Settings → General → new "Notifications" card (a switch per type + two selects); saved with the page's normal Save.
- WHAT: `buildNotifications(data, ctx, prefs)` applies them; new card-payment alerts from `cardPaymentStatus` (overdue → critical; due within max(3, reminder days) → warning; links to /credit). `/api/notifications` passes `data.settings`. Near/soon alert ids include the month/due date so a dismissal doesn't hide next cycle's alert. Existing per-item dismiss (device-local, auto-pruned when resolved) unchanged.
- WHY: the bell's rules were fixed — users couldn't silence what they don't care about or get warned BEFORE a bill/budget problem.
- Tests: threshold, reminders, card overdue/paid, muting.

---

## 2026-10-21 — Convenience: goal "Add money" + credit-card minimum due / paid status (branch claude/novafi-ux-perf-networth)

Plan Section 7.8.
- WHAT (Planning goals): "Add money" button on every unfinished goal (next to the existing "$X/mo needed"). Linked goal → a real `transfer` (from a spendable account into the linked account) via /api/transactions, so balances, net worth and every page update; manual goal → `currentAmount += amount` via /api/goals. Modal with amount + source account. WHY: contributing used to mean leaving the page to log a transfer (Chime pattern).
- WHAT (cards): `Account.dueDay` / `Account.minPayment` (Accounts sheet columns Q/R, ranges A2:P200 → A2:R200, header in lib/auth.ts). `cardPaymentStatus()` in lib/calculations.ts: last statement close (statementDay, or one month before the due date), this cycle's due date, transfers INTO the card since the close → 'paid' (covers the minimum, or balance ≤ 0) / 'due' (days left) / 'overdue'; minimum capped at the balance (+ tests). Credit page: due day + minimum inputs in each card's editor; chip "Min $35 due in 6d" / "Paid this cycle" / "Payment overdue 2d" (rose when ≤3 days). Accounts page edit preserves both fields (it rebuilds the account object). WHY: utilization advice existed, but not "is this month's payment handled?" (YNAB card targets).

---

## 2026-10-21 — Convenience: month navigation, chart drill-down, chart data tables (branch claude/novafi-ux-perf-networth)

Plan Section 7.7.
- WHAT (Planning): ‹ month › switcher above the budget list (`monthOffset`); a past month is evaluated as of its last day (final totals, no pace guess) with a "Showing final totals for …" note and a "This month" reset. Goals, the page subtitle and the 50/30/20 plan generator keep using TODAY (`today`, `currentMonthKey`); the 3-month rolling average now follows the viewed month. Hard-coded English error block → `LoadError`.
- WHAT (Home): the "This Month" card group (calendar + where your money went) gets ‹ month › links via `?m=YYYY-MM` (server `searchParams`); past months show that month's calendar, category breakdown and "Spent · Mon YYYY" total. Everything else on Home stays live by design (net worth, safe-to-spend, budgets are "now" numbers).
- WHAT (Reports): already has a year selector (its natural period) — no month nav added.
- WHAT (drill-down): Transactions reads `?month=` | `?from=&to=` plus `category`, `type`, `tag` on mount (window.location, no Suspense needed). Links: Home pie slices + category rows → that month's category; Home cash-flow bars → that month; Reports monthly bars → that month; Reports category rows → that year's category (from/to).
- WHAT (a11y): screen-reader `<table class="sr-only">` with the numbers behind Home's cash-flow chart and Reports' monthly chart (the charts are role=img). Reports chart series names translated (were hard-coded "Income"/"Expenses"). Key `common.month`.
- WHY: browse how past months ended (YNAB/Monarch center on the month); one tap from a chart to the transactions behind it (Empower).

---

## 2026-10-21 — Convenience: customizable Home (branch claude/novafi-ux-perf-networth)

Plan Section 7.6.
- WHAT: `lib/dashboardLayout.ts` — 8 card groups below the KPI bento (calendar, balances, credit, netWorth, cashFlow, health, budgetsGoals, billsRecent); layout saved per account in `settings.dashboardLayout` (sheet key `dashboard_layout`) as ordered ids with '-' = hidden; unknown ids dropped, new cards appended visible (+ tests).
- WHAT: dashboard JSX for those groups moved into a `sections` map rendered in the saved order (greeting, health banner, KPI bento stay fixed). `DashboardCustomizer` (client) — "Customize Home" button at the bottom → modal with a switch + up/down per card, Save / Reset to default → `PATCH /api/settings {list:'dashboardLayout', set}` (PATCH gained `set` to replace an ordered list) → `router.refresh()`.
- WHY: users put their priority first and hide what they don't use (Monarch pattern); synced across devices.

---

## 2026-10-21 — Convenience: transaction tags (+ 2,000-row delete bug) (branch claude/novafi-ux-perf-networth)

Plan Section 7.5.
- WHAT: `Transaction.tags?: string[]`, stored in Transactions column K ('|'-joined; `parseTags`/`transactionRow` in `lib/sheets.ts`); all transaction ranges A2:J → A2:K; new-sheet header gains `tags` (`lib/auth.ts`). The dashboard's duplicated row parser now reuses `rowToTransaction`. CSV export adds a Tags column. WHY: group spending across categories (a trip, a project) without distorting budgets.
- WHAT (Transactions page): "Tags" field in the add/edit form (comma-separated, `parseTagInput` in `lib/utils.ts`, native `<datalist>` suggestions from existing tags); rows show `#tag` chips; filter sheet "Tags" section lists every tag with its all-time spend (`formatCompact`), single-select; active chip; search also matches tags; included in Clear / counts.
- FIX: `deleteRowById` scanned only `A2:A2000` → rows past 2,000 could not be deleted, and `updateTransaction` (delete + append) would DUPLICATE them. Now scans the whole column.
- FIX: editing via the plain form preserved `splitGroupId` (the merchant view could open a category-split row in it and drop the group id).
- Tests: parseTagInput, CSV tags column.

---

## 2026-10-21 — Convenience: swipe actions on Bills + Accounts (branch claude/novafi-ux-perf-networth)

Plan Section 7.4.
- WHAT: `components/ui/SwipeToDelete.tsx` generalized (same name/API for existing callers): optional `trailing` action replaces the default Delete on swipe-left; optional `leading` action is revealed on swipe-right (`SwipeAction = {label, icon, tone, onAction}`). Labels 10px → 11px.
- WHAT: Bills — swipe right = "Mark paid" (opens the existing pay modal), swipe left = Delete (now translated label); row icon buttons get `.hit-area`. Accounts — swipe left = Edit (deliberately no delete-by-gesture for accounts). Accounts' hard-coded English error block → `LoadError`.
- WHY: the most common row actions become one gesture on phones (Copilot/Monzo pattern).

---

## 2026-10-21 — Convenience: Undo for add/edit/transfer, date + amount filters (branch claude/novafi-ux-perf-networth)

Plan Sections 7.2 + 7.3.
- WHAT: Transactions page — the "added"/"updated" toast now has Undo: a new row (incl. transfers) is DELETEd again, a plain edit is PUT back to the original (`undoRequest()`, optimistic + authoritative balances from the response). No undo for edits of loan/split-owned rows (their owner record was also rewritten). Quick Add (nav "+") gets the same Undo (DELETE + `router.refresh()`). Keys `transactions.toastUndone/toastFailedUndo`. WHY: only delete had Undo; a fat-fingered add/edit needed a manual fix.
- WHAT: Transactions filter sheet gets "Date range" (from/to, inclusive, native date inputs) and "Amount" (min/max) — same draft → Apply flow, removable chips, counted in the filter badge, included in "Clear". Applying a date range switches the month picker to "All time" (hint shown) so the two don't intersect. Matching via `matchesRange()` in `lib/utils.ts` (+ tests). `clearAllFilters()` replaces 2 duplicated inline resets. WHY: refunds/audits rarely line up with one calendar month.

---

## 2026-10-21 — Convenience: pull-to-refresh everywhere (branch claude/novafi-ux-perf-networth)

Plan Section 7.1.
- WHAT: `components/PullToRefresh.tsx` (gesture via `usePullToRefresh` + the floating pill, translated, `role=status`). Without `onRefresh` it calls `router.refresh()` in a transition and spins until the server page re-renders (used on the Dashboard). Replaced the copy-pasted pill on Accounts, Bills, Funding, Planning, Transactions (Planning/Transactions had hard-coded English) and added it to Dashboard, Savings, Investments, Subscriptions, Credit, Paychecks, Reports.
- WHY: the gesture existed on only 5 pages and its markup was duplicated 5×.

---

## 2026-10-21 — Privacy (per-user cache), stuck spinners, Funding screen fixes (branch claude/novafi-ux-perf-networth)

Plan Sections 4 (Funding) + 5.

### Privacy: client cache scoped to the signed-in user
- WHAT: `setCacheOwner(id)` / `clearAllClientCaches()` in `lib/client/store.ts`. `CacheSync` (first child of the app layout) receives an opaque owner id (sha256(spreadsheetId) first 16 hex, computed server-side in `app/(app)/layout.tsx`) and binds the cache DURING RENDER, before any page calls `peekCache`. A different/unknown stored owner wipes module memory + every `nf_*` sessionStorage key; the sessionStorage mirror is only hydrated once the owner is known and matches. Both sign-out buttons (Sidebar, Settings) call `clearAllClientCaches()` first. WHY: sessionStorage survives the sign-out → Google sign-in round trip in the same tab, so a second account could briefly see the previous account's balances/badges.
- Test: `lib/__tests__/store-owner.test.ts` (same owner keeps cache, different owner wipes it incl. badge cache, no hydration before owner known).
- Not covered (device-local, not balances): localStorage templates / notification read-state / nav order.

### No more infinite spinners
- WHAT: Savings, Paychecks, Investments `load()` wrapped in try/catch/finally → `LoadError` + retry when nothing is cached (Paychecks' in-list spinner also became skeleton rows). WHY: a failed read left the skeleton/spinner forever (same bug fixed earlier on Subscriptions + Settings).

### Funding screen
- WHAT: pool title on its own line (2-line clamp) above the badges/date row; badges 10px → 11px; action row pushes icon buttons right; icon buttons keep their 36px look but get `.hit-area` (≈48px tap area); row edit/delete buttons too; pool figures `min-w-0` + `FitText` (big amounts shrink instead of overflowing 3 narrow columns); the repeated emerald button classes → `EMERALD_BTN`; in-page spinner → skeleton cards. WHY: on phones the title collapsed to "…" next to badges, amounts overflowed, taps missed.
- WHAT: the 4 browser `confirm()` calls (delete spend / contribution / payment, dropping paid participants) → promise-based `askConfirm()` rendering the page's existing `Modal` (no new global system — per Codex). New key `common.areYouSure`.
- WHAT: `PageHeader` title wraps to 2 lines instead of `truncate` (long/Vietnamese titles were clipped on phones).

---

## 2026-10-21 — Smarter subscription detection + "Not a subscription" (branch claude/novafi-ux-perf-networth)

Plan Section 3 (+ the Subscriptions part of Section 4). User report: "Chick-fil-A this month and next month shows up as a subscription."

- ROOT CAUSE: `detectSubscriptions` only required the same merchant in 2+ months with amounts within 1.5×; it ignored timing, exact price and category, and detected rows had no way to be dismissed.
- WHAT (`lib/calculations.ts`): detection now requires (1) a billing RHYTHM — median gap on a weekly/biweekly/monthly/quarterly/yearly cycle (±2/3/5/10/15 days) with ≤20% off-cycle gaps and at most one skipped cycle; (2) a near-FIXED price — changes ≤3% are noise, at most 2 price steps, any single change >50% rejects; (3) enough charges (weekly 4, biweekly 3, monthly 3, quarterly/yearly 2); (4) not an everyday category (Food, Grocery, Transportation, Shopping, internal Transfer/Funding/Loan/Split) unless the merchant is a known service (`KNOWN_SUBSCRIPTION_SERVICES`, whole-word match, e.g. DoorDash DashPass, Netflix, gym). WHY: restaurants/stores repeat at random dates and amounts; subscriptions repeat on a schedule at a fixed price.
- WHAT: `Subscription` gains `key` (normalized merchant), `frequency`, `amount` (last charge), `confidence` ('likely' = known service or perfectly steady, else 'possible'); `monthlyAmount` is now normalized by cycle (weekly ×4.35, yearly ÷12) — it used to be the raw last charge labelled "/mo". Sorted likely-first. `isActive` = charged within 1.5 cycles.
- WHAT: `detectSubscriptions(txs, today, dismissed)` skips dismissed keys; the Home "subscription creep" insight passes `settings.dismissedSubscriptions` so dismissed items stop inflating it.
- WHAT: `merchantMatches()` (whole-word, noise words removed) replaces the page's substring `serviceMatches` — "Chick-fil-A" ≠ "Chicken Express", "Apple" ≠ "Applebee's". Cancel-candidate matching uses it too.
- WHAT: settings fields `dismissedSubscriptions` / `dismissedCancelReminders` (sheet keys `dismissed_subscriptions`, `dismissed_cancel_reminders`, '|' joined) + `PATCH /api/settings {list, add, remove}` that merges against the STORED settings. WHY: dismissals sync across devices and can't clobber other settings with a stale copy. The old device-only `nf_sub_dismissed_v1` list is migrated once, then removed.
- WHAT (page): "Not a subscription" button on every detected row (Undo in the toast); Likely/Possible chip; amount shown with its real cycle; "Track" pre-fills amount + frequency; delete is immediate with Undo instead of `confirm()`; one `ensureResources` call (accounts, transactions, subscriptions, settings) — was 2 requests, and a failure spun forever → `LoadError` + retry; skeleton matches the page (`SubscriptionsSkeleton`, spacing fixed: was pb-28/space-y-5 vs pb-24/space-y-6); summary labels clamp to 2 lines + all values use FitText (cards align); cancel-candidate names truncate; icon buttons get `aria-label` + `.hit-area` (44px tap area, same visual size); switch labelled; "— None —" translated; one `CHIP` style.
- `.hit-area` utility added to `app/globals.css`.
- Tests: restaurant (random dates/amounts) rejected, fixed-price diner rejected by category, DashPass kept, ≥3 monthly charges, date drift + one skipped month OK, dismissed skipped, weekly normalization, yearly, likely-first ordering, merchantMatches cases.

---

## 2026-10-21 — Net worth + predicted net worth rework (branch claude/novafi-ux-perf-networth)

Plan Section 2. Chart keeps its look; behaviour and labels changed.

- WHAT: `calcNetWorth(accounts, transactions, basis)` in `lib/calculations.ts` ('total' | 'liquid' = "exclude loans", both minus funding held for others) — used by the dashboard hero/chart/forecast and the Accounts page. WHY: the two pages each re-derived the formula.
- WHAT: `buildNetWorthSeries()` — month-by-month series that ENDS AT TODAY'S LIVE VALUE; months with a saved snapshot are `actual`, gaps are `estimated` by walking recorded transactions back (re-anchoring on each real snapshot); capped at 12 months. WHY: history only existed for months the dashboard was opened, the last point was frozen at the first visit of the month, so chart ≠ hero, and new users saw "come back next month".
- WHAT: `calcCashFlowProjection()` replaces `calcNetWorthProjection` (deleted). Forecast = live net worth + average monthly (income − expense) over the last ≤6 complete active months; on the liquid basis also minus average loan principal, capped at the remaining loan balance. Linear in dollars. WHY: the old model compounded the average % change of snapshots — exploded on small bases, made negative net worth project MORE negative when improving, treated snapshot gaps as one month, and ignored real cash flow.
- WHAT: loan math follows `lib/loanPayments.ts` (interest = expense, principal = transfer into the loan): transfers are neutral on 'total', principal into/out of loan accounts moves 'liquid'.
- WHAT: NetWorthHistory gains columns F `total`, G `liquid` (range `A2:G`, header relabelled on append); `NetWorthSnapshot.total/liquid` optional. `snapshotValue()` picks the current basis; legacy rows fall back to `netWorth`. WHY: flipping "exclude loans" used to mix definitions in one series → fake jumps fed the forecast.
- WHAT: `upsertNetWorthSnapshot` replaces `appendNetWorthSnapshot` — updates the month's `nw_<YYYY-MM>` row in place (append only for a new month; dropped the 1000-row prune read). Dashboard writes it via `after()` only when the value changed, deduped per instance (`savedSnapshots`). WHY: fire-and-forget during render could be cut off on Vercel; frozen value.
- WHAT: snapshot date uses local fields (`todayIso`) instead of `now.toISOString()`. WHY: `zonedNow()` shifts local fields; toISOString converted back to UTC → wrong day for zones ahead of UTC.
- WHAT: chart (`DashboardRecharts.tsx` NetWorthTrendChart): forecast's dashed line now starts AT today's point (old join gave the first future month the last actual value, drawing the actual line into the future); tooltip says Saved month-end / Estimated / Today / Projected; estimated months have hollow dots + note; one-line assumption ("Projection: +$X/mo, your average over the last N months"); subtitle says Total vs Liquid; aria-label includes the projected end value.
- WHAT: credit-utilization sparkline = past saved months + today's live value. Health-score trend and hero MoM badge use the new series.
- i18n: `charts.nwActual/nwEstimated/nwToday/nwEstimatedNote/projectedAssumption`, `dashboard.netWorthSubTotal/netWorthSubLiquid` (en + vi).
- Tests: calcNetWorth, flows (total vs liquid), series (estimates, re-anchoring, negative, cap, basis), forecast (min months, negative base, partial month ignored, loan payoff cap), calcAvgMomPct, parseNetWorthRows F/G.
- Known limit: estimated months can't see manual balance edits or investment price changes (labelled as estimates). Legacy snapshot rows are assumed to be on the current basis.

---

## 2026-10-21 — Speed + platform-wide data sync (branch claude/novafi-ux-perf-networth)

Plan: `~/.claude/plans/dapper-tinkering-book.md` (Claude + Codex reviewed, user-approved). This entry = plan Sections 1 + 6.

### Git cleanup (commit b12f76c)
- WHAT: deleted `.claude/MEMORY.md`; kept `.claude/memory.md`. WHY: macOS is case-insensitive, so the two tracked files were one file on disk → permanent phantom diff that blocked syncing with master. Old content stays in git history.
- WHAT: `buildStatementArbitrage` test builds `today` with `new Date(2026, 5, 8)`. WHY: `new Date('2026-06-08')` is UTC midnight = previous evening in US zones → daysUntil 4≠3 → pre-commit hook failed.

### Server cache: one shared dashboard read + cross-instance freshness
- WHAT: `lib/apiRoute.ts` `getDashboardData()` — dashboard page, `/api/money-flow`, `/api/badges`, `/api/notifications` all read the SAME cached `dashboard:<id>` payload (deleted `batchGetBadgesData`, the `moneyflow:<id>:data` key and the badges result cache). WHY: a cold load ran up to 4 Sheets reads of overlapping data; Money Flow's private key was never invalidated by writes, so the modal could show pre-write numbers for 60s.
- WHAT: `cachedOrFetch` coalesces concurrent misses (in-flight map). WHY: the dashboard render + shell requests landing together on a cold instance now share one round trip.
- WHAT: write-version cookie `nf_wv` (set by `withSession` on every successful non-GET); every cached read passes it as `notBefore`, and entries are stamped with their fetch START time. `invalidateCache` also detaches in-flight reads so they can't re-store pre-write data. WHY: on Vercel each lambda has its own memory cache; a write only cleared the instance that handled it, so the next read could hit another instance and show stale data until the TTL.
- WHAT: `invalidateMany` always also stales `DERIVED_CACHES` = dashboard + badges. WHY: several write routes forgot them (categories, contacts, goals→badges, paychecks POST→badges); Home/bell lagged behind edits.

### Client: instant cross-page sync
- WHAT: global write guard (`lib/client/store.ts`) now fires `DATA_CHANGED_EVENT`; `useAutoRefresh` listens (debounced 250ms) so every page using it, the dashboard (`AutoRefreshOnFocus` → `router.refresh`), the badges and the bell refresh after ANY write. WHY: no page subscribed to cache changes — e.g. adding a transaction from the nav "+" left Bills/Accounts showing old numbers until a 60s tick.
- WHAT: `useAutoRefresh` keeps `load` in a ref and skips polls while the tab is hidden. WHY: callers pass inline arrows, so the effect tore down and restarted the 60s interval on every render (background refresh could never fire on an active page); hidden-tab polling wasted Sheets quota.
- WHAT: removed the per-component `BADGES_INVALID_EVENT` / `NOTIFICATIONS_INVALID_EVENT` listeners (covered by the hook). Badges + bell first fetch deferred with `afterIdle()`; the two mounted bells share one request. WHY: shell requests competed with the page's own data on load.
- WHAT: Money Flow modal is lazy — fetches only when opened (and refreshes only while open); a write while closed marks it stale. WHY: it fetched on every page mount + every minute although rarely opened.

### Fewer waits
- WHAT: Funding reuses the ledger from the client cache when fresh instead of the second `?ids=` request. WHY: the page waited on two sequential round trips.
- WHAT: Settings loads settings + contacts + transactions with one `ensureResources` call (shared client cache) and shows an error/retry state. WHY: three separate uncached fetches; a failed settings read spun forever.
- WHAT: new `components/ui/LoadError.tsx` (role=alert, retry) replacing the copy-pasted error block on Funding/Reports/Transactions; locale keys `common.loadErrorTitle/Body`.

### Dashboard bundle
- WHAT: the 4 Recharts widgets moved to `dashboard/DashboardRecharts.tsx`, loaded via `next/dynamic` (still SSR'd, same pulse placeholder until mounted → no visual change). WHY: recharts was in the landing page's first-load JS. Measured (gzipped first-load JS, `next build`): dashboard 291 KB → 171 KB (−41%); other routes unchanged.

### Tests
- `lib/__tests__/cache.test.ts`: notBefore semantics, fetch-start stamping, coalescing, not joining pre-write in-flight reads, invalidation mid-fetch, derived caches always staled.

---

## 2026-08-18 — 50/30/20 budgeting: category buckets, snapshot card, budget generator (branch claude/spending-budget-brainstorm-3waxc5)

Adds the 50/30/20 rule (50% of take-home to Needs, 30% Wants, 20% Savings) as a first-class
planning feature. NovaFi already had per-category budgets but nothing to say how much each
category *deserves* — every amount was a guess. This supplies the top-down frame and can turn
it into real budget rows. No new sheet tab and no range changes; the whole model rides on four
new Settings key/value rows.

### 1. Types (`types/index.ts`, `lib/utils.ts`)
- `BudgetBucket = 'needs' | 'wants' | 'savings' | 'excluded'`, `BUDGET_BUCKETS`, `CategoryBucketMap = Record<string, BudgetBucket>`.
- `DEFAULT_CATEGORY_BUCKETS` — needs: Grocery/Bills/Transportation/Health; wants: Food/Entertainment/Shopping; excluded: Transfer. **`Other` is deliberately absent** so it reads as *unassigned* rather than being silently guessed into a bucket. A missing key means unassigned, NOT excluded.
- `DEFAULT_BUCKET_TARGETS = {needs:50, wants:30, savings:20}`.
- `TaxSettings` gains `categoryBuckets`, `bucketTargetNeeds/Wants/Savings`; same four added to `DEFAULT_TAX_SETTINGS` in `lib/utils.ts` (which needed a new `@/types` import — `types/index.ts` imports nothing, so no cycle).

### 2. Math (`lib/calculations.ts`, one block inserted after `suggestBudgetReallocations`)
Placed there deliberately so it can use the file-private `monthKeysBefore` / `categorySpendInMonth` without exporting them.
- `serializeCategoryBuckets` / `parseCategoryBuckets` — `"Food:wants|Grocery:needs"`, category **percent-encoded** because both separators are legal in a user-defined category name. (The older `customExpenseCategories` `join('|')` corrupts on such a name; this does not inherit that bug.) Parse never throws — malformed chunks, unknown bucket tokens and bad escapes are skipped, not fatal.
- `normalizeBucketTargets` — forces whole percentages totalling **exactly 100** (scale → floor → hand out the remainder by largest fractional part); falls back to 50/30/20 when nothing usable is stored. A hand-edited sheet row can never produce a broken split.
- `bucketForCategory(cat, map)` → `map[cat] ?? DEFAULT_CATEGORY_BUCKETS[cat] ?? null`. Single source of truth; user override always wins.
- `calcTakeHomeIncome(transactions, paychecks, monthKey)` — income minus tax set aside, reusing `calcMonthIncome` and `calcPaycheckTaxToSave` (which already handles the legacy `gross − net − k401 − hsa` shape). **Matched by id**, because a paycheck's deposit transaction carries the same id as the paycheck and a paycheck logged with no deposit account creates no transaction at all — date-matching alone would shrink take-home against income that was never counted. Date matching is a fallback used only when no paycheck in the month matches by id (legacy sheets). Clamped at 0.
- `calcBucketSpend` — folds `aggregateCategoryTotals` through `bucketForCategory`. Unassigned spend is reported on its own line with its category names; it is never folded into needs or wants.
- `calcDeliberateSavings` — a transfer counts only when it leaves a `checking`/`cash` account, lands in `savings`/`investment`, and is **not** in the reserved set `{Funding, FundingRepay, Loan, Split}`. That guard matters: a Funding pool can legitimately hold its cash in a savings account, so without it other people's contributions would be booked as the user's savings. `goalLinked` is a *labelled subset* for display and is never added to `total`.
- `allocateProportional(total, weights)` — integer-cent proportional split with largest-remainder distribution. **Invariant: the parts sum to exactly `roundCents(total)`** (naive rounding gives 333.33 × 3 = 999.99, which would make a bucket visibly not add up). Zero/absent weights fall back to an even split.
- `buildBucketSnapshot` — the card's view model. Key subtlety: a transfer to savings is not an expense, so it is *already inside* leftover. `unspent = max(0, leftover − moved)` and `savings = moved + unspent` (≡ `max(moved, leftover)`) — subtract before adding back, or the bar doubles. Excluded and unassigned spend are NOT subtracted from leftover; they're reported separately so the three bars only ever describe money we can classify. Zero income yields zeroed percentages with real dollar amounts and no NaN.
- `buildBucketBudgetPlan` — each bucket's dollar target split across its categories weighted by the last 3 months of real spending (same window as `suggestBudgetReallocations`). An empty bucket contributes nothing **and its dollars are not redistributed** — that would quietly break the user's ratio. This is the normal case for `savings`: budgets are expense caps, so the savings target stays informational unless a category is mapped to it. Existing budgets keep their own period via `denormalizeMonthlyBudget`.

### 3. Two honesty constraints, designed in
- **Manual goals cannot be counted.** `Goal.currentAmount` is a manually-typed *cumulative* total with no date and no backing transaction, so a manual goal's progress cannot be attributed to a month. A goal **linked** to a savings account is already counted exactly once via the transfer that moved the money. The card's `HelpHint` states this and nudges the user to link the goal — a disclosure requirement, not a nicety.
- **Debt pay-off is excluded, behind one flag.** `DEBT_PAYOFF_IS_SAVINGS = false` in `lib/calculations.ts`. The classic rule books debt payoff under the 20%, but NovaFi can't yet split a payment into "minimum" (a need) and "extra", so counting the whole thing would flatter the bar for anyone with a large required payment. `calcDeliberateSavings` computes `debtPrincipal` unconditionally behind the flag — flipping it to `true` is the only change needed.

### 4. Persistence (`lib/sheets.ts`)
- `parseSettingsRows` reads `category_buckets`, `bucket_target_needs/wants/savings` with defaults, so a pre-existing sheet opens on 50/30/20 rather than a broken 0/0/0.
- `saveSettings` **appends the four rows at the very end**. It writes positionally via `values.update` at `Settings!A2`, so reordering existing rows would strand a stale trailing row in every existing sheet. 21 rows → 25, still far inside `Settings!A2:B100` — no range change.
- **New `upsertBudgets`** + `MAX_BULK_BUDGETS = 100`. `upsertBudget` costs 3 Sheets calls per row (read → `deleteRowById` → append) and `deleteRowById` resolves a **row index** before deleting — firing several concurrently races on shifting indices and can delete the wrong budget. The generator writes a whole bucket at once, so this reads → merges (by id, falling back to category) → clears → writes: 3 calls total, no index race. Existing rows keep their id and position so drag-order survives the rewrite.

### 5. API — `app/api/budgets/bulk/route.ts` (new)
`POST { budgets: Budget[] }`, mirrors `app/api/budgets/route.ts` (same `withSession`, same `BUDGET_CACHES` invalidation so the over-budget badge and dashboard recompute). Client cache needs no wiring — `installCacheInvalidation` already clears the store after any non-GET to `/api/*`.

### 6. Planning UI (`app/(app)/planning/page.tsx`)
- Loads `paychecks` (already a batch key — zero new plumbing) and keeps the whole `settings` object instead of just the rollover boolean.
- **`BucketRuleCard`** mounted full-width between the 4-card summary grid and the `lg:grid-cols-2` split (a half-width column would squeeze three labelled bars). Three bars with an absolutely-positioned target tick, `$actual / $target` plus an over/under chip, the savings bar annotated "moved / still unspent", an amber unassigned-categories nudge linking to Settings, and a no-income empty state. Bucket colours are **full literal Tailwind class strings** in a `Record` — Tailwind v4 can't template class names (same convention as `components/ui/Card.tsx`).
- **Preview modal** before the budget modal: rows grouped by bucket with a checkbox each, `current → proposed`, and a per-bucket subtotal proving the picked rows sum to the target. Nothing is written until Apply. Rows allocated **$0** (a category with no recent history) start **unchecked** — a $0 budget reads as instantly over-budget.
- `applyRulePlan` follows the existing `applyReallocation` shape: optimistic `setBudgets`, one call to `/api/budgets/bulk`, toast, `load(true)`.

### 7. Settings UI (`app/(app)/settings/page.tsx`)
Second Card in the Categories tab: ratio presets (50/30/20, 60/20/20, 70/20/10) plus three number inputs, an amber warning when they don't total 100, and a Need/Want/Save/Skip segmented control per expense category. Unassigned categories carry an amber dot so they can't hide. `handleSave` runs `normalizeBucketTargets` on the way out, so a bad ratio can never reach the sheet.

### 8. Insight (`lib/insights.ts`, `app/api/money-flow/route.ts`)
New `budgetRule` insight kind (icon `Scale` in `components/MoneyFlowButton.tsx`). Fires on the single worst bucket only when it's off by **≥5 percentage points AND ≥$50** — percentage alone would nag a low-income month over pocket change, dollars alone would nag a high earner over a rounding error. Suppressed entirely when the user has no bucket assignments. Overshooting *savings* is phrased as a win (`emerald`), not a warning. `InsightData` gains `paychecks` + `settings`; **no new Sheets read** — `DashboardData` already carries both. **`HEALTH_WEIGHTS` deliberately untouched** — a new pillar would silently move every existing user's grade.

### 9. i18n
~40 keys across `planning.rule*`, `settings.bucket*`, `insights.bucket*` in **both** `locales/en.json` and `locales/vi.json`. Verified in sync and every `t()`/`tr()` key in the repo resolves.

### Verification
`tsc --noEmit` clean. `vitest run` 669/669 pass (21 files) — 60 new cases covering the serialization round-trip (incl. a category containing both separators), ratio normalization, id-vs-date paycheck matching, the Funding-pool-in-savings exclusion, goal-linked non-double-counting, the `max(moved, leftover)` rule, negative leftover, zero income, and a 200-case randomized property test on `allocateProportional`'s sum-to-total invariant. `eslint` 0 errors / 33 warnings = unchanged baseline. `next build` succeeds with `/api/budgets/bulk` registered. A scratch end-to-end (sheet row → snapshot → budget rows, since deleted) confirmed a realistic month: $5,000 income − $1,000 set aside = $4,000 take-home → targets 2000/1200/800, needs weighted to Bills 1166.68 / Grocery 583.32 / Transportation 250 / Health 0 summing to exactly 2000, wants with no history split evenly 300×4 = 1200. **Not exercised against a live signed-in Drive** — every page requires Google Sheets auth, so the browser flows below are unverified.

---

## 2026-07-20 — Group Vault contribution silently no-op'd + funding actions didn't refresh the rest of the app (branch claude/group-vault-funding-update-fglcam)

**Request:** user reported adding money to a Group Vault didn't update the real account balance; follow-up asked for funding's quick-action buttons to trigger a platform-wide real-time update, the way `QuickAddTransaction` already does.

**Root cause of "money doesn't move" (`app/(app)/funding/page.tsx`).** `buildPoolContributionTx` (`lib/funding.ts`) intentionally returns `tx: null` — no ledger row at all — when `isMe && fromAccount === poolAccountId` (the "this money is already sitting in the vault account, just earmark it" case). That's correct in isolation, but `openContrib()` was defaulting the "Fund my share from" dropdown to the vault's own `poolAccountId` whenever it was a valid deposit account — which is true for essentially every real vault. So the single most common path (click "Add more" on your own row, type an amount, hit "Add money" without touching the pre-filled dropdown) silently hit the no-op branch: `totalContributed`/the progress bar/the milestone toast all advanced, the pool record was written, but no transaction was created, so the account's real `balance` in the Accounts sheet never changed — exactly the reported symptom. (Checked whether pool-creation's `createRealPool` also forced this — it doesn't in practice, since `draftRealParticipants()` always seeds `contributed: 0` at creation time, so `buildPoolContributionTx`'s `amt <= 0` guard short-circuits first.)

**Fix — `app/(app)/funding/page.tsx`:**
- `openContrib()`: default `contribAccount` to a deposit account **other than** `f.poolAccountId` (`depositAccounts.find(a => a.id !== f.poolAccountId)`), falling back to the vault's own account only when it's the sole deposit account available. A same-account selection is now something the user has to actively pick, not the silent default.
- Contribution modal: added an inline amber notice (`funding.fundNoTransferNote`) shown whenever `contribIsMe && contribAccount === contribFor.poolAccountId`, explicitly telling the user no money will transfer and this will only be recorded as their contribution — so picking the vault's own account on purpose is now an informed choice instead of a silent trap.
- **Locales** (`en.json`, `vi.json`): added `funding.fundNoTransferNote` (vi mirrors en).

**Fix — real-time platform update.** Neither `persist()` (the funnel for every funding mutation: create/edit/archive a pool, spend, contribution, payment, settle, migrate) nor `confirmDeletePool()` ever called `router.refresh()`, unlike `QuickAddTransaction.tsx` which does so specifically to force Next's RSC payload for other pages (Dashboard's net worth, balances, etc.) to refetch instead of serving a stale client-router-cached render. Added `useRouter()` + `router.refresh()` at the end of both `persist()`'s and `confirmDeletePool()`'s `finally` blocks, right after their existing `load(true)` (which only refreshes this page's own client state) — so any funding action now reflects everywhere else in the app immediately, matching the Quick Add pattern.

**Verification.** `npm install` (fresh env) → `tsc --noEmit` clean; `eslint` on the touched page — 0 errors (only pre-existing unused-import/`set-state-in-effect` warnings unrelated to this change); `node -e "JSON.parse(...)"` confirms both locale files still parse; `vitest run` — **616 passing** (full suite, including `lib/__tests__/funding.test.ts` and `calculations.test.ts` unaffected). No UI browser check performed (no dev server driven in this pass) — logic/typecheck/test verified only.

---

## 2026-07-11 — Paycheck list pagination + tighter Savings history window (branch claude/paycheck-savings-pagination-iamc4d)

**Request:** load only the 4 most recent paychecks on the Paychecks page and only 10 transactions in the Savings page's history, with the rest behind a "Show more" button.

**Done:**
- `app/(app)/paychecks/page.tsx` — the paycheck list previously rendered every row returned with no windowing at all. Added the same "Show more" pattern already used on Transactions/Savings: `PAYCHECKS_PAGE_SIZE = 4`, `visibleCount` state (not reset on background auto-refresh, so an expanded view doesn't collapse under the user), list render changed from `paychecks.map(...)` to `paychecks.slice(0, visibleCount).map(...)`, and a "Show more" button below the list (reuses `t('transactions.showMore', {count})`) shown only while `paychecks.length > visibleCount`.
- `app/(app)/savings/page.tsx` — `SAVINGS_PAGE_SIZE` 25 → **10**; no other logic changes, the existing `visibleCount`/`selectAccount()`/"Show more" plumbing from PR6 already did exactly what was asked.
- Data layer unchanged: `getPaychecks()`/`getTransactions()` in `lib/sheets.ts` still read the full Google Sheets range — this is client-side windowing only (matches the existing pattern for Transactions/Savings), not a server-side limit.

**Verification.** `npm install` (fresh env, no `node_modules` checked in) then `tsc --noEmit` clean for both touched files; `eslint` on both files — 0 errors (only the pre-existing `set-state-in-effect` warnings on unrelated lines); `next build` succeeds, `/paychecks` and `/savings` routes present.

---

## 2026-07-04 — Money Flow → header modal + systemic "containers stick together" fix + budget-card metric grid (branch claude/money-flow-modal-icon-88gs5u)

Three changes: move the dashboard Money Flow container into a modal behind a new header icon, fix a systemic spacing bug that made cards stick together across pages, and clean up the crammed budget-card metrics.

### 1. Systemic fix — cards "sticking together" across pages (root cause: StaggerReveal + fragments)
- **Root cause**: `components/ui/Reveal.tsx` → `StaggerReveal` wraps each *direct child* in a `<motion.div>`, and pages supply the gaps via a `space-y-*` class on the container (margins between those wrappers). But Credit, Investments, Savings and Paychecks return their whole body inside a single conditional `<>…</>` fragment. `Children.map` treats that fragment as ONE child → wraps the entire thing in ONE `motion.div` → the sections inside get NO `space-y` and collapse together. (Dashboard/Subscriptions pass direct children, so they looked fine — which is why the bug was page-specific.)
- **Fix**: `StaggerReveal` now flattens directly-passed React fragments (`flattenItems`, recursive, using `Fragment` from `react`) before mapping, so each real section becomes its own top-level item — a direct child of the `space-y-*` container (gaps apply) AND its own staggered motion item (nicer entrance, matches Dashboard). Non-element children (`false`/`null` conditionals) pass through. Reduced-motion branch renders the flattened array (DOM output unchanged there — fragments were already flat without motion wrappers). Keys preserved via `child.key ?? index`.
- **Effect**: restores spacing between sections/cards on **Investments** (summary grid + each account card), **Credit** (hero, banners, cards list, advisor, planner, transfer, tips), **Savings**, **Paychecks**. Pages passing direct children are unchanged (no fragment to flatten). Fragments nested inside a child component (e.g. `PageHeader`'s `action` prop) are untouched.

### 2. Budget cards — cleaner rows/columns (`app/(app)/planning/page.tsx`, `BudgetItem`)
The metrics (`X left · Nd left`, vs-last-mo, overshoot, on-track, `%`, `% of spend`, `3mo avg`) were crammed into a `justify-between` flex row + a second flex row; on mobile the left text wrapped to 3 lines while badges floated mid-card and collided. Replaced with:
- **Headline row** under the progress bar: left = `remaining left · Nd left` (or `X over`), right = overall `pct%`.
- **Secondary metrics** in a `grid grid-cols-2 gap-x-4 gap-y-2.5 … border-t` of small labeled cells (uppercase micro-label + colored value): vs last mo, overshoot, Pace (on-track), % of spend, 3mo avg. Cells auto-flow into 2 columns; the grid renders only when ≥1 metric exists. Reuses existing props/i18n keys — no new data/logic. ("% of spend"/"3mo avg" stay hardcoded English as they already were; "Pace" added likewise.)

### 3. Money Flow → modal behind a header icon next to the bell
- **New `app/api/money-flow/route.ts`**: mirrors the notifications route. `auth()` guard; `batchGetDashboardData` (cached 60s under `moneyflow:<id>:data`); computes `now = zonedNow(settings.timeZone||nf_tz||default)`, `thisMonth`/`prevMonthKey`/`daysInMonth`/`daysElapsed` exactly as the dashboard; returns `{ flow, insights }` via `buildMoneyFlowSummary` + `topInsights` (`lib/insights.ts`), insight strings localized server-side from the `nf_lang` cookie. Same calculators as the dashboard → numbers match.
- **New `components/MoneyFlowButton.tsx`** (`'use client'`): trigger `<button>` styled like the bell (`ArrowLeftRight` icon, `aria-label`/`title` = `insights.flowTitle`) + a shared `Modal`. Fetches `/api/money-flow` with a sessionStorage cache (`nf_moneyflow_cache_v1`, 2m TTL) + `useAutoRefresh` + refetch on `NOTIFICATIONS_INVALID_EVENT` (fires after any write). Renders the In/Out/Kept strip (`FlowStat`/`FitText`), the insight list (`KIND_ICON`/`TONE_STYLE`, each a `next/link` that closes the modal), and the all-quiet empty state (shows `common.loading` until first load). `KIND_ICON`/`TONE_STYLE`/`FlowStat` moved here from the old component.
- **`components/Sidebar.tsx`**: `<MoneyFlowButton />` added immediately left of `<NotificationBell />` in both the desktop sidebar and `MobileHeader` (so it's reachable from every page).
- **`app/(app)/dashboard/page.tsx`**: removed the inline `<MoneyFlowInsights>` render, its `import`, and the now-unused `moneyFlow`/`insights` computations + the `buildMoneyFlowSummary`/`topInsights` import (`moneyFlowSpark` is a separate var, kept).
- **Deleted `app/(app)/dashboard/MoneyFlowInsights.tsx`** (content moved into the client component).

### Verification
`tsc --noEmit` clean; `eslint` on changed files = 0 errors (only pre-existing `set-state-in-effect` warnings, same pattern as `NotificationBell`/`Sidebar`); `vitest run lib/__tests__/insights.test.ts` 15/15 pass; `next build` succeeds with `/api/money-flow` registered. (No live signed-in drive — pages require Google Sheets auth.)

---

## 2026-07-04 — Mobile overflow follow-up: header actions wrap, summary labels contained, main x-clip (branch claude/project-sync-ui-enhance-kim4e6, restarted from master after PR #125 merged)

Phone screenshots showed two layout bugs surviving the previous pass:

1. **Savings header actions overflowed the viewport** — `PageHeader`'s action slot had no `flex-wrap`, so Savings' three buttons (Add Interest / Withdraw / Deposit) exceeded a ~375px screen: the Deposit button clipped off-screen and the WHOLE page picked up a horizontal scrollbar. "Add Interest" also wrapped to two lines mid-button.
2. **Subscriptions "ACTIVE SUBSCRIPTIONS" label spilled outside its card** — the 3-col summary card label (`text-xs uppercase tracking-wider`) can't fit the single word "SUBSCRIPTIONS" in a ~100px card and had no wrap/clip guard.

Fixes:
- **`components/ui/PageHeader.tsx`** — action slot gains `flex-wrap`: 3+ actions flow onto a second row on mobile; desktop (`md:w-auto`) unchanged. Benign for 1–2-action pages.
- **`components/ui/Button.tsx`** — base classes gain `whitespace-nowrap` so a button label never breaks mid-button; overflow is now handled by wrapping whole buttons instead.
- **`app/(app)/subscriptions/page.tsx` + `app/(app)/investments/page.tsx`** — the 3-col summary Cards gain `min-w-0`, labels switch `tracking-wider` → `tracking-wide` + `break-words` so long words (incl. Vietnamese labels) wrap/break inside the card instead of spilling past its border.
- **Locales** — `subscriptions.activeSubscriptions`: "Active Subscriptions" → "Active" (card already shows the count; mirrors the Bills page's "Active" card); vi "Gói đang hoạt động" → "Đang hoạt động".
- **`app/(app)/layout.tsx`** — `<main>` `overflow-auto` → `overflow-y-auto overflow-x-hidden` (belt-and-braces: no future overflowing element can drag the whole page into horizontal scroll; inner strips keep their own `overflow-x-auto`, pull-to-refresh indicator is `position: fixed` and unaffected).

Branch note: PR #125 had already been merged, so the designated branch was restarted from `origin/master` (`git checkout -B`) and force-with-lease pushed — new PR required; the old one cannot be reopened.

### Verification
`tsc --noEmit` clean; `eslint` 0 errors; `vitest` 616 passing; `next build` succeeds.

---

## 2026-07-04 — Full sync audit fixes + real-time refresh + UI polish + Money-Flow insights (branch claude/project-sync-ui-enhance-kim4e6)

Four-phase pass from a whole-project audit (three parallel explorations: calculation consistency, caching/refresh architecture, UI consistency), plus a user-requested "intelligent finance app" layer.

### Phase 1 — Calculation sync (numbers now match across sections)
- **Accounts page net worth honors `excludeLoansFromNetWorth`** (HIGH): `app/(app)/accounts/page.tsx` computed net worth inline and ALWAYS subtracted loans, while the dashboard respected the toggle — with it ON the two headline figures disagreed by the full loan total. Now loads `'settings'` via `ensureResources`/`peekCache` and uses the same shared helpers as the dashboard (`calcTraditionalNetWorth`/`calcLiquidNetWorth`/`calcTotalAssets`/`calcTotalDebt` minus total `calcFundingHeldByAccount`).
- **Reports savings rate clamped**: `reports/page.tsx` inline `(yearSavings/yearIncome)*100` (could go negative) → shared `calcSavingsRate` (clamps ≥ 0).
- **Savings "Total Saved" nets funding-held**: `savings/page.tsx` summed raw balances; now subtracts `calcFundingHeldByAccount(transactions)[a.id]` exactly like the dashboard.
- **TZ-aware "now" everywhere**: planning, reports (pace + year init), subscriptions (detect + 90-day cutoff, built from local getters not toISOString), bills (`nowMs`/`todayMidnight`), credit (advisories/arbitrage), paychecks (YTD year) migrated from browser-local `new Date()` to `zonedNow()` (nf_tz cookie) so month/day boundaries match the dashboard.
- **One rounding primitive**: `lib/tx-split.ts` EPSILON variant and `lib/funding.ts` local `round2` now delegate to `roundCents` from `lib/calculations.ts` (tx-split re-exports it for existing importers). Lock-in test added in `tx-split.test.ts`.
- **DashboardCharts** HealthBanner uses `calcSavingsRate` instead of an inline copy.
- **Bills "Monthly" card**: localized "your share only" sub-label when any active bill is split (`bills.monthlyYourShareNote`), so the your-share total visibly reconciles with full-amount rows.

### Phase 2 — Real-time refresh
- **Global write-guard now busts badges + notifications** (`lib/client/store.ts` `installCacheInvalidation`): after ANY successful non-GET `/api/*`, it clears `nf_badges_cache_v2` + `nf_notifications_cache_v1` and dispatches `'novafi:badges-invalid'` + new `'novafi:notifications-invalid'`. Exported constants (`BADGES_CACHE_KEY`, `NOTIFICATIONS_CACHE_KEY`, `*_INVALID_EVENT`). Removed now-redundant per-page dispatches (QuickAdd, transactions ×2, bills `advanceBillDue`) — previously only 3 of ~15 mutation paths dispatched, so badges froze.
- **`useBadges` (Sidebar) + `NotificationBell` self-refresh**: both were fetch-once-on-mount; now wrapped with `useAutoRefresh` (60s interval + tab-focus) and the bell listens for the notifications-invalid event. Bell's fetch refactored into a reusable `refresh` callback with a mounted ref.
- **Server cache-group fixes**: `ACCOUNT_CACHES` += `'badges'` (credit edits move creditAlerts); settings PUT invalidation += `'badges'` (rollover toggle moves overBudget); notifications route raw-data cache key renamed `badgesData:<id>` → `badges:<id>:data` so every existing `badges` prefix-invalidation also freshens the bell.
- **`useAutoRefresh(() => load(true))` added** to bills, planning, paychecks, reports (settings intentionally skipped — form-heavy).
- **Dashboard while-open freshness**: new `components/AutoRefreshOnFocus.tsx` (client, renders null, `router.refresh()` via useAutoRefresh) rendered at the top of the dashboard RSC.

### Phase 3 — UI polish
- **Toast dark mode** (`lib/toast.tsx`): success/error variants gained full `dark:` styling (emerald/rose-900 tints + light text/icons).
- **Savings + paychecks now toast** on every mutation (deposit/withdraw/interest/edit/delete; paycheck log/delete with rollback-safe try/catch). New `paychecks.toast*` keys.
- **Investments loading conforms**: `loading` seeded from `peekCache`, bespoke spinner → new shared `InvestmentsSkeleton`; savings' bespoke spinner → `SavingsSkeleton`. New `FundingSkeleton` + missing `app/(app)/funding/loading.tsx`; investments/loading.tsx now uses the shared skeleton.
- **i18n sweep** (en + vi kept key-synced): paychecks tax-line labels (federal progressive/flat, state, city, FICA); savings empty state (+ CTA button) and all form placeholders; accounts name/institution placeholders + "enter negative" hint; QuickAdd/transactions/bills/planning placeholders; bills "Due today"/"Paused"/bill-count/overdue-count/"in"/"out"; dashboard "% saved"/"{n} over budget"/"mo"/"None"/"On track"; settings tax help paragraphs + e.g. hints; transactions view-toggle titles + "Split into categories".
- **Locale-aware dates** (user chose dates-only; money stays $ en-US): new `getLanguage()`/`dateLocale()`/`monthShort()`/`monthLong()` in `lib/utils.ts` (nf_lang cookie, mirroring nf_tz); `formatDate` takes optional lang; hardcoded `MONTH_NAMES`/`MONTH_SHORT` arrays removed from dashboard + reports; transactions month label + bills `toLocaleString('default')` → `dateLocale()`.
- **A11y**: `aria-label` added to icon-only buttons across bills, transactions, accounts, planning, paychecks, QuickAdd FAB (titles localized where hardcoded).
- **Motion**: `StaggerReveal` entrance applied to investments, savings, paychecks, subscriptions, credit page roots (was dashboard/reports/accounts/transactions/planning only).
- **Mobile text fit** (user-reported): `whitespace-nowrap` on every sign-prefixed amount ('-' is a browser line-break opportunity, so `-$1,234.56` could wrap after the sign) across bills cashflow chips, planning budget rows, paychecks breakdowns, dashboard charts/RecentTransactions, savings history, investments ledger, transactions rows; SpendingHeatmap SummaryStat + investments/subscriptions summary cards switched from fixed `text-xl` to `FitText` so big balances shrink instead of overflowing; planning strings ("over/left/vs last mo/overshoot", "/mo") localized in the same pass.

### Phase 4 — Money-Flow intelligence (new)
- **`lib/insights.ts`** — pure rule engine modeled on lib/notifications.ts (stable ids, localized `tr`/`fmt` ctx, deep links, priority sort). Every number comes from the SAME shared calculators as the UI. Rules: cash-flow pulse (kept $ + keep-% vs last month; urgent when negative), month-end crunch vs `calcSpendableCash`/`calcSafeToSpend` (+ daily guide via `calcSafeToSpendDaily`), category spike vs own 3-month average (≥35% and ≥$50 over), credit pay-down (`buildCreditReport` + `calcPaydownToTarget`, statement-aware note via `daysUntilStatement`), subscription creep (`detectSubscriptions` ≥8% of income), savings opportunity (projected surplus via `calcProjectedSpend`, suppressed during a crunch, routes to first goal), goal momentum (needed-per-month vs even split), win (keep-rate ≥20% and not sliding). `buildMoneyFlowSummary` powers the in/out/kept strip. `topInsights` caps at 4.
- **`app/(app)/dashboard/MoneyFlowInsights.tsx`** — server-rendered widget below the HealthBanner: In/Out/Kept strip (FitText, sign travels with number) + tone-mapped insight cards (emerald/indigo/amber/rose/purple literal Tailwind classes) each deep-linking to the page to act on; leafy "all quiet" empty state.
- **`lib/__tests__/insights.test.ts`** — 15 tests (summary math, every rule's trigger + negative case, crunch-suppresses-opportunity, priority ordering, top-N cap, empty-safe).
- **Locales**: full natural-voice `insights.*` block in en + vi (warm, plain-language, matches the notifications/credit-tips tone).

### Verification
`tsc --noEmit` clean; `eslint` 0 errors (pre-existing warnings only); `vitest` **616 passing** (was 600; +15 insights +1 roundCents); `next build` succeeds (all routes compile, `/dashboard` includes the new widget). Runtime data sits behind each user's Google OAuth, so end-to-end was compile + tests + build.

---

## 2026-07-01 — Fix bogus "year 0" report tab + duplicate month label in Net Worth Trend chart (branch claude/2026-button-zero-l2xej8)

Two small UI data bugs reported from screenshots.

### Reports page: spurious "0" year tab
- **Root cause**: `app/(app)/reports/page.tsx` derived the year-tab list via `Number(tx.date.slice(0, 4))` over all transactions. A transaction row with an empty/blank `date` (produced by `rowToTransaction` in `lib/sheets.ts:292`, `date: r[1] ?? ''`, when the sheet's date cell is blank) yields `Number('') === 0`, so a "0" tab rendered next to the real years.
- **Fix**: `app/(app)/reports/page.tsx` — the `years` memo now filters to `Number.isInteger(year) && year > 1000` before sorting, so any malformed/blank-date transaction can no longer surface a fake year tab. Underlying bad row (if any) lives in the user's own Google Sheet and isn't something this session can inspect/fix directly (data is fetched at runtime via the user's Google OAuth token, not stored in the repo).

### Dashboard: duplicate month label in Net Worth Trend chart
- **Root cause**: `app/(app)/dashboard/page.tsx` built `netWorthPoints` by mapping every row of `netWorthHistory` straight to a chart point with no dedup by month. `appendNetWorthSnapshot` (lib/sheets.ts) is fired fire-and-forget (`.catch(() => {})`) whenever the current month isn't snapped yet; two concurrent dashboard loads can both see "not yet snapped" and each append a row for the same month, producing two+ history rows sharing one `month` key — which rendered as the same month label repeated on the chart's x-axis (e.g. "Jul '26" three times).
- **Fix**: `app/(app)/dashboard/page.tsx` — `netWorthPoints` now dedupes via a `Map<month, snapshot>` built by iterating `netWorthHistory` in order (last write per month wins) before sorting/mapping to chart points, so a duplicate-month race can no longer show a repeated label.

### Verification
`tsc --noEmit` clean; full `vitest run` suite (20 files / 600 tests) passing.

---

## 2026-07-01 — Settings: align "Delete All Data" card layout with "Data Storage" (branch claude/delete-data-ui-consistency-xrm9oo)

UI consistency fix on the **About & Data** settings section. The "Delete All Data" (Danger Zone) card was the odd one out: it used a side-by-side `flex items-start justify-between` layout that crammed the description into a narrow left column with the button beside it, so the paragraph wrapped awkwardly. Every sibling card ("Data Storage", "App Update") uses a full-width description paragraph with the action button stacked below it.

- **`app/(app)/settings/page.tsx`** — Danger Zone card now renders `deleteAllDataDesc` as a full-width paragraph followed by the delete button on its own line (`mt-4`), matching the Data Storage / App Update pattern. Removed the `flex justify-between` wrapper and the button's `shrink-0`. Rose color treatment (icon, title, button) intentionally retained to keep the danger semantics; only the layout was normalized.

---

## 2026-07-01 — Investments: simplified to money-flow tracking (branch claude/investment-account-simplify-tcpykc)

Replaced the brokerage-style Holdings tracker (per-lot symbol/quantity/avgCost/currentPrice, live quote refresh, asset-allocation charts, per-holding gain/loss) with a much simpler **money-flow** model. The user found the old feature too fiddly — the per-share prices were the numbers needing constant updates. Confirmed three product decisions via AskUserQuestion: (1) **contributions + current value** model (drop symbols/shares/prices), (2) contributions **record real transfers** (debit a spending account), (3) **no existing data** — retire the old holdings tracker outright.

### New model (money flow, not lots)
- An `investment`-type Account's **`balance` = its current value** (what it's worth now — the figure you update occasionally). Net worth / dashboard / reports already read `balance`, so they stay correct with no extra wiring.
- **Invested (cost basis)** is derived, never stored: `openingBalance + Σ(transfers INTO the account) − Σ(transfers OUT)`. Because contributions are ordinary `transfer` transactions, the source account is debited and money flow stays correct — and any transfer made from the normal Transactions page counts too.
- **Gain = current value − invested**; gainPct = gain / invested (null when nothing invested).

### `types/index.ts`
Removed the `Holding` interface entirely; replaced its doc comment with a note describing the money-flow model.

### `lib/investments.ts` (rewritten, pure + unit-tested)
- `CONTRIBUTION_CATEGORY = 'Investment'` — the category transfers are booked under (CategoryIcon already maps `Investment` → TrendingUp).
- `investedInAccount(account, transactions)` → opening balance + net transfers in/out.
- `accountInvestment(account, transactions)` → `{ accountId, value, invested, gain, gainPct }`.
- `portfolioStats(accounts, transactions)` → `{ value, invested, gain, gainPct, count }` across investment accounts.
- `contributionHistory(account, transactions)` → the account's transfers newest-first, each tagged `direction: 'in' | 'out'`.
- Deleted all old holding math (hasPrice, holdingValue/Cost/Gain/GainPct, allocationByType/Holding, accountInvestmentValue, totalFromPerUnit/perUnitFromTotal).

### `app/api/investments/route.ts` (rewritten)
Now a single **POST `{ accountId, value }`** that sets an investment account's current value (its `balance`) directly via `upsertAccount` (guards `type === 'investment'`, only writes + invalidates when the value changed). Removed the old GET (holdings), the holdings POST/DELETE, and `syncAccountBalance`. Contributions/withdrawals are **not** handled here — they go through `/api/transactions` as plain transfers, reusing all existing balance/reconciliation logic.
- Deleted `app/api/investments/quote/route.ts` (Stooq/CoinGecko price lookups) — no per-share prices anymore.

### `lib/cache.ts`
`INVESTMENT_CACHES` dropped `'holdings'` → `['accounts', 'dashboard', 'badges']` (a value update changes balance → net worth + badges). Contributions bust caches via the transactions route's own `TX_CACHES`.

### `lib/sheets.ts` — removed the Holdings sheet layer
Dropped the `Holding` import, `HOLDINGS_HEADER`, `rowToHolding`/`holdingToRow`, and `getHoldings`/`upsertHolding`/`deleteHolding`. Removed `holdings` from `BatchResult`, the `NonBatchableKey` union, `BATCH_KEYS`, and the `batchGetSheets` task list. `deleteAllData` keeps `'Holdings'` in its tab list (guarded by existence) so any legacy tab still gets wiped.
- `lib/client/api.ts`: removed `Holding` import + `holdings` from `BatchData`.
- `app/api/batch/route.ts`: removed `holdings` from the per-key TTL map.

### `app/(app)/investments/page.tsx` (rewritten)
Loads `accounts` + `transactions` (was `holdings` + `accounts`). Shows a portfolio summary (Current Value / Invested / Total Gain + %), then one card per investment account with invested-vs-current-value tiles, gain, a recent money-flow list (`contributionHistory`, in/out arrows), and three actions:
- **Add money** → Contribute modal (from a spendable account, amount, date, note) → POSTs a `transfer` (source → investment, category `Investment`) to `/api/transactions`.
- **Withdraw** → same modal, reversed (investment → spendable account).
- **Update value** → POSTs `{ accountId, value }` to `/api/investments`; shows a live gain preview.

Source/destination accounts are `isSpendableAccount` (checking/savings/cash); a hint shows when none exist. Empty state (no investment account) still points to the Accounts page. `loading.tsx` skeleton unchanged.

### Locales (`locales/en.json`, `locales/vi.json`)
Replaced the entire `investments.*` block (removed holding/symbol/quantity/price/allocation/quote keys) with the new set: title/subtitle, totalValue/totalInvested/totalGain, invested/currentValue, addMoney/updateValue/withdraw, fromAccount/toAccount/amount/date/note/notePlaceholder, contributeTitle/withdrawTitle/updateValueTitle, contributeHint/withdrawHint/valueHint, flowTitle, noSpendAccount, defaultContributeNote/defaultWithdrawNote ({name}), saveBtn/cancelBtn, toastContributed/toastWithdrawn/toastValueUpdated/toastFailed, plus noAccountTitle/noAccountBody/goToAccounts/unknownAccount. vi mirrors en.

### Tests / verification
Rewrote `lib/__tests__/investments.test.ts` for the new pure functions (investedInAccount, accountInvestment gain/loss/null, portfolioStats aggregation + empty-safe, contributionHistory ordering/direction). Fixed `lib/__tests__/store.test.ts` fake `BatchData` (removed `holdings`). `tsc --noEmit` clean; `eslint` **0 errors** (only pre-existing warnings, incl. the load-effect setState pattern reused here); `vitest` **594 passing**; `next build` succeeds.

---

## 2026-07-01 — Time-zone synchronization (system time fix + Settings picker)

**Problem.** Every "today"/"now" in the app was computed with `new Date()` + local getters. The dashboard is a server component (`force-dynamic`) so its date math ran in the **server's UTC** clock, while every other page (`'use client'`) ran in the **browser's** zone. Result: the dashboard's month/day/"days elapsed" (and the bills/timeline math elsewhere) could sit a few hours out of step. There was also no way to pick a region.

**Fix — one user-chosen IANA zone anchors all date math, resolved the same way on both server and client.**

- **`types/index.ts`** — `TaxSettings` gains required `timeZone: string` (IANA id).
- **`lib/utils.ts`** — new: `DEFAULT_TIME_ZONE = 'America/New_York'` (Eastern — Toledo, OH default), `TZ_COOKIE = 'nf_tz'`. Helpers:
  - `getTimeZone()` — client resolver: prefers the `nf_tz` cookie, then the browser zone, then default. (Server code should pass an explicit zone instead.)
  - `zonedNow(tz?)` — returns a `Date` whose **local getters** (`getFullYear/getMonth/getDate/getHours…`) reflect the wall-clock in `tz` (built via `Intl.DateTimeFormat('en-US',…).formatToParts`, normalizing hour `24`→`0`). Lets existing `now.getMonth()`-style code become zone-correct with no other changes.
  - `today(tz?)` — `YYYY-MM-DD` in the zone via `Intl.DateTimeFormat('en-CA',…)` (ISO-shaped). **Signature is back-compatible** — the tz arg is optional, so all existing `today()` client callers keep working (they now resolve via cookie/browser).
  - `formatClock(tz?, withSeconds?)`, `timeZoneAbbrev(tz?)` — for the Settings live-clock preview.
  - `DEFAULT_TAX_SETTINGS.timeZone = DEFAULT_TIME_ZONE`.
- **`lib/sheets.ts`** — `parseSettingsRows` reads `time_zone` (defaults to `DEFAULT_TAX_SETTINGS.timeZone` so **legacy sheets with no row default to Eastern**); `saveSettings` writes the `['time_zone', …]` key/value row. (Settings range is `A2:B100`, plenty of headroom.)
- **`app/(app)/dashboard/page.tsx`** — `const now = new Date()` → `const now = zonedNow(settings.timeZone)`. This is the core bug fix; the dashboard already loads `settings` in its one batched round trip.
- **`app/api/badges/route.ts`** — reordered to fetch data first, then `now = zonedNow(settings.timeZone)` so overdue/over-budget counts flip at the user's local midnight (imports `zonedNow`).
- **`app/api/notifications/route.ts`** — reads `nf_tz` cookie (`|| DEFAULT_TIME_ZONE`) and uses `zonedNow(timeZone)` for the month key (imports `zonedNow`, `DEFAULT_TIME_ZONE`).

**Cookie mirror (nf_tz).** Mirrors the `nf_lang` pattern so server components read the same zone the client uses without a round trip. Written by the Settings page: on settings **load**, on **zone change** (immediate — `handleTimeZoneChange`), and on **reset** (to default). Because `parseSettingsRows` defaults to Eastern and the client falls back to the browser zone, correctness holds even before the cookie exists.

**`lib/timezones.ts` (new).** Curated `TIME_ZONE_OPTIONS` (US zones first — Eastern labeled "New York, Toledo, Detroit" — then Americas / Europe & Africa / Asia & Pacific), `TIME_ZONE_GROUPS` (optgroup order), `detectTimeZone()` (browser zone or undefined), `timeZoneLabel(value)`.

**Settings UI — `app/(app)/settings/page.tsx`.** New **"Time & Region"** card (Clock icon) in the General section, between Language & Region and Dashboard Preferences:
- **Live clock preview** — gradient tile showing the selected zone's label + date (`formatDate(today(tz))`), big `tabular-nums` time (`formatClock(tz)`) and abbrev (`timeZoneAbbrev(tz)`). Driven by a new `clockTick` state updated by a 1s `setInterval` effect (`key={clockTick}`).
- **Grouped `<select>`** (native, styled to match the `Select` component) of `TIME_ZONE_OPTIONS` rendered as `<optgroup>`s; `onChange` → `handleTimeZoneChange` (cookie + state immediately; **Save** persists to the sheet).
- **"Use my current zone"** shortcut shown when `detectTimeZone()` differs from the saved zone.
- Load effect now defaults/normalizes `timeZone` and seeds the cookie; `handleReset` re-seeds the default cookie.

**Locales** (`en.json`, `vi.json`) — added `settings.timeRegion`, `settings.timeZoneLabel`, `settings.timeZoneDesc`, `settings.useDetectedZone` (vi mirrors en).

**Tests / verification.** `lib/__tests__/tax.test.ts` `BASE_SETTINGS` literal gains `timeZone: 'America/New_York'` (required-field fix). `tsc --noEmit` clean; eslint 0 errors on changed files (only pre-existing load-effect warnings elsewhere); `vitest` **599 passing**.

---

## 2026-07-01 — Savings interest (APY) — set a rate & record bank-paid interest

**Goal.** Let a savings account carry an interest rate (APY) and record the interest the bank credits, calculated from the balance. Motivated by a real 360 Performance Savings account at 3.00% APY.

**Reused the existing `apr` field.** `Account.apr` already persists generically for every account (sheets column L / `r[11]`, read+written by `rowToAccount`/`upsertAccount`), so no schema/persistence change was needed — only the UI gates that decide when it's shown/saved.
- **`types/index.ts`** — widened the `apr` doc comment: it now covers savings too, where it represents the **APY** used to calculate credited interest (see `calcSavingsInterest`).

**`lib/calculations.ts` — new pure `calcSavingsInterest(balance, apyPct, periodsPerYear = 12)`.** APY is the *effective* annual yield after compounding, so the per-period rate is `(1 + APY)^(1/periods) − 1` (NOT naïve `APY/periods`); interest for one period = `balance × periodicRate`, `roundCents`-ed. Defaults to 12 (monthly crediting — the 360 Performance Savings model). Returns 0 for non-positive balance/rate/period so callers can prefill safely.

**Accounts page (`app/(app)/accounts/page.tsx`).**
- `handleSave` now keeps `apr` for `savings` too (`credit || loan || savings`), still `Math.max(0, …)`, cleared on other types.
- New **APY input** rendered only for `type === 'savings'` (reuses `form.apr`), with a hint. Digits+dot sanitized like the credit/loan APR inputs.
- Savings rows show an emerald **`{rate}% APY` badge** (`accounts.apyBadge`) under the name when `apr` is set.

**Savings page (`app/(app)/savings/page.tsx`) — "Add Interest" flow.**
- New header action **"Add Interest"** (`Percent` icon, secondary) beside Withdraw/Deposit, shown whenever there are savings accounts.
- New `InterestForm` state + `EMPTY_INTEREST_FORM`. `openInterest()` prefers an account with a rate set and prefills the amount via `calcSavingsInterest(balance, apr)`. `selectInterestAccount()` re-suggests when the account changes in the modal.
- `handleInterest()` posts an **`income`** transaction (raises the savings balance — matches `nextBalanceForAccount`/`applyIncomeBalance` for a non-debt account), `category: 'Interest'`, description defaulting to `'Interest'`. Distinct from a manual deposit, which is `category: 'Transfer'`.
- New **Add Interest modal**: account select, an emerald estimate card (`+$X`, "Estimated interest at {rate}% APY" + hint) when the account has a rate — or a neutral "no rate set" hint pointing to Accounts — an **editable amount** (prefilled from the estimate so it can be matched to the exact figure the statement shows), optional description, and date.

**Locales (`en.json`, `vi.json`).** Added `savings.addInterest`, `savings.interestAmount`, `savings.interestEstimate` ({rate}), `savings.interestEstimateHint`, `savings.noRateHint`; `accounts.apy`, `accounts.apyHint`, `accounts.apyBadge` ({rate}). vi mirrors en.

**Tests / verification.** New `describe('calcSavingsInterest')` in `lib/__tests__/calculations.test.ts`: compounds APY→monthly (≈$24.66 on $10k at 3%), stays below naïve simple interest, 12 monthly credits compound up to ~the stated APY (~+$300/yr), `periodsPerYear=1` = full APY, zero-guards, cent-rounding. `tsc --noEmit` clean; eslint 0 errors (only the pre-existing load-effect `set-state-in-effect` warnings); `vitest` **600 passing**; `next build` succeeds.

---

## 2026-06-30 — Investments rework: per-unit ↔ total entry + Robinhood MCP assessment (branch claude/investment-robinhood-mcp-1jeunt)

Follow-up to the Investments feature. Two asks: (1) can the newly-linked **Robinhood MCP** drive secure real-time per-user money sync in the deployed app, and (2) if not, let a holding's price/total "chase backwards or forwards" so you can enter whichever figure you actually know.

### Robinhood MCP assessment (no code — architectural conclusion)
Not usable for secure per-user sync in the shipped app, and left out of the runtime deliberately:
- The `mcp__Robinhood__*` tools live in the **Claude Code agent session**, not in the Next.js runtime. The app authenticates each user with their **own Google** OAuth (`lib/apiRoute.ts` `withSession`) and stores everything in **their own Google Sheet** — there is no per-user Robinhood credential anywhere in the runtime.
- Real per-user sync would need each user to OAuth into *their own* Robinhood account. Robinhood has no official public third-party OAuth; the MCP is a single private connection tied to one account's token. Embedding it would expose one account's portfolio + a shared secret token to every user — a security non-starter.
- Correct pattern for the deployed app stays the existing keyless public quotes (Stooq + CoinGecko) in `/api/investments/quote`; manual entry remains the always-available fallback.

### Per-unit ↔ total conversion ("chase backwards & forwards")
- **`lib/investments.ts`** — two new pure, quantity-safe helpers: `totalFromPerUnit(perUnit, quantity)` (forwards: price of one unit × quantity → total, rounded to cents) and `perUnitFromTotal(total, quantity)` (backwards: total ÷ quantity → per-unit, kept to 6 dp so fractional-crypto totals round-trip; returns 0 on quantity ≤ 0 / non-finite input instead of NaN/Infinity).
- **`lib/__tests__/investments.test.ts`** — +4 tests (forwards, backwards, fractional-crypto round-trip, quantity-safety). Suite now 14 passing in this file.
- **`app/(app)/investments/page.tsx`** — add/edit form reworked: Quantity is its own full-width field; cost basis and current price each expose a **per-unit input paired with a total input** (`grid-cols-2`). Editing either side chases the other through quantity (total inputs disabled until a quantity is entered, with a hint). Data model unchanged — per-unit `avgCost`/`currentPrice` remain the single source of truth; totals are derived on display and back-solved on edit, so no migration. Live preview enriched from a single market-value line to **cost basis + market value + unrealized gain** (gain colored, shown only once both a price and a cost exist).
- **Locales** (`en.json`/`vi.json`) — `avgCost`/`currentPrice` relabelled with "/ unit"; new `totalCost` and `totalHint`. Reused existing `totalValue`/`totalGain`/`costBasis`/`marketValue`.

### Verification
`tsc --noEmit` clean; `eslint` 0 errors (pre-existing warnings only); investment test file 14 passing.

---

## 2026-06-30 — Investments: track stocks, ETFs & crypto holdings (branch claude/investment-account-robinhood-feature-thfktu)

Added a full **Investments** feature so a user setting up a Robinhood (or any) brokerage can track what's *inside* their investment accounts — VOO/ETFs, individual stocks, and crypto — not just a single account balance. The app already had an `investment` account *type* but no holdings model. Backed by a new `Holdings` tab in the user's own Google Sheet, same privacy-first model as everything else.

### Data model
- **`types/index.ts`** — new `Holding { id, accountId, symbol, name, assetType: 'stock'|'etf'|'crypto', quantity, avgCost, currentPrice, priceUpdatedAt, notes, createdAt }`. Market value = quantity × currentPrice; cost basis = quantity × avgCost; unrealized gain = the difference. A holding lives inside an `investment`-type Account.
- **`lib/sheets.ts`** — `HOLDINGS_HEADER` (11 cols A–K); `getHoldings`/`upsertHolding`/`deleteHolding` follow the lazy-create-on-missing-tab pattern (`ensureSheet` + `isMissingTabError`) used by Loans/Funding/Subscriptions. `holdings` added to `BatchResult`, `NonBatchableKey`, `BATCH_KEYS`, the `batchGetSheets` task list (own getter, not the batchGet of always-present sheets), and `deleteAllData`'s tab list.

### Pure calc library (new `lib/investments.ts`, unit-tested)
`hasPrice`, `holdingValue` (falls back to cost basis when un-priced so a new position isn't a phantom 100% loss), `holdingCost`, `holdingGain`, `holdingGainPct` (null when no basis), `portfolioStats` (value/cost/gain/gainPct/count, empty-safe), `accountInvestmentValue(holdings, accountId)`, `allocationByType`, `allocationByHolding`. All round to cents via `roundCents` from calculations.ts. Tests in `lib/__tests__/investments.test.ts` (value/cost/gain/%, missing-price fallback, no-basis null, loss case, fractional crypto, aggregation, per-account sum, allocation ordering).

### Account-balance auto-sync (the integration trick)
`app/api/investments/route.ts` — GET (cached `holdings`, SHORT ttl), POST upsert, DELETE. After any mutation, `syncAccountBalance` recomputes the owning **investment** account's `balance = accountInvestmentValue(holdings, accountId)` and upserts it only if changed (and never touches a non-investment account). Because net worth / dashboard / reports all read `account.balance`, the portfolio flows into them with zero extra wiring. New `INVESTMENT_CACHES = ['holdings','accounts','dashboard','badges']` in `lib/cache.ts`; route invalidates it.

### Optional best-effort price refresh
`app/api/investments/quote/route.ts` — POST `{ items: [{symbol, assetType}] }` → `{ quotes, failed }`. Stocks/ETFs via Stooq CSV (`stooq.com/q/l/?s=voo.us&f=sc&e=csv`, `.us` suffix), crypto via CoinGecko `simple/price` using a curated symbol→id map (BTC→bitcoin, etc.). Each fetch is timeout-guarded (6s AbortController) and try/catch-wrapped so a blocked network/rate-limit/unknown symbol degrades to "no quote" rather than failing — manual entry always works.

### UI
- **`app/(app)/investments/page.tsx`** + `loading.tsx` — mirrors the Subscriptions page conventions (peekCache seed, ensureResources, useAutoRefresh, PageHeader, Card/Button/Input/Select/Modal, toast). Summary cards (Total Value / Total Gain $ / Total Return %), a CSS stacked **allocation bar + legend** by asset class (indigo ETF / sky stock / amber crypto — avoids the recharts ready-state dance), holdings **grouped by account** (largest value first) with per-holding value + gain ($ and %, up/down arrow + color), add/edit modal with a live market-value preview, and a **Refresh prices** button. Empty states: no investment account → CTA to /accounts; account but no holdings → add CTA. Symbols upper-cased; `priceUpdatedAt` stamped only when the price actually changes. After save/delete/refresh, `load(true)` re-pulls so the synced account balance shows.
- **`components/Sidebar.tsx`** — `TrendingUp` nav item under the Money group (desktop), in `ALL_MOBILE_NAV`, and in `NAV_GROUP_OF` (money).
- **`lib/client/api.ts`** (`BatchData` + `holdings`), **`app/api/batch/route.ts`** TTL map (`holdings: SHORT`), and `lib/__tests__/store.test.ts` `fakeData` fixture all gain `holdings`.

### Locales
`nav.investments` + a full `investments.*` block in both `locales/en.json` and `locales/vi.json` (title/subtitle, summary labels, asset-type labels, add/edit form, toasts incl. price-refresh outcomes, empty/no-account states).

### Verification
`tsc --noEmit` clean; `eslint` **0 errors** (only the pre-existing documented warnings); `vitest` **595 passing** (was 585, +10 investment tests); `next build` succeeds (`/investments`, `/api/investments`, `/api/investments/quote` all compile).

---

## 2026-06-27 — Fix loan bill split payment using wrong amount (branch claude/loan-bill-split-payment-798pli)

**Bug:** When paying a loan-linked bill that was also split (e.g. Ford car payment $510.76, your share $210.76, Mom's share $300), `openPayModal` pre-filled the payment amount with `myBillShare(bill)` = $210.76 for ALL split bills — including loan ones. This meant `buildLoanPaymentTxs` only applied $210.76 to the loan instead of the full $510.76, producing a tiny $0.88 principal transfer and an incorrect interest expense. The account balance was also only reduced by $210.76 rather than $510.76.

**Fix** (`app/(app)/bills/page.tsx`, `openPayModal`):
Changed the pre-fill logic so loan-linked split bills use `defaults.amount` (the full bill amount) rather than `myBillShare`. Regular (non-loan) split bills keep the old behaviour — pre-fill your share only, since their shares are fronted as separate cashOut transfers. The split receivable records (others owe you) are created correctly in both cases.

**Hardening — single source of truth + regression tests** (`lib/calculations.ts`, `app/(app)/bills/page.tsx`, `lib/__tests__/calculations.test.ts`):
Extracted the per-bill-kind payment amount into one tested helper `defaultBillPaymentAmount(bill)` so the Bills page (and any future data-repair path) can't diverge again:
- loan-linked bill → full `bill.amount` (whole payment flows into the loan as interest+principal; others' shares are receivables only)
- plain split bill → `myBillShare` (others fronted separately)
- unsplit bill → full amount
`openPayModal` now calls this helper instead of the inline condition. Added 5 regression tests under `describe('defaultBillPaymentAmount')` including the exact Ford scenario ($510.76 total, $300 to Mom, your share $210.76 → loan payment must be $510.76 not $210.76) and a money-conservation check (full = your share + everyone else's shares). Full suite: 585 tests passing, `tsc --noEmit` clean, eslint 0 errors on changed files.

---

## 2026-06-26 — Loan/Split totals, Plus-button notifications, badge auto-refresh (branch claude/loan-split-totals-notifications-1byqd9)

**1. Fix "Owed to you" total for Split Bills** (`app/(app)/transactions/page.tsx`)
`totalOwedSplits` was computed using `x.amount` (the full original share) instead of `splitRemaining(x)` (`amount - repaidAmount`). After partial payments the summary card and the Splits modal both showed the original total instead of what remains. Changed the reducer on line ~1148 to use `splitRemaining(x)`. The Bills page already correctly used `splitRemaining` — now consistent.

**2. Toast notification from the Plus (+) button** (`app/(app)/dashboard/QuickAddTransaction.tsx`)
`handleSave` previously called the API with a bare `await fetch(...)` and no feedback — no toast, no error state. Added `useToast` hook and wrapped the call in try/catch: success shows `t('transactions.toastAdded')`, failure shows `t('transactions.toastFailedSave')`. Same UX as the full Transactions page Add flow.

**3. Menu badge numbers auto-refresh without page reload** (`components/Sidebar.tsx`, `app/(app)/bills/page.tsx`, `app/(app)/transactions/page.tsx`, `app/(app)/dashboard/QuickAddTransaction.tsx`)
`useBadges` used sessionStorage with a 2-minute TTL and only fetched once on mount — badges never updated after actions (bill payments, new transactions). Added a `'novafi:badges-invalid'` CustomEvent protocol: callers clear `'nf_badges_cache_v2'` from sessionStorage and dispatch the event; `useBadges` listens and immediately refetches. Event is dispatched after:
- Any bill payment or skip (`advanceBillDue` in bills page)  
- Any transaction add/edit in the transactions page  
- Any transaction add in QuickAddTransaction
This means paying an overdue bill makes the red badge on Bills drop immediately; adding a transaction clears a stale over-budget badge without requiring a reload.

---

## 2026-06-24 — Cap rendered rows in Funding pool history lists (branch claude/sweet-wright-ujh086)

**Follow-up to the targeted-load change below.** That fix bounded the *network* payload (only a pool's owned ledger rows are fetched). This one bounds the *DOM*: expanding a pool with a long history (spends / payments / contributions / activity) previously rendered **every** row at once. With 100+ entries that's a lot of nodes per expanded card.

**`CappedList` wrapper** (`app/(app)/funding/page.tsx`)
Added a small presentational component + `HISTORY_CAP = 20`. It keeps the existing scrollable container (`max-h-48 overflow-y-auto`) but renders at most `HISTORY_CAP` of its children, with a "Show all (N) / Show less" toggle below when there are more. Children are the already-keyed row elements (`Children.toArray` → `slice`), so capping never reorders or re-keys anything and each list keeps its own independent toggle state. Wrapped all four per-pool history lists (spends, contributions, repayments, activity) — each passes a localized `moreLabel`/`lessLabel`. Imported `Children, type ReactNode`.

**Locales** (`locales/en.json`, `locales/vi.json`)
Added reusable `common.showAllCount` ("Show all ({count})" / "Xem tất cả ({count})") and `common.showLess` ("Show less" / "Thu gọn"). (Both files must stay in sync — `t()` types `vi` as `typeof en`.)

`tsc --noEmit` clean; `eslint` 0 errors; `vitest` 580 passing; `next build` succeeds.

---

## 2026-06-24 — Stop feature pages loading the whole ledger to show settled history (branch claude/sweet-wright-ujh086)

**Problem.** Settling a Loan/Split/Bill/Funding item writes a row to the Transactions sheet (correct). But the pages that show those settled items pulled the **entire** Transactions sheet just to resolve the handful of rows they reference when you expand the history. Fine at 10–20 settled payments, increasingly wasteful toward 100+ as the ledger grows without bound. Goal: reduce the transactions loaded for these views.

**1. Targeted "by ids" transaction read** (`app/api/transactions/route.ts`)
`GET /api/transactions` now accepts an optional `?ids=a,b,c` query param and returns only those rows. No param → the full ledger as before (back-compat). It filters off the **same** cached full list (`cachedOrFetch` under the `transactions:<sheet>` key), so it costs no extra Sheets quota and stays consistent with the invalidation the POST/PUT/DELETE handlers already do. Rewrote the handler from `cachedGet({...})` to `withSession(...)` + `cachedOrFetch(...)` so it can post-filter; reads params via `new URL(req.url).searchParams` (works for both `NextRequest` and a plain `Request`, which the route tests use). Imports `cachedOrFetch`; dropped the now-unused `cachedGet` import.

**2. Client helper** (`lib/client/api.ts`)
Added `loadTransactionsByIds(ids)` — one targeted GET to `/api/transactions?ids=…` (url-encoded, deduped by caller). Returns `[]` for an empty id list without a round trip. Type-only `Transaction` import already present.

**3. Funding pages referenced-row set** (`lib/funding.ts`)
Added pure, unit-tested `referencedTxIds(fundings)` → the deduped set of ledger rows the pools OWN: each pool's `spendTxIds`, the legacy `contributionTxId`, each repayment (`FundingRepay`) id, and a real pool's `contributions[].id`. This is exactly the set `poolTxCount` counts. Spends/contributions feed the spend & activity lists; repayment rows are included because the page reverses them optimistically when a payback is edited/deleted or a paid participant is dropped (`applyRows`).

**4. Funding page targeted load** (`app/(app)/funding/page.tsx`)
`load()` now fetches only `['funding','accounts']` via the batch, then resolves just `referencedTxIds(funding)` through `loadTransactionsByIds` into local `transactions` state (no longer seeded from `peekCache(['transactions'])`, which would be the whole sheet). Everything downstream (`groupFundingSpends`, `buildPoolActivity`, `repointRealPoolAccount`, `planVirtualPoolEdit`, `applyRows`) only ever looks up owned rows, so it keeps working — now bounded by funding activity instead of the global ledger. `loading` gate switched to `peekCache(['funding','accounts'])`. The post-mutation `await load(true)` re-derives ids from the fresh funding records, so new spends/paybacks stay in lockstep.

**5. Bills page: drop a dead full-ledger load** (`app/(app)/bills/page.tsx`)
The page batch-loaded `transactions` and set state, but the array was **never read** — settled-split history is derived entirely from the bounded `splits` records. Removed `transactions` from `peekCache`, `ensureResources`, the state, and `setTransactions`, so visiting Bills no longer pulls the whole ledger. (`Transaction` type still used for the pay/split builders, import kept.) Note: this no longer warms the transactions client-cache for a later Transactions-page visit — an acceptable trade for not loading the ledger here.

Loans/one-off Splits live on the Transactions page, which loads the full ledger by design (it IS the ledger), so no change there.

**Tests / verification.** Added `?ids=` coverage to `lib/__tests__/transactions-route.test.ts` (subset filter + empty-list → `[]`) and `referencedTxIds` coverage to `lib/__tests__/funding.test.ts` (spend/contribution/payback/cash-in union + dedup, empty pool). `tsc --noEmit` clean; `eslint` 0 errors (only pre-existing load-effect/purity warnings); `vitest` **580 passing**.

---

## 2026-06-23 — Subscriptions summary cards: cleaner alignment (branch claude/ui-update-pmzt1p)

**Summary card layout** (`app/(app)/subscriptions/page.tsx`)
The three summary cards (Monthly Cost / Yearly Cost / Active Subscriptions) used a plain block layout. Because the "Active Subscriptions" label is longer and wraps to two lines (while the other two stay on one), its number sat lower than the other two cards' numbers, making the row look misaligned and cramped. Switched each `Card` to `flex flex-col`, made the label `flex-1` (so it fills the space above the value), and bumped the label's bottom gap from `mb-1` to `mb-2`. Now the numbers align on a shared bottom baseline across all three cards regardless of how many lines each label wraps to — robust for both EN and VI label lengths. Pure UI change; no logic touched.

---

## 2026-06-22 — Subscriptions UI: label & text alignment fixes (branch claude/subscription-title-text-alignment-da8og6)

**1. Third summary card label** (`app/(app)/subscriptions/page.tsx`)
The third summary card shows the count of active subscriptions (`activeSubs.length`) but was mislabeled with `t('subscriptions.monthlyCost')` ("Monthly Cost"). Added a new locale key `subscriptions.activeSubscriptions` ("Active Subscriptions" / "Gói đang hoạt động") to `locales/en.json` and `locales/vi.json`, and switched the card to use it.

**2. Tracked subscription metadata alignment** (`app/(app)/subscriptions/page.tsx`)
The frequency/category/account meta row used `flex items-center gap-2` with no wrapping, so when a long account name (e.g. "Huntington Credit") wrapped inside its span, the `·` separators were vertically stranded against the centered two-line text. Changed the row to `flex flex-wrap items-center gap-x-1.5 gap-y-0.5` and added `whitespace-nowrap` to each piece so each label+separator wraps cleanly as a whole unit.

---

## 2026-06-22 — Funding section + 10 new features (branch claude/confident-darwin-n5b8n6)

### Round 2 — 10 feature additions

**1. Equal-split calculator** (`app/(app)/funding/page.tsx`)
"÷ Split equally (N people)" button in spend modal fills `spendMine` with `totalAmount / participants.length`. Only shown for virtual pools with >1 participant.

**2. Custom dates** (`app/(app)/funding/page.tsx`)
Date pickers added to: spend modal (`spendDate`), contribution modal (`contribDate`), payment modal (`payDate`). All state was already added in Round 1; modal fields were wired up in Round 2.

**3. "You're Owed" banner** (`app/(app)/funding/page.tsx`)
Gradient `from-indigo-600 to-violet-600` card shown above the pool list when `totalOwedAll > 0`. Shows total amount, tab count, and outstanding people count.

**4. Sort & filter bar** (`app/(app)/funding/page.tsx`)
Filter pills (All / Tabs / Vaults / Needs action) + sort select (Most recent / Most owed / A→Z). `filteredPools` and `sortedPools` derived consts. Pool list now renders `sortedPools.map(...)`. Only visible when >1 active pool.

**5. Copy/share pool summary** (`app/(app)/funding/page.tsx`)
`copyPoolSummary(f)` formats a multi-line summary (amounts, members, statuses) and copies to clipboard via `navigator.clipboard`. Share2 icon button in each card header.

**6. Spending categories** (`app/(app)/funding/page.tsx` + `lib/funding.ts`)
`POOL_SPEND_CATEGORIES` const (Food, Fun, Shopping, Travel, Health, Other). Category pill selector in spend modal. Category badge shown on spend items in the card (hidden for 'Other'). `buildSpendTxs` accepts `spendCategory` param; `FundingSpend.category` field.

**7. Group Vault progress milestone toasts** (`app/(app)/funding/page.tsx`)
`recordContribution()` fires toasts at 25/50/75/100% of savings target (delayed 500ms for effect).

**8. Pool activity log** (`app/(app)/funding/page.tsx` + `lib/funding.ts`)
`buildPoolActivity()` builds a unified sorted timeline (created, spend, contribution, repayment). Collapsible "Activity" section at bottom of each card with colored dot timeline, only shown when >1 entry. `openActivity` Set controls per-card expansion.

**9. Sort & filter** (see #4 above)

**10. Dashboard FundingWidget** (`app/(app)/dashboard/FundingWidget.tsx`, `app/(app)/dashboard/page.tsx`)
New client component fetches `ensureResources(['funding', 'transactions'])`. Shows Group Tab owed summary + Group Vault progress bars. Only renders when there are active pools. Added to dashboard page before Recent Transactions.

**Locales added** (`locales/en.json` — funding section):
`date`, `splitEqually`, `spendCategory`, `owedBannerTitle`, `owedBannerSub`, `tabSingular`, `tabPlural`, `personSingular`, `personPlural`, `summaryCopied`, `summaryFailed`, `filterAll`, `filterTabs`, `filterVaults`, `filterAction`, `sortRecent`, `sortOwed`, `sortAZ`, `activityTitle`, `activityCreated`, `activitySpend`, `activityContrib`, `activityRepay`, `milestone25`, `milestone50`, `milestone75`, `milestone100`, `sharePool`, `noPools`

---

## 2026-06-22 — Funding section redesign (branch claude/confident-darwin-n5b8n6)

### Core bug fix: deleting a pool no longer deletes the linked bank account
`app/api/funding/route.ts` DELETE handler now checks `account.type === 'pool'` before calling `deleteAccount`. Only legacy auto-created `pool`-type holding accounts are deleted; real `checking`/`savings`/`cash` accounts the user chose are left untouched.

### Pool type rename
- `virtual` pool → **Group Tab** (you front the money, group pays you back)
- `real` pool → **Group Vault** (actual cash pooled in a chosen account)
Updated `locales/en.json`: `virtualPool`, `virtualBadge`, `realPool`, `realBadge`, `subtitle`, `emptyDesc`, `virtualHint`, `realHint`, `poolSettledArchived`. Added `settledTitle`, `settledDesc`, `settledArchive`, `settledKeepActive`, `deleteTitle`, `deleteDesc`, `deleteDescEmpty`, `deleteConfirm`.

### Auto-archive confirmation dialog
`recordPayment()` no longer silently archives on full settlement. Instead it defers via new `settledFor` state. A `PartyPopper` modal asks "Everyone's settled up! Archive this tab?" with [Keep active] / [Archive tab]. `confirmSettleArchive(archive: boolean)` handles both paths with the correct success toast.

### Delete safety guard modal
Removed native `confirm()`. New `setDeleteFor(f)` stores the pool, and `confirmDeletePool()` handles the actual deletion. The modal shows the pool name + a warning with the exact number of transactions that will be reversed (`poolTxCount(f)` helper). Uses `Button variant="danger"`.

### History collapsible scroll
All three expandable history lists (spends, contributions, repayments) now use `max-h-48 overflow-y-auto pr-0.5` so the list scrolls inside the card instead of expanding the whole page.

### UI refresh
- Removed `PiggyBank` icon; added `Receipt` (Group Tab) and `Landmark` (Group Vault) from lucide-react.
- Pool cards are now `tone="indigo"` for Group Tab and `tone="emerald"` for Group Vault.
- New-pool type selector shows per-type icon + color when active.

---

## 2026-06-22 — Subscription Tracker + Delete All Data in Settings (branch claude/funny-turing-ew2dac)

### Feature 1: Subscription Tracker (`/subscriptions`)

Manually-managed recurring subscriptions (Netflix, Spotify, memberships, etc.) stored in a dedicated Google Sheets tab.

**New type — `types/index.ts`:**
- `TrackedSubscription` interface: `id, merchant, amount, frequency (weekly|biweekly|monthly|quarterly|yearly), startDate, category, account, isActive, notes`
- Distinct from auto-detected `Subscription` type in `lib/calculations.ts` (that's read-only from transaction history)

**Backend — `lib/sheets.ts`:**
- `SUBSCRIPTIONS_HEADER`, `rowToTrackedSubscription`, `subscriptionToRow` helpers
- `getSubscriptions(accessToken, spreadsheetId)` — uses `isMissingTabError` guard, returns `[]` if tab doesn't exist yet
- `upsertSubscription(...)` — calls `ensureSheet` first, then update-in-place if ID found, otherwise append
- `deleteSubscription(...)` — calls `deleteRowById`
- `BatchResult` extended with `subscriptions: TrackedSubscription[]`
- `NonBatchableKey` extended with `'subscriptions'` (tab may not exist on older spreadsheets)
- `BATCH_KEYS` includes `'subscriptions'`
- `batchGetSheets` handles the subscriptions non-batchable key

**Client type — `lib/client/api.ts`:**
- `BatchData` extended with `subscriptions: TrackedSubscription[]`

**API routes:**
- `app/api/subscriptions/route.ts` (NEW): GET (`cachedGet`), POST (upsert), DELETE (delete by id)
- `app/api/batch/route.ts` TTL record updated with `subscriptions: CACHE_TTL.LONG`

**UI — `app/(app)/subscriptions/page.tsx`** (NEW):
- Summary cards: monthly cost, yearly cost, active count
- Cancel candidates section: active subs with no matching transaction description in last 90 days; dismissed IDs stored in `localStorage` key `nf_sub_dismissed_v1`; dismiss button removes from candidates view
- Full list sorted: active first, then by monthly cost descending; inactive subs shown with "Paused" badge
- Add/Edit modal: merchant, amount, frequency, startDate, category (useCategories hook), account select, notes, isActive toggle
- `app/(app)/subscriptions/loading.tsx` (NEW): skeleton loading state

**Merge with Bills detection (rev 2):**
- Removed the `SubscriptionTracker` component from `app/(app)/bills/page.tsx` entirely (also removed `detectSubscriptions`, `Repeat`, `TrendingUp`, `ExpandableCard` imports that were only used by it)
- Added "Spotted in Your History" section to the subscriptions page: runs `detectSubscriptions(transactions)`, filters out entries already matched to a manually tracked sub via `serviceMatches()` (loose word-overlap), shows prettified merchant name, price-went-up badge, stopped-charging badge, and a "Start tracking" button that pre-fills the Add modal
- Cancel candidate logic updated to also skip subs that are actively auto-detected (meaning they're still being charged)
- `prettifyMerchant()` helper cleans raw transaction descriptions ("NETFLIX.COM 12345" → "Netflix") for display
- Added locale keys: `spottedTitle`, `spottedDesc`, `startTracking`, `priceWentUp`, `stoppedCharging`, `seenFor`

**Navigation — `components/Sidebar.tsx`:**
- Added `RefreshCw` icon entry under `'nav.groupPlan'` group
- Added `'/subscriptions': 'plan'` to `NAV_GROUP_OF`
- Added entry to `ALL_MOBILE_NAV`

**i18n — `locales/en.json` + `locales/vi.json`:**
- `nav.subscriptions` key
- Full `subscriptions` namespace: title, subtitle, addBtn, editBtn, empty, emptyBody, monthlyCost, yearlyCost, activeCount, merchant, merchantPlaceholder, amount, frequency, startDate, category, account, notes, notesPlaceholder, isActive, addTitle, editTitle, saveBtn, cancelBtn, toastAdded, toastUpdated, toastDeleted, toastFailed, toastFailedDelete, confirmDelete, cancelCandidates, cancelCandidatesDesc, noRecentCharge, dismissDetection, perMonth, perYear, inactive, since, freqWeekly, freqBiweekly, freqMonthly, freqQuarterly, freqYearly, summaryActive, summaryMonthly, summaryYearly
- `common.proceed` added to both locales

### Feature 2: Delete All Data in Settings

**Backend — `lib/sheets.ts`:**
- `deleteAllData(accessToken, spreadsheetId)` — fetches spreadsheet metadata, clears `A2:ZZ` on all known data tabs (Transactions, Accounts, Bills, Budgets, Goals, Paychecks, Contacts, Splits, Loans, Funding, Subscriptions, NetWorthHistory), resets Settings tab to defaults via `saveSettings`

**API route — `app/api/delete-all/route.ts`** (NEW):
- `POST` handler: calls `deleteAllData`, then `clearCache()` (clears entire server cache)

**Settings page — `app/(app)/settings/page.tsx`:**
- New state: `deleteAllStep (null|'confirm1'|'confirm2')`, `deleteAllInput`, `deleteAllBusy`
- `DELETE_PHRASE = 'I want to delete my data'`
- `handleDeleteAll()` async function: calls `/api/delete-all`, removes known localStorage keys (`nf_theme`, `nf_lang`, `nf_tx_templates_v1`, `novafi_mobile_nav_order`, `nf_badges_cache_v2`, `nf_sub_dismissed_v1`), clears sessionStorage, then calls `signOut({ callbackUrl: '/' })`
- **Danger Zone card** in About section: rose-themed, shows description, "Delete All Data" button
- **Two-step modal flow:**
  - Step 1 (`confirm1`): Warning with AlertTriangle icon, description, "Proceed" button → advances to step 2
  - Step 2 (`confirm2`): Text input that must match `DELETE_PHRASE` exactly before confirming; "Delete Everything" button disabled until match; shows spinner state
- i18n keys added to `settings` namespace in both locales

---

## 2026-06-18 — CI lint fix: React Compiler couldn't preserve the funding useMemos (branch claude/funding-pool-money-flow-9y4f9f)

CI's `lint` job failed (1 error) after the funding changes: `react-hooks/preserve-manual-memoization` — "Could not preserve existing memoization" on `depositAccounts = useMemo(...)`. Once the new migrate/contribution/edit handlers consumed `depositAccounts`/`chargeAccounts`, the React Compiler could no longer keep their manual `useMemo`. Verified master had 0 errors, so it was introduced here. Fix: compute `chargeAccounts`/`depositAccounts` as plain derived consts (the React Compiler auto-memoizes them) and drop the now-unused `useMemo` import in `app/(app)/funding/page.tsx`. Also asserted `expect(addTxs).toEqual([])` in the rename test to clear an unused-var warning. `npm run lint` now 0 errors (29 pre-existing warnings, same as master); typecheck clean; 576 tests pass.

---

## 2026-06-18 — Stable participant ids so renaming keeps paybacks attached (branch claude/funding-pool-money-flow-9y4f9f)

**User:** renaming a virtual-pool participant should keep their paybacks ("we will care about stable id"). Previously paybacks were keyed by name, so the edit-pool flow treated a rename as remove+add and reversed the renamed person's paybacks.

### `types/index.ts`
- `FundingParticipant.id?: string` — stable identity preserved across edits (optional for legacy rows / real-pool participants derived from contributions, which carry no paybacks).
- `FundingRepayment.participantId?: string` — stable link to the participant (absent on legacy rows → matched by name).

### `lib/funding.ts`
- New `repaymentBelongsTo(r, p)`: matches by `participantId === p.id` when both present, else by display name (legacy fallback).
- `participantRepaid(repayments, p)` now takes the **participant** (was a name) and uses the matcher; `participantOwed` follows.
- `planVirtualPoolEdit(f, newParticipants, description, transactions, keptRename)` gained the `keptRename` arg: a map of each surviving participant's **old name → new name** (unchanged names map to themselves; old names absent from it = removed). Kept paybacks have their stored `participant` updated to the new name and `participantId` (re)linked to the surviving participant — so a rename never detaches a payback; removed participants' paybacks are still reversed.

### `app/(app)/funding/page.tsx`
- `OtherRow` gained `id` (stable) + `origName` (name when the edit modal opened); `emptyOther` seeds an `id`. New `myRowId` state gives the "me" pledge a stable id (reset in `openNew`).
- `draftParticipants` / `editParticipants` now stamp each participant with its row id; `openEdit` captures each row's `id` (backfilled for legacy) + `origName`, and `editMyId`.
- `saveEdit` builds `keptRename` from the rows (origName → new name for survivors) and the dropped-payback count from it, then calls `planVirtualPoolEdit`.
- `recordPayment` stamps each payback with the payer's `participantId` (falls back to the edited row's existing id).
- Card display `participantRepaid(f.repayments, p)` (was `p.name`).

### Tests (`lib/__tests__/funding.test.ts`)
- `participantRepaid`/`repaymentBelongsTo`: id match survives a stale stored name; legacy name fallback. New `planVirtualPoolEdit` rename case (paybacks re-keyed, nothing reversed). Existing edit + settle-up cases updated to the new signatures (participant object; `keptRename` map; participants/paybacks carry ids).

**Verification:** `tsc --noEmit` clean; full `vitest` **576 passing**; eslint on changed files shows only the two pre-existing notes.

---

## 2026-06-18 — Edit pool: adjust people / pledges / description, with synchronized & reversible cash (branch claude/funding-pool-money-flow-9y4f9f)

**User request:** add an "edit pool" so you can add/remove group people or change the total fund amount, keeping all transactions synchronized and reversible. (Same branch as the real-pool-money-flow change above.)

### `lib/funding.ts`
- **New `planVirtualPoolEdit(f, newParticipants, description, transactions)`** → `{ funding, addTxs, removeTxIds }`. Virtual pledges are virtual (no cash), so the only participant-linked cash rows it touches are: (1) a **removed** participant's paybacks → reversed and dropped from the pool; (2) the **legacy** upfront others'-contribution row (`contributionTxId`, only on old pools that fronted others' cash) → rebuilt via `buildContributionTx` to the new others' total (reusing the original row's description/date), or reversed outright when no other person remains. Recomputes `participants` + `totalContributed`; spends are untouched (charged to accounts independent of the roster).

### `app/(app)/funding/page.tsx`
- Added an **Edit (Pencil) button** to every pool card's action group, and an **Edit-pool modal**.
  - **Virtual pools:** edit description + the roster (my pledge via include-me/amount, plus an add/remove "other people" editor mirroring the create modal); the pool total updates live. On save, `editParticipants()` builds the new roster and `planVirtualPoolEdit` plans the cash sync; if any removed person had paybacks, a confirm (`funding.confirmDropPaid`) warns those will be reversed.
  - **Real pools:** edit description + savings target only — the roster/total derive from contributions (managed via Add money / the contributions list, already reversible), noted via `funding.editRealHint`. Save is a pure data update (no cash rows).
- New state: `editFor`, `editDesc`, `editTarget`, `editIncludeMe`, `editMyAmount`, `editOthers`; helpers `openEdit`, `editParticipants`, `saveEdit`.

### Locales (`en.json`, `vi.json`)
- Added `funding.editPool`, `poolUpdated`, `editVirtualHint`, `editRealHint`, `confirmDropPaid`.

### Tests (`lib/__tests__/funding.test.ts`)
- New `planVirtualPoolEdit` suite: roster/total recompute with no cash rows when nobody's removed; a removed participant's paybacks reversed + dropped; legacy upfront row rebuilt to the new others' total; legacy row reversed outright when the last other person is removed.

**Verification:** `tsc --noEmit` clean; full `vitest` **574 passing**; eslint on changed files shows only the two pre-existing notes (`load()` set-state-in-effect warning + `depositAccounts` useMemo compiler note).

---

## 2026-06-18 — Real money pools hold their cash in a CHOSEN real account (branch claude/funding-pool-money-flow-9y4f9f)

**User feedback:** "For the Funding, real money pool, it should reflect the money flow into the chosen Accounts." Real pools used to auto-create a hidden synthetic `pool`-type holding account, so the pooled cash flowed into a phantom account rather than a real account the user actually holds the money in. Now a real pool holds its cash in a real deposit account you pick, so that account's balance reflects the money going in and out. (Two confirmed design choices: hold cash in **one chosen real account**; **migrate** legacy pools on next touch.)

### `lib/funding.ts`
- **`buildPoolContributionTx`** now returns `tx: Transaction | null`. New rule: when it's my own money and `fromAccount === poolAccountId` (the holding account), the money is already there → **no cash row** (just earmarked, mirroring a virtual pool's own pledge). Funding my share from a *different* account still builds the `Transfer` row (account→holding); others' money is unchanged (empty→holding, category 'Funding', held-for-others). Updated the real-pool header comment.
- **New `repointRealPoolAccount(f, newAccountId, transactions)`** → `{ funding, addTxs, removeTxIds } | null`. Re-points every cash row the pool created (spends + contributions) from `poolAccountId` onto `newAccountId` (remove old rows, add identical copies with the account/toAccount swapped, fresh ids), and remaps the pool's `spendTxIds` + `contributions[].id` to the new ids. Because every row that fed the old account is moved off, the old (synthetic) account nets back to 0 → safe to delete. No-op when target equals current / no holding account.

### `app/(app)/funding/page.tsx`
- **`createRealPool`**: no longer creates a synthetic `pool` account. Uses the chosen deposit account (`accountId`) as `poolAccountId`/`account`. My initial contribution is funded from the holding account itself → no cash row; others' cash transfers into it. Drops the `addAccount` arg to `persist`.
- **`recordContribution`**: handles the nullable tx (`tx ? [tx] : []`).
- **`openContrib`**: defaults the my-money source to the pool's holding account when it's a real deposit account (so "add my own money" earmarks without an accidental transfer), else first deposit account.
- **Legacy migration**: `legacyHolding(f)` = real pool whose `poolAccountId` is a `pool`-type account. Such pools render an amber nudge banner ("move it into a real account") + a **migrate modal** (`migrateFor`/`migrateAccount`, `openMigrate`, `migrateHolding`) that runs `repointRealPoolAccount`, persists the swap, and deletes the old synthetic account via the new `removeAccountId`.
- **`persist`** gained a `removeAccountId?` param: optimistically drops the account locally and passes it to the API.
- Creation modal: the real-pool account label switched from `funding.fundMyShareFrom` → `funding.holdIn` ("Hold the cash in").

### `app/api/funding/route.ts`
- POST accepts **`removeAccountId`** and, after applying tx rows + `persistChangedAccounts` (keeping index alignment), `deleteAccount`s it and filters it out of `working`. Gate condition includes `removeAccountId`.

### `types/index.ts`
- Reworked the `Funding` REAL-pool doc + `poolAccountId` comment (chosen real account; legacy = auto-created `pool` account until migrated) and the `Account` `'pool'` type comment (now legacy — no new ones created).

### Locales (`en.json`, `vi.json`)
- Rewrote `funding.realHint`; added `funding.migrateTitle`, `migrateDesc`, `migrateHint`, `migrateButton`, `poolMigrated`. (`poolAccountName` is now unused but left in place.)

### Tests (`lib/__tests__/funding.test.ts`)
- Rewrote the real-pool contribution cases (my-money-already-there → null tx; funded-from-another-account → Transfer row; others → held 'Funding'). Updated the full cash-flow test to use a real savings holding account. Added a `repointRealPoolAccount` suite (re-points all legs onto the chosen account, empties + allows deleting the old account, held-for-others follows to the real account; no-op cases).

**Verification:** `tsc --noEmit` clean; full `vitest` **570 passing**; eslint on changed files shows only the two pre-existing notes (`load()` set-state-in-effect warning + `depositAccounts` useMemo compiler note), neither from this change.

---

## 2026-06-18 — Planning "Spent" total now includes rolled-over deficit (branch claude/cat-budget-discrepancy-gzuybd)

**Bug (user):** with Budget Rollover on, last month's overspend should count as part of THIS month's spending everywhere so all sections show the same numbers. Most budget views already did this — the per-category cards (Planning + Dashboard) show `usage = spent + rolledOverDeficit`, and the over-budget count, the nav badge (fixed in the prior commit), and the SpendingPaceWidget all use the same effective figure. The one straggler was the Planning page's **"SPENT" summary card** (`totalSpent`), which summed raw `spentForCategory` only — so it didn't equal the sum of the budget bars rendered right below it whenever anything rolled over.

**Fix:**
- `app/(app)/planning/page.tsx` — `totalSpent` now sums `calcEffectiveSpent(spentForCategory(cat), rolledOverDeficit(b))` across budgets (was raw spend). It now matches the per-category cards (each shows `usage`), the over-budget count, and the rollover-aware badge. The rose "over" color compares this effective total to `totalBudgeted`.

**Deliberately left unchanged (these are real cash figures, not budget usage — adding rollover would double-count money already spent last month):** Reports' yearly `totalSpent`, cash-flow / monthly expense totals, net worth. Rollover stays a per-budget "used side" concept only.

**Verification:** `tsc --noEmit` clean; full `vitest` suite **560 passing**.

---

## 2026-06-18 — Funding: virtual + real money pools (branch claude/funding-pool-options-u46a3k)

Added a second KIND of Funding pool alongside the existing virtual one: a **real money pool** where actual cash is put in up front and held in a dedicated `pool`-type account, with a live balance and an optional savings-goal target (a "group savings goal"). The request left the UI to me; I confirmed three product decisions with the user via AskUserQuestion: (1) cash lives in a **dedicated pool account**, (2) real pools support an **optional target + progress bar**, (3) my own contribution **moves real money** into the pool.

### Data model
- **`types/index.ts`** — `Account['type']` gains `'pool'` (a dedicated Funding holding bucket; an asset for net worth, but hidden from the Accounts page and from generic transaction/bill account pickers). `Funding` gains required `kind: 'virtual' | 'real'` plus real-only optionals `poolAccountId?`, `target?`, `contributions?: FundingContribution[]`. New `FundingContribution { id, participant, amount, isMe, account, date }` (one cash-in; `id` is the ledger transfer it created, `account` = my source for isMe / '' for others).
- **`lib/sheets.ts`** — `FUNDING_HEADER` extended to L–O: `kind`, `pool_account_id`, `target`, `contributions_json`. `getFundings` range `A2:K1000` → `A2:O1000`; parses r[11]=kind (legacy/blank ⇒ `'virtual'`), r[12]=poolAccountId, r[13]=target (blank ⇒ undefined), r[14]=contributions_json. `upsertFunding` appends the four new cells. (`deleteRowById`'s column arg is unused, left as `'K'`.)

### Cash-flow model (reuses the existing "funding held for others" net-worth machinery)
A real pool is created with a fresh `pool` account (balance 0). Contributions are real transfers INTO it:
- **my contribution** → `transfer` from my spendable account → pool, category **`'Transfer'`** (stays my money, NOT held-for-others, net worth unchanged — internal move).
- **others' contribution** → `transfer` (empty source) → pool, category **`'Funding'`** → counted by `calcFundingHeldByAccount` as held-for-others in the pool account, so net worth nets it out.
A **spend** is charged to the pool account via the existing `buildSpendTxs(poolAccountId, amount, myShare, …)`: my share = an `expense` from the pool (my consumption, net worth −myShare); the rest = a `transfer` OUT tagged `'Funding'` (draws held-for-others down, net worth neutral). Net result: pool account balance = `totalContributed − spent`; `held[pool]` = others' money still in the jar; `balance − held` = my money still in the jar. Real pools never use repayments (everyone already paid in).

### `lib/funding.ts` helpers (all pure, unit-tested)
`isRealPool(f)`; `buildPoolContributionTx(poolAccountId, amount, participant, isMe, fromAccount, desc, date)` → `{tx, contribution}` (branches category Transfer vs Funding as above); `participantsFromContributions(contributions)` rolls each person up to their total cash in (keeps `f.participants` usable by the shared card UI); `contributionsTotal(contributions)`; `poolProgress(totalContributed, target)` → funded fraction or null.

### API — `app/api/funding/route.ts`
- **POST** body gains `addAccount?: Account`. When present (and not already stored) the new pool account is appended to the working array BEFORE the contribution rows are applied, so they have somewhere to land; `persistChangedAccounts(accounts, working)` then writes it as a new row (diff-by-index: the appended index has no `before`, so it's always written — works even for a zero-contribution pool). The cash block now also runs when only `addAccount` is set.
- **DELETE** also reverses `contributions[].id` rows and then `deleteAccount(poolAccountId)` (handles both the "had cash rows" and "empty pool" paths). Imports `deleteAccount`.

### Funding page — `app/(app)/funding/page.tsx`
- New-pool modal: a **Virtual / Real** segmented toggle at the top (kind state). Real mode swaps labels — account selector becomes "Fund my share from" (deposit accounts only), adds an optional "Savings target" input, and the include-me/contribution labels switch to real-money wording. `createRealPool()` builds the `pool` account (named via `funding.poolAccountName`), one `buildPoolContributionTx` per participant, derives participants/total from the contributions, and persists with `addTxs` + `addAccount`; optimistically adds the pool account to local `accounts`.
- Pool card branches on `isRealPool(f)`: a "Real pool" badge (PiggyBank), the third figure tile reads "Balance" instead of "Remaining", and an optional **goal-progress bar** (`poolProgress`) renders when a target is set. The contributors section shows an **Add money** action + per-person **Add more** (instead of owes/record-payment); a **Contributions** collapsible (mirrors the paybacks list) lists each cash-in with edit/delete. The repayments section is virtual-only.
- New **Contribution modal** (add + edit) with an "is my own money" checkbox (shows the fund-from selector) or a name field for others. Handlers `openContrib`/`openEditContrib`/`recordContribution`/`deleteContribution` rebuild contributions → participants → total and persist add/remove tx ids. The **Spend modal** locks the charge account to the pool account for real pools (shown read-only) instead of a picker. `persist()` gained an optional `addAccount` param.

### Hiding `pool` accounts from the rest of the app
- **Accounts page** (`app/(app)/accounts/page.tsx`): added `pool` to `ACCOUNT_TYPE_CONFIG` (PiggyBank/emerald) and the two label Records (`typePool`/`groupPool`), but excluded it from the add-account **type Select** (`Object.entries(...).filter(value !== 'pool')`) and from the grouped listing (`if (a.type !== 'pool')`). Pool accounts still flow through the net-worth/assets loop (which already nets out `fundingHeld` per account), so a real pool's my-portion counts toward net worth while the others-portion does not.
- Generic "all accounts" pickers now filter `a.type !== 'pool'` so the managed pool account can't be mis-posted to: QuickAddTransaction (from/to), transactions page (form account/toAccount, loan into-account ×3, split pay-from), bills page (pay-from ×2, payback into-account), accounts loan payment-from. The read-only transaction *filter* list was intentionally left untouched (filtering by a pool account is useful).

### Locales (`locales/en.json`, `locales/vi.json`)
Added `accounts.typePool`/`groupPool`; updated `funding.subtitle`; added ~26 `funding.*` keys (virtualPool, realPool, realBadge, realHint, fundMyShareFrom, targetOptional, includeMeReal, myContributionReal, balance, goalProgress, goalOf, addContribution, addMore, paidIn, yourMoneyIn, contributionsTitle, fromAccount, cashHandedIn, editContribution, contributionHint, contributionIsMe, whoContributed, contributionAdded, contributionUpdated, contributionDeleted, confirmDeleteContribution, poolAccountName). vi mirrors en.

### Tests / verification
`lib/__tests__/funding.test.ts` gains real-pool coverage: contribution building (my Transfer vs others' Funding + held), `participantsFromContributions`/`contributionsTotal` (incl. top-ups), `poolProgress`, `isRealPool`, and a full cash-flow scenario asserting pool balance, `calcFundingHeldByAccount`, and the my-portion = balance − held identity. Existing `makePool` helpers (funding + transactions-route tests) updated with `kind: 'virtual'`. `tsc --noEmit` clean; `eslint` 0 errors (only the pre-existing load-effect warnings); `vitest` **567 passing**.

---

## 2026-06-17 — Over-budget nav badge now matches the Planning card (branch claude/cat-budget-discrepancy-gzuybd)

**Bug (user):** the Planning page's "OVER BUDGET" card showed **2 cats** while the Plan nav-item badge showed **1**. The two counts disagreed because they used different rules: the Planning card (`app/(app)/planning/page.tsx:317`) and Dashboard (`app/(app)/dashboard/page.tsx:254`) count a category over budget when `spent + rolledOverDeficit > cap` (rollover-aware), but the badge's `calcOverBudget` only compared raw `spent > cap`, ignoring Budget Rollover. With rollover on, a category pushed over solely by last month's carried-over overspend counted in Planning but not in the badge.

**Fix — make `calcOverBudget` rollover-aware so all three views agree:**
- `lib/calculations.ts` — `calcOverBudget` gained an optional 4th param `rolloverEnabled = false`. When true it adds each category's `calcRolloverDeficit(cap, prevMonthSpend)` to this month's spend via `calcEffectiveSpent` before comparing to the cap — mirroring the Planning/Dashboard logic exactly. Also normalized the cap via `normalizeMonthlyBudget` (was an inline duplicate). Added private helper `prevMonthKeyOf(monthKey)`. Default `false` keeps the signature backward-compatible (existing callers/tests unaffected).
- `lib/sheets.ts` — `batchGetBadgesData` now also reads `SETTINGS_RANGE` (5th range) and returns `settings: TaxSettings` (parsed via `parseSettingsRows`), so the badge endpoint knows whether rollover is on without an extra Sheets round trip.
- `app/api/badges/route.ts` — destructures `settings` and passes `settings.budgetRollover` to `calcOverBudget`.

**Tests:** added 5 cases to the `calcOverBudget` suite in `lib/__tests__/calculations.test.ts` covering rollover off (no carry), rollover on (deficit carries over / underspend carries nothing), and the exact 1-vs-2 mismatch scenario from the bug report.

**Verification:** `tsc --noEmit` clean; `vitest` calculations + sheets-parse suites **351 passing**.

---

## 2026-06-17 — Budget "% of spend" chip now includes rolled-over deficit (branch claude/progress-bar-rollover-display-qudeeu)

**Bug (user):** with Budget Rollover on, a category card shows its amount/bar *with* the rolled-over overspend included (e.g. `$150 / $100`), but the small "% of spend" chip beside the category name was computed from this month's real spend only (`$100`), so the percentage "did not count up the roll-over amount, just the current expenses." The progress-bar fill %, the SpendingPaceWidget %, and all amounts were already correct — only this share chip was inconsistent.

**Fix — make the chip's numerator AND denominator effective usage (spend + rollover):**
- `app/(app)/planning/page.tsx` — added derived `totalRolledOver` (sum of every budget's `rolledOverDeficit()`) and `totalUsage = totalMonthSpend + totalRolledOver`. The per-category `categoryPct` now uses `usage / totalUsage` (was `spent / totalMonthSpend`) and its guard switched `spent > 0` → `usage > 0` so a category whose usage is entirely carried-over still shows a share.
- `app/(app)/dashboard/page.tsx` — `totalMonthSpend` (passed to `BudgetBars` as `totalSpend`, only used for that chip) now adds `budgetData.reduce(b => b.rolledOver)` on top of the summed `categorySpend`.
- `app/(app)/dashboard/DashboardCharts.tsx` `BudgetBars` — the chip now divides `usage` (already `b.spent + rolledOver`) by `totalSpend`; guard switched `b.spent > 0` → `usage > 0`.

Denominator includes the rollover too so shares stay meaningful (a single category can't spuriously exceed 100% of "spend"). The budget cap/bar-% model is unchanged.

**Verification:** `tsc --noEmit` clean; `vitest` calculations suite **342 passing**; `eslint` 0 errors (only the pre-existing load-effect setState warning).

---

## 2026-06-17 — Funding pools: auto-archive on full settle-up + manual archive/reopen, and collapsible spend/payback history (branch claude/funding-archive-payment-history-il91t4)

User feedback: "will Funding automatically turn to archive when I receive all the payment from people? If yes that's fine, otherwise add that option plus a manual archive. Also the payment history from a pool should be cleaner instead of showing all transactions at once."

Answer to the question: it did NOT auto-archive. The `closed` flag already existed on `Funding` (persisted in `sheets.ts`, read at `r[9]`), but nothing ever set it — its only effect was hiding the "Spend" button (`!f.closed`). There was no auto-archive and no manual control. Added both, plus collapsed the history lists.

### `lib/funding.ts`
- New pure helper `isFullySettled(f)`: true only when at least one NON-me participant actually pledged (`contributed > 0`) AND `totalOwed(f) === 0`. The first clause is the guard that keeps a solo "me-only" pool (which owes nothing from the start) from auto-archiving — auto-archive is meant for the moment the group finishes paying you back.

### `app/(app)/funding/page.tsx`
- **Auto-archive:** `recordPayment` now builds the updated pool, then `justSettled = !base.closed && isFullySettled(base)`; if so it sets `closed: true` and shows the `funding.poolSettledArchived` toast instead of the normal recorded/updated toast. Only fires on the transition (skips if already closed); manual controls below override it. Editing/deleting a payback does NOT auto-reopen — that's left to the manual button so the state is predictable.
- **Manual archive/reopen:** new `setArchived(f, closed)` flips only the `closed` flag (no cash rows move) via the existing `persist(updated, [], [], key)` path; toasts `funding.poolArchived` / `funding.poolReopened`. Surfaced as a ghost icon button (lucide `Archive` / `ArchiveRestore`) in each card's top-right action group, next to Spend and Delete.
- **Card rendering extracted** into a `renderPool(f)` closure (was an inline `fundings.map`) so active and archived pools share one renderer. Closed pools render at `opacity-75` with an "Archived" pill (Archive icon) beside the description.
- **Archived section:** pools split into `activePools` / `archivedPools`. Active ones render first; archived ones live under a collapsible toggle ("Archived (n)") at the bottom, closed by default, using the shared `Collapsible` component. (Empty-state still keyed on `fundings.length === 0`, so an all-archived account shows only the archived section, not the empty card.)
- **Cleaner history:** the Spends and Paybacks lists are now each a collapsible section (default collapsed). The header became a button showing the section title + a summary `funding.itemsTotal` ("{n} · {amount}" — spend count & `f.spent`, payback count & `totalRepaid`) with a rotating chevron; rows live inside `<Collapsible>`. Per-pool open state tracked in `openSpends` / `openPays` Sets via a `toggle()` helper; archived-section open state in `showArchived`. Imported `totalRepaid`, `isFullySettled`, `Collapsible`, and icons `Archive`/`ArchiveRestore`/`ChevronDown`.

### Locales (`locales/en.json`, `locales/vi.json`)
- Added `funding.itemsTotal` ("{n} · {amount}"), `archive`, `reopen`, `archivedBadge`, `archivedSection` ("Archived ({n})"), `poolArchived`, `poolReopened`, `poolSettledArchived` ("Everyone's settled up — pool archived"), with Vietnamese equivalents.

### Tests
- `lib/__tests__/funding.test.ts`: new `isFullySettled` suite — false while anyone still owes (partial payback), true once every other participant is paid in full, and false for a solo me-only pool (nothing to settle).
- Full suite green (553 tests); `tsc --noEmit` clean; eslint clean on the changed files (the one remaining warning, `set-state-in-effect` on the pre-existing `useEffect(() => { load(); })`, is not from this change).

---

## 2026-06-17 — Quick-Add payment safeguard now covers credit cards too, not just deposit accounts (branch claude/quick-add-payment-safety-0dfoj5)

Follow-up to the prediction-alert change below. The Quick-Add inline safeguard only checked *spendable* deposit accounts (it gated on `isSpendableAccount`), so charging a purchase to a credit card never warned even when it would push the card past its limit — the dashboard prediction alert covered cards but the form didn't. Per the user ("the payment-safety warning should work for all existing accounts … regardless which way to input"), extended the safeguard to every assessable account so the warning fires the same way however a spend is entered.

### `lib/calculations.ts`
- `evaluatePaymentSafety` now branches on `account.type === 'credit'`, mirroring `assessAccountOverdraft`'s credit model. Credit path: `balanceAfterPayment = balance + amount` (the charge grows the debt), `projectedBalance = balanceAfter + upcomingTotal` (projected debt owed), `threshold = creditLimit`, `shortfall = max(0, projectedDebt − limit)`, and a new `status: 'overLimit'` when the charge + upcoming charges run past a set limit. Limit-less cards never warn (no ceiling). Deposit path is unchanged.
- `PaymentSafety` gained a `kind: 'deposit' | 'credit'` discriminator, an optional `availableCredit` (credit only = `creditLimit − balance`), and the `'overLimit'` status. Field doc-comments now branch by `kind`.
- Exported `isOverdraftAssessable` (was private) so the form can reuse the exact filter the prediction alert uses (`isSpendableAccount(a) || credit-with-limit`).

### `app/(app)/dashboard/QuickAddTransaction.tsx`
- Swapped the `isSpendableAccount` gate for `isOverdraftAssessable`, so credit cards with a limit are evaluated alongside deposit accounts (loan/investment and limit-less cards still skipped — no meaningful line).
- The inline warning now renders credit-card messaging: a `severe` flag (overdraft **or** over-limit) drives the red styling, the title picks `safeguardOverLimitTitle` for cards, and the detail uses `safeguardCreditDetail` / `safeguardCreditDetailWithBills` (projected debt vs limit) for `kind === 'credit'`, keeping the deposit projected-balance / buffer copy for the rest.

### Locales (`locales/en.json`, `locales/vi.json`)
- Added `quickAdd.safeguardOverLimitTitle`, `quickAdd.safeguardCreditDetail`, and `quickAdd.safeguardCreditDetailWithBills` (+ Vietnamese equivalents).

### Tests
- `lib/__tests__/calculations.test.ts`: added credit-card `evaluatePaymentSafety` cases (over-limit flagged with correct shortfall/availableCredit, within-limit clear, limit-less card never warns) and asserted `kind` on the existing deposit case.
- Full suite green (553 tests); `tsc --noEmit` and `eslint` clean (no new warnings).

---

## 2026-06-17 — "Won't cover upcoming bills" alert now spans credit cards, not just deposit accounts (branch claude/payment-alert-all-accounts-rid066)

The upcoming-bills overdraft prediction only assessed *spendable* accounts (checking/savings/cash via `isSpendableAccount`), so a bill assigned to a credit card never produced a "won't have enough" alert. A bill's pay-from `account` can be any account type, so this missed cards that real bills are charged to. Extended the alert to credit cards using an available-credit model (per user decision: credit cards = check available credit; loan/investment stay excluded).

### `lib/calculations.ts`
- `AccountOverdraftRisk` gained a `kind: 'deposit' | 'credit'` discriminator and an optional `availableCredit` field (credit cards only = `creditLimit − balance`). Field meanings now branch by `kind`:
  - deposit: `projectedBalance = balance − upcomingTotal`, `threshold = minBalance buffer`, `shortfall = cash to add`, triggers as before.
  - credit: `projectedBalance = balance + upcomingTotal` (projected debt), `threshold = creditLimit`, `shortfall = amount the charges run past the limit`, `belowThreshold`/`willOverdraft` both = "charges push debt over the limit".
- `assessAccountOverdraft` branches on `account.type === 'credit'`. Credit only warns when there are actual upcoming charges (`upcomingTotal > 0`) and a limit is set — an already-over-limit card with nothing due stays quiet (utilization is a separate nudge).
- New private `isOverdraftAssessable(account)` = `isSpendableAccount(a) || (credit with creditLimit > 0)`. `detectOverdraftRisks` now filters on it instead of `isSpendableAccount`, so cards with a limit join the sorted-by-shortfall list; limit-less cards and loan/investment are still skipped. `isSpendableAccount` itself is unchanged (still used by Quick-Add).

### `lib/notifications.ts`
- The overdraft loop handles `risk.kind === 'credit'` first: critical severity, title `notifications.creditLimitTitle`, body `creditLimitBody` (available credit − bills · over limit), deep-links to `/credit` (deposit risks still link to `/accounts`). Stable id stays `overdraft:<accountId>`.

### Locales (`locales/en.json`, `locales/vi.json`)
- Added `notifications.creditLimitTitle` ("{name} won't cover upcoming bills") and `creditLimitBody` ("{available} of available credit − {bills} in bills · {over} over your limit"), plus Vietnamese equivalents.

### Tests
- `lib/__tests__/calculations.test.ts`: added credit-card cases to `assessAccountOverdraft` (over-limit flagged, fits under limit clear, no-charges stays quiet) and a `detectOverdraftRisks` case proving limit-set cards are included and sorted by shortfall while limit-less cards are skipped.
- `lib/__tests__/notifications.test.ts`: added a credit-card "would run past its limit" alert assertion (`creditLimitTitle`, `/credit`) and a no-upcoming-bills no-alert case.
- Full suite green (550 tests); `tsc --noEmit` clean.

---

## 2026-06-17 — Transaction filter redesign: centered popup + filter by card used (branch claude/transaction-filter-redesign-j04v5c)

Reworked how the Transactions filter opens and added a new "card used" (account) filter. The filter *values and UI styling* were kept as-is per request — only the container presentation changed (bottom sheet → centered modal) and a new account section + state were added.

### Centered popup instead of bottom sheet (`app/(app)/transactions/page.tsx`)
The filter previously slid up from the bottom as a sheet (`fixed bottom-[72px] left-0 right-0 … rounded-t-3xl`, drag-handle, "Done" link, z-40/z-50). Replaced with a centered dialog so it "appears in the middle of the screen":
- Backdrop: `fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-[200]` (raised to `z-[200]` to clear the sticky header z-40 and bottom nav, matching the shared `Modal` component's stacking).
- Panel: wrapped in a `fixed inset-0 z-[200] flex items-center justify-center p-4 pointer-events-none` container (with safe-area top/bottom padding); the panel itself is `pointer-events-auto w-full max-w-md … rounded-3xl … max-h-[85vh] overflow-y-auto`, entering with an `opacity/scale/y` spring (was a `y:'100%'` slide).
- Header now matches the `Modal` look: title + a round `X` close button (replaced the drag handle + "Done" text link). `onClick` stopPropagation on the panel; backdrop click still closes.

### New "Card Used" filter (filter by account)
- State: `accountFilters: string[]` (empty = all cards), plus `toggleAccount(id)`.
- `filtered` useMemo: added `matchAccount` — `accountFilters.length === 0 || accountFilters.includes(tx.account) || (tx.toAccount && accountFilters.includes(tx.toAccount))`. Matching *either* leg means transfers between cards surface under both. Added `accountFilters` to the memo deps.
- `filterKey` (paging reset) and `activeFilterCount` now include `accountFilters`.
- New "Card Used" section in the popup (between Type and Category), shown only when `accounts.length > 0`: one toggle button per account labelled `name ••last4` (last4 omitted when absent), with a per-section "Clear (n)" link — same pill styling as the category buttons.
- Active-filter chip row gained account chips (`accountName(id)` label, tap to remove). All three "clear" affordances now also reset `accountFilters`: the chip-row clear-all, the empty-state "Clear Filters" button, and the popup's bottom clear button.

### Locales (`locales/en.json`, `locales/vi.json`)
Added `transactions.cardUsed` (section label) — en "Card", vi "Thẻ".

### Verification
`tsc --noEmit` clean (no errors in transactions/page.tsx or elsewhere).

---

## 2026-06-17 — Compact, searchable "Card" filter (branch claude/transaction-filter-tags-28km5g)

The Transactions filter popup rendered every account as a flat flex-wrap of chips under "Card used". That grows unbounded and gets unwieldy as more cards are added, so the section is now searchable + height-capped once the card count is large.

### `app/(app)/transactions/page.tsx`
- New state `cardFilterQuery` (type-to-filter the card picker; empty = show all). Reset to '' whenever the filter popup is opened (the filter button's onClick).
- New `CARD_SEARCH_THRESHOLD = 6` and a `visibleCards` useMemo: filters accounts by name/last4 against the query, then **sorts selected cards first** so an active selection is never hidden by a query. Deps `[accounts, cardFilterQuery, accountFilters]`.
- Card section UI: when `accounts.length > CARD_SEARCH_THRESHOLD`, a small search input (reusing the `Search` icon + an `X` clear button) appears above the chips, and the chip container becomes `max-h-36 overflow-y-auto overscroll-contain`. Below the threshold it renders exactly as before (no search, no scroll cap). Chips now map over `visibleCards` instead of `accounts`; an empty result shows a `noCardsMatch` placeholder. Selection/toggle, styling, and the "Clear (n)" link are unchanged.

### Locales (`locales/en.json`, `locales/vi.json`)
Added `transactions.searchCards` (en "Search cards…", vi "Tìm thẻ…") and `transactions.noCardsMatch` (en "No cards match", vi "Không có thẻ phù hợp"). vi mirrors en's shape.

### Verification
`tsc --noEmit` clean; `eslint` 0 errors (only the pre-existing documented warnings); `vitest` 550 passing.

---

## 2026-06-17 — Filter sheet high-fidelity redesign: TYPE segmented control, grouped accounts, staged Apply (branch claude/transaction-filter-ui-design-e1tv2l)

Redesigned the Transactions filter dialog into a high-fidelity mobile sheet matching a provided spec (fixed header → scrollable sections → sticky action footer). Two product decisions were mine (the request left them to me): account grouping is **by account type** (no fictional "custom ledger" data), and the footer uses a **true staged Apply** (drafts commit only on tap), departing from the previous live-apply model.

### Staged ("draft") filter lifecycle (`app/(app)/transactions/page.tsx`)
The old popup mutated `filter`/`categoryFilters`/`accountFilters` live. The redesign defers changes:
- New state: `draftFilter`, `draftCategoryFilters`, `draftAccountFilters` (seeded from the committed values when the sheet opens) and `showAllCustomAccounts` (the "+ View All" expander).
- `openFilterSheet()` seeds the drafts from committed state, resets `cardFilterQuery`/`showAllCustomAccounts`, opens the sheet. The header Filter button now calls this (was an inline `setCardFilterQuery('')` + `setFilterSheetOpen(true)`).
- `applyFilters()` commits drafts → committed state and closes. Because `filterKey` (line ~1637) is derived from committed state, the existing `filterKey !== prevFilterKey` check auto-resets `visibleCount` to `PAGE_SIZE` — no manual paging reset needed.
- `clearAllDraft()` resets drafts to `all`/`[]`/`[]` (does not close; disabled when `draftFilterCount === 0`).
- `toggleDraftCategory` / `toggleDraftAccount` mirror the committed `toggleCategory`/`toggleAccount`, which are **kept** because the page-header active-filter chips still remove a *live* filter on tap.
- `draftFilterCount = (draftFilter !== 'all') + draftCategoryFilters.length + draftAccountFilters.length` — shown in the Apply button label.

### Account grouping by type (replaces flat "Card used" list)
- Removed `CARD_SEARCH_THRESHOLD` and the `visibleCards` memo.
- `PAYMENT_TYPES = ['checking','credit','cash']`. `paymentMethodAccounts` = accounts of those types; `customLedgerAccounts` = the rest (savings/investment/loan). Both filter by `cardFilterQuery` (name/last4) via `matchAccount`, and pin draft-selected cards first via `sortBySelected`. `CUSTOM_COLLAPSE = 5` caps the Custom Accounts row until "+ View All" (search overrides the collapse).

### Dynamic category section
Derived in render: `showDraftExpenseCats` (all|expense), `showDraftIncomeCats` (all|income), `showDraftCategories` (hidden for `transfer` — transfers aren't user-categorized). Chips render expense then income lists (archived appended, dashed border + Archive icon, kept filterable). **Update (2026-06-18):** expense and income are now rendered as two separate `<div>` groups inside the `<section className="space-y-5">`, each with its own uppercase sub-heading (`transactions.expenseCategories` / `transactions.incomeCategories`) — previously both lists shared one combined `draftCategoryHeading` ("Categories" when `all`), which mixed the two and made them hard to scan. Removed the now-unused `draftCategoryHeading` derived var; the `allCategories` locale key is left in place but no longer referenced.

### Sheet UI (replaced the centered `max-w-md` popup, lines ~2449+)
- Container: `flex items-end sm:items-center` → bottom sheet on mobile, centered card on ≥sm. Panel is `flex flex-col … max-h-[92vh] overflow-hidden` with three regions: **fixed header** (`Filters` title + round X, `border-b`), **`flex-1 overflow-y-auto` body** (`space-y-7`), **sticky footer** (`border-t`, safe-area bottom padding) holding a low-emphasis text **Clear All** (left) + a full-width primary `Button` **Apply Filters** (right). Background `#F9FAFB` per spec (dark: `slate-900`).
- **TYPE**: full-width segmented control — `flex p-1 rounded-2xl bg-slate-200/60`, four `flex-1 h-10` segments; selected = `bg-slate-900 text-white shadow-sm` (dark navy), unselected = muted text only. Drives `draftFilter`.
- **ACCOUNTS**: full-width search input (`Search accounts or custom ledgers…`, magnifier icon, X clear), then **Payment Methods** and **Custom Accounts** sub-headings, each a wrap of pill chips (`rounded-full`, selected = `bg-indigo-600 text-white`). Custom row ends in a `+ View All` chip when collapsed.
- **CATEGORIES**: dynamic heading + grid of `rounded-full` chips with light border + transparent bg when unselected, solid `bg-slate-700 text-white` (slate blue) when selected — per spec.
- `aria-modal`/`role="dialog"`/`aria-label` on the panel; `aria-pressed` on every toggle; `aria-label` on icon-only buttons.

### Locales (`locales/en.json`, `locales/vi.json`)
Added `common.clear`; and under `transactions`: `accountsSection`, `paymentMethods`, `customAccounts`, `searchAccounts`, `viewAll`, `applyFilters`, `clearAll`, `expenseCategories`, `incomeCategories`, `allCategories`, `noAccounts`. vi mirrors en's shape with Vietnamese strings.

### Verification
`tsc --noEmit` clean; `eslint` **0 errors** (only the 3 pre-existing documented warnings: load-effect setState ×2, line-754 ternary expression); `vitest` **556 passing**; `next build` succeeds.

---

## 2026-06-11 — Notification panel positioning · overdraft banners removed · clearer overdraft wording (branch claude/notification-overdraft-fixes-3784)

Follow-up to the notification center. Three fixes from feedback (screenshot showed the dropdown clipping off the left edge with "otifications", and a confusing "−$178 on hand − $0 in bills = −$178 projected" overdraft message).

### Notification dropdown positioning (`components/NotificationBell.tsx`)
The panel was `absolute right-0` anchored to the bell, so on mobile it overflowed the left viewport edge and on desktop (bell near the sidebar's right edge) it would too. Split positioning onto a wrapper `<div>` so framer-motion's transform animation no longer fights the centering:
- Mobile: `fixed left-1/2 -translate-x-1/2 top-[76px]` — horizontally centered under the header, `w-[92vw] max-w-[380px]`, never clips.
- Desktop (`md:`): `absolute left-0 top-full mt-2` — anchored to the bell, opening down-and-right (stays on-screen since the bell sits at the sidebar's right edge).
- The inner `motion.div` keeps the opacity/scale/y animation (no x-translate, so no conflict). `panelRef` moved to the wrapper (click-outside still works).

### Overdraft banners removed (now only in the notification center)
Per request — the bell already carries overdraft warnings, so the standalone banners are redundant:
- `app/(app)/dashboard/page.tsx`: removed the rose overdraft card; dropped the `overdraftRisks`/`detectOverdraftRisks` computation + import (`Wallet` stays — used by the hero KPI icon).
- `app/(app)/bills/page.tsx`: removed the overdraft banner; dropped the `overdraftRisks` memo + `detectOverdraftRisks` import (`Banknote` stays — used elsewhere).
- Removed now-orphaned locale keys `dashboard.overdraft*` and `bills.overdraft*` (en + vi). `detectOverdraftRisks` itself is unchanged — still used by `lib/notifications.ts` and the Quick-Add inline payment-safety warning (a different surface, kept).

### Clearer overdraft wording / math (`lib/notifications.ts` + locales)
The confusing message came from an already-negative balance (−$178) with $0 bills being phrased as a projection. Split into three plain-language cases keyed on the account's *current* balance vs the bills drawn from it (the bills figure is the sum of YOUR share of active bills whose pay-from account is this account):
- **already overdrawn** (`currentBalance < 0`): title `notifications.overdrawnTitle` ("{name} is overdrawn"); body `overdrawnBody` ("Balance is {balance} — add {short} to get back to $0") when no bills, or `overdrawnBodyBills` when bills also loom. severity critical.
- **will overdraft** (positive now, projected < 0): `overdraftWillTitle` / `overdraftWillBody` ("{balance} on hand − {bills} in bills = {projected} projected"). critical.
- **below buffer** (stays ≥ 0 but under the user's buffer): `overdraftBufferTitle` / `overdraftBufferBody`. warning.
- Replaced the old `notifications.overdraftTitle/overdraftNegativeBody/overdraftBufferBody` keys with the seven above (en + vi).

### Tests (`lib/__tests__/notifications.test.ts`)
- Updated the will-overdraft case to assert the new `overdraftWillTitle` wording.
- Added an already-overdrawn case (the −$178/$0-bills screenshot scenario) asserting `overdrawnTitle` + `overdrawnBody` (not the bills variant) and that the shortfall reads "$178.00".

**Verification:** `tsc --noEmit` clean; `vitest` 537 passing; `eslint` 0 errors (pre-existing warnings only); `next build` compiled.

---

## 2026-06-11 — Funding excluded from net worth · notification center · overdraft i18n fix (branch claude/funding-tracking-notifications-9pliij)

Three related enhancements from a single request (screenshot showed the overdraft card rendering raw `dashboard.overdraft*` keys).

### 1. Overdraft warning i18n bug (the image error)
The dashboard overdraft card calls `t('dashboard.overdraft*')` but the five keys (`overdraftTitle`, `overdraftSubtitle`, `overdraftAccountNegative`, `overdraftAccountBuffer`, `overdraftShort`) had been placed under the **`charts`** section instead of **`dashboard`**, so they fell through `t()` and showed the literal key path. Moved all five from `charts` → `dashboard` in `locales/en.json` and `locales/vi.json` (the `charts` copies were orphaned — referenced nowhere). The Bills page's separate `bills.overdraft*` keys were already correct and untouched.

### 2. Funding is not the user's asset (exclude held money from net worth)
A Funding pool parks OTHER people's cash in a real account, which inflated account balances and therefore net worth. Per decision, only the **others' unspent** money is netted out (the user's own contribution stays theirs; their own spend stays an expense — pools now affect money flow only, never wealth).
- `lib/calculations.ts` (new "Funding pools held for others" section): `calcFundingHeldByAccount(transactions)` → `{ accountId: heldAmount }`, computed purely from the ledger: Funding-category `transfer` rows INTO an account (toAccount set = others' cash in) minus Funding `transfer` rows OUT (toAccount empty = others' share spent). The user's own contribution creates no row and their spend is an `expense`, so neither is counted. Per-account result floored at 0 (a stray edit can never *boost* net worth). `calcFundingHeld(transactions)` sums it.
- `app/(app)/dashboard/page.tsx`: subtracts `fundingHeld` from `traditionalNetWorth`, `liquidNetWorth`, `totalAssets`, and per-account from `totalSaved` (savings). Hero net-worth card annotation now appends `dashboard.fundingExcluded` ("Excl. {amount} held for others (funding)") when any is held, joined with the existing loans-excluded note via " · ".
- `app/(app)/accounts/page.tsx`: now also loads `transactions` (via `ensureResources(['accounts','transactions'])`, peeked from cache) and nets `calcFundingHeldByAccount` out of the page's own net-worth/total-assets `useMemo`, so the Accounts summary matches the dashboard.
- New locale `dashboard.fundingExcluded` (en/vi).

### 3. Notification center (bell, top-right)
A bell beside the theme toggle in both the desktop `Sidebar` header and the `MobileHeader`. Aggregates every existing warning into one place; items can be marked read or dismissed; an unread count shows on the bell AND on the installed-PWA app icon (Badging API).
- `lib/notifications.ts` (new): `NotificationItem` ({ id, type, severity, title, body, href }) + `buildNotifications(data, ctx)`. Sources: account overdraft risks (`detectOverdraftRisks`), overdue bills (per bill), over-budget categories (per budget), credit cards over 30% (`buildCreditReport`), and the worst stale-savings account (≥45 days, mirrors the dashboard). Each item has a STABLE id (`overdraft:<acctId>`, `bill:<id>`, `budget:<id>`, `credit:<acctId>`, `savings:<acctId>`) so read/dismiss state survives reloads and a resolved warning's id simply stops being produced. Text is localized server-side via an injected `tr`/`fmt`.
- `app/api/notifications/route.ts` (new): auth-guarded GET; reads the cookie `nf_lang`; reuses `batchGetBadgesData` (same four sheets as `/api/badges`) cached under `badgesData:<id>` (60s) so the bell adds no extra Sheets round trip; returns `{ notifications }` localized.
- `components/NotificationBell.tsx` (new, client): sessionStorage-throttled fetch (`nf_notifications_cache_v1`, 2min) like `useBadges`; read/dismissed id sets persisted in **localStorage** (`nf_notif_read` / `nf_notif_deleted`) — device-local by design since these are ephemeral derived warnings. Prunes persisted ids no longer present. Dropdown panel (framer-motion, click-outside close) lists items with per-item mark-read (check) / dismiss (x) plus header "Mark all read" / "Clear all". Drives the PWA app-icon badge via `navigator.setAppBadge(unread)` / `clearAppBadge()`. A `nf-notif-change` window event + `storage` listener keep the mobile + desktop bell instances in sync.
- `components/Sidebar.tsx`: imports + renders `<NotificationBell />` before `ThemeToggle` in both the desktop sidebar logo row and `MobileHeader`.
- New locale section `notifications.*` (en/vi): panel chrome (`title`, `empty`, `emptyHint`, `markAllRead`, `clearAll`, `markRead`, `delete`) + content templates for all five notification types.

### Tests
- `lib/__tests__/funding.test.ts`: 5 new cases for `calcFundingHeld`/`calcFundingHeldByAccount` (contribution held, spend draws others' portion down, unspent remainder kept, non-Funding transfers ignored + floored at 0, per-account independence) — exercised through the real `buildContributionTx`/`buildSpendTxs`.
- `lib/__tests__/notifications.test.ts` (new): 8 cases covering each source, skipping of future/inactive bills, severity, hrefs, and stable-id reproducibility.

**Verification:** `tsc --noEmit` clean; `vitest` 536 passing (was 524, +12); `eslint` 0 errors (pre-existing warnings only); `next build` compiled (`/api/notifications` registered).

---

## 2026-06-11 — Payment overdraft / low-balance safeguard (branch claude/payment-overdraft-safeguard-tmydjc)

Added a per-account safeguard that warns before a payment (or the bills already scheduled) drains a spendable account negative or below a buffer the user chooses. Example: Checking holds $100, $60 of bills are due → $40 projected; if you set a $60 "keep ready" buffer, you're already short. Surfaced in three places per request: a dashboard alert card, the Bills page, and a live warning inside the Quick-Add form before saving.

### `types/index.ts`
- New optional `Account.minBalance` — the low-balance buffer for spendable deposit accounts (checking/savings/cash). Absent/0 = guard only against a real overdraft (projected below zero).

### `lib/calculations.ts` (new "Overdraft / Low-Balance Safeguard" section)
- `OVERDRAFT_HORIZON_DAYS = 30`, `isSpendableAccount(account)` (checking/savings/cash only).
- `accountUpcomingBills(accountId, bills, today?, horizonDays?)` → active bills drawn from the account due on/before the horizon (overdue included — still owed), each carrying YOUR share after splits, soonest-due first. Bills others fully cover are skipped.
- `assessAccountOverdraft(account, bills, …)` → `AccountOverdraftRisk` with `projectedBalance = balance − upcomingTotal`, `threshold` (minBalance, floored at 0), `shortfall`, `belowThreshold`, `willOverdraft`.
- `detectOverdraftRisks(accounts, bills, …)` → only guarded accounts breaching their buffer, worst shortfall first (empty = all clear).
- `evaluatePaymentSafety({ account, amount, bills, … })` → `PaymentSafety` with `status` `'ok' | 'belowBuffer' | 'overdraft'` for a prospective payment leaving the account (used by Quick-Add).

### `lib/sheets.ts`
- Accounts gain column **P** = `min_balance`. Updated both `rowToAccount` parsers (index 15, blank→undefined), `upsertAccount` append (+ `deleteRowById` range `O`→`P`), and bumped the four `Accounts!A2:O200` ranges to `:P200`.

### `lib/auth.ts`
- Provisioning header for Accounts brought fully in sync (was stopping at `apr`): now `…, monthly_payment, term_months, payment_account_id, min_balance`.

### `app/(app)/accounts/page.tsx`
- Form gains a `minBalance` field shown only for checking/savings/cash (`SPENDABLE_ACCOUNT_TYPES`), persisted via handleSave (cleared off non-spendable types). Account rows show a `Keep {amount}` badge when a buffer is set.

### `app/(app)/dashboard/page.tsx`
- Computes `detectOverdraftRisks(accounts, bills, now)`; renders a rose alert card (after the Health Banner) listing each at-risk account with current balance, upcoming bills, projected balance and shortfall.

### `app/(app)/dashboard/QuickAddTransaction.tsx`
- Now accepts an optional `bills` prop and lazily fetches `/api/bills` when the modal opens (mirrors the existing accounts lazy-fetch — the nav-mounted instances get no props). For an expense or the FROM side of a transfer leaving a spendable account, computes `evaluatePaymentSafety` and shows an amber (below-buffer) / rose (overdraft) warning banner before save.

### `app/(app)/bills/page.tsx`
- Computes `detectOverdraftRisks(accounts, bills)` (memoized) and renders a rose banner under the overdue-bills banner listing accounts that can't cover the bills drawn from them.

### Locales (`locales/en.json`, `locales/vi.json`)
- `accounts.minBalance` / `minBalanceHint` / `minBalanceBadge`; `dashboard.overdraft*`; `quickAdd.safeguard*`; `bills.overdraft*`.

### Tests (`lib/__tests__/calculations.test.ts`)
- New `overdraft safeguard` describe block (isSpendableAccount, accountUpcomingBills incl. horizon/split/overdue, assessAccountOverdraft, detectOverdraftRisks ordering/filtering, evaluatePaymentSafety statuses).

### Verification
`tsc --noEmit` clean · full vitest suite 487 passed (17 files) · eslint 0 errors on touched files (only pre-existing set-state-in-effect warnings, matching the prop-sync pattern already in the file).

---

## 2026-06-11 — Loans & Splits ↔ transactions sync: server-side reconciliation + UI gap fixes (branch claude/funding-transaction-sync-c7c99t)

Follow-up to the Funding sync below, after a full audit of every record type that links transactions. Audit verdicts: Accounts (balances), Bills, Budgets, Goals, net-worth history, contacts, settings — all derive from the ledger or hold no tx-derived cache → already correct. Loans and Splits cached `principal`/`amount`, `repaidAmount`, `settled` (+ linked tx ids) and were protected only client-side (transactions page `managedTxIds` locks + `syncOwnerAmount`); no server backstop existed, so a mid-flight client failure or any non-UI API call could desync them. Paychecks: deposit row deletion leaves the payroll log entry — deliberately NOT auto-cascaded, since a paycheck without a deposit tx is a valid designed state (logged without a deposit account).

### `lib/loans.ts` (new) — pure loan reconciliation helpers
- `syncLoanTxAmount(l, original, updated)` → corrected `Loan` or `null`. Principal row (`principalTxId`): `principal = updated.amount`. Payback row (∈ `repaymentTxIds`): `repaidAmount += delta` (clamped ≥ 0). Both re-derive `settled`/`settledDate` via `recomputeSettlement` (`principal > 0 && repaid >= principal − 0.005`; keeps an existing settledDate, clears it on un-settle).
- `syncLoanTxRemoval(l, tx)` → principal deleted: `principalTxId = ''`, principal kept (loan becomes note-only — an existing valid state). Payback deleted: id unlinked, `repaidAmount −= tx.amount` (clamped), settlement re-derived.

### `lib/splits.ts` — pure split reconciliation helpers (same section style)
- `syncSplitTxAmount(s, original, updated)` → payback row: `repaidAmount += delta`. Fronted/legacy-settle row: `amount = updated.amount`. Settlement re-derived via `recomputeSettlement`, where a **legacy row stays settled while its `settleTxId` transfer exists** (`settled = !!settleTxId || repaid >= amount − 0.005`).
- `syncSplitTxRemoval(s, tx)` → payback: unlink + back out of `repaidAmount` (can un-settle). Fronted deleted: `frontedTxId = ''` (note-only IOU, amount kept). Legacy settle deleted: `settleTxId = ''` + settlement re-derived (their payback never happened). `myShareTxId` deleted: just unlinked (no cached number depends on it).

### `app/api/transactions/route.ts` — generalized owner reconciliation
- `reconcileFundingPools` → **`reconcileLinkedRecords`** + generic `reconcileRecords<T>` fold. Gated per category: 'Funding' → fundings, 'Loan' → loans, 'Split' → splits (each only fetched/upserted when a touched tx carries that category; `funding`/`loans`/`splits` caches invalidated only when written). Same three call sites: PUT, DELETE, POST split-replace (replaced rows = removals).
- Known accepted edge: a split's `myShareTxId` row is a normal user-categorized expense, so the category gate can't see it server-side — covered by the new UI lock below; group-edit already tolerates a dead id by recreating the row.

### `app/(app)/transactions/page.tsx` — two gap fixes
- `managedTxIds` now also includes `sp.myShareTxId` → your own share expense of a split group gets the managed-row treatment (delete/swipe blocked, type/account locked, category-split hidden). Comment updated.
- `syncOwnerAmount` fronted/settle branch now re-derives `settled`/`settledDate` with the same rule as `lib/splits` `recomputeSettlement` (was: amount only), so client + server sync agree.

### Tests (486 → 510)
- **`lib/__tests__/loans.test.ts` (new, 9)**: principal edit re-derives settlement, payback delta, un-settle on shrink, clamp at 0, principal removal → note-only, payback removal unlink, nulls for unlinked/unchanged.
- **`lib/__tests__/splits.test.ts` (+11)**: payback delta, settle on cover, fronted edit changes share (and can settle), legacy stays settled while settle-tx exists, removal cases (payback/un-settle/fronted→note-only/legacy-settle→unsettled/myShare unlink), nulls.
- **`lib/__tests__/transactions-route.test.ts` (+4, mock gains getLoans/upsertLoan/getSplits/upsertSplit)**: PUT payback → loan repaid+settled + `loans:` cache invalidated; DELETE principal → note-only loan; PUT fronted → split share + settled + `splits:` cache invalidated; DELETE payback → split unlinked + backed out. The "ordinary rows" test now asserts loans/splits are never read/written either.

### Verification
`npm run typecheck` clean · `npm test` 510/510 · `npm run lint` 0 errors (28 pre-existing warnings) · `npm run build` succeeds.

---

## 2026-06-11 — Funding ↔ transactions sync: editing/deleting a pool's cash row now reconciles the pool (branch claude/funding-transaction-sync-c7c99t)

User request: "funding should sync with transactions — changing a transaction's amount or removing it must update funding." Root cause: a `Funding` pool caches totals (`totalContributed`, `spent`) and links (`contributionTxId`, `spendTxIds`) derived from the cash rows it creates, but those rows could be edited/deleted via the generic `/api/transactions` route (the `/transactions` page), which fixed account balances but left the pool record stale — wrong `spent`/`totalContributed`, orphaned ids in `spendTxIds`, and a wrong "remaining" on the funding page. (Edits made through `/api/funding` were already in lockstep; pool create/spend/delete were fine.)

### `lib/funding.ts` — two new pure reconciliation helpers
- **`syncFundingTxAmount(f, original, updated)`** → corrected `Funding` or `null` (not linked / amount unchanged).
  - Spend row (`id ∈ spendTxIds`): `spent += (updated − original)`, clamped ≥ 0. Each of the up-to-two spend rows (my-share expense + others transfer) adjusts independently.
  - Contribution row (`id === contributionTxId`): the row's amount IS the others' total, so each non-me participant share is rescaled proportionally (`ratio = updated.amount / othersContribution`) and `totalContributed = myContribution + updated.amount`.
- **`syncFundingTxRemoval(f, tx)`** → corrected `Funding` or `null`.
  - Spend row: id removed from `spendTxIds`, `spent −= tx.amount` (clamped ≥ 0).
  - Contribution row: non-me shares zeroed (their cash never entered), `contributionTxId = ''`, `totalContributed = myContribution`.

### `app/api/transactions/route.ts` — reconcile pools on ledger mutations
- New local **`reconcileFundingPools(accessToken, spreadsheetId, edits, removals)`**: gated on any touched tx having `category === 'Funding'` (the only category pool-created rows carry — avoids an extra Sheets read for normal edits); fetches fundings, folds the helpers over every pool, `upsertFunding`s each changed pool, and invalidates the `funding` cache only if something changed.
- **PUT** (edit): after balances persist, reconciles with `[{ original, updated }]`.
- **DELETE** (single id or split group): after balances persist, reconciles with the deleted targets as removals.
- **POST split branch** (`replaceId`/`replaceGroupId`): replaced rows are treated as pool removals (splitting a funding-linked row replaces it with new, unlinked rows).
- Known accepted edges: a pool's `account` field is not retargeted if a linked row's account is edited (balances/totals stay correct); recategorizing a linked row away from 'Funding' and then editing it again escapes the category gate (contrived — the UI never produces it).

### Tests (476 → 486)
- **`lib/__tests__/funding.test.ts`** (+7): spend-delta mirror, contribution rescale (participants + total), null for unlinked/unchanged, spent clamped at 0, spend unlink on removal, contribution removal zeroes others, null for unlinked removal. New `makePool`/`makeTx` fixtures.
- **`lib/__tests__/transactions-route.test.ts`** (+6): PUT spend row → pool `spent` updated + `funding:` cache invalidated; PUT contribution row → participants rescaled; DELETE spend row → unlinked + backed out; POST split-replace of a pool row → removal; non-funding edits never call `getFundings`; funding-category-but-unlinked rows read but don't write. Mock gains `addTransactions`, `getFundings` (default `[]`), `upsertFunding`.

### Verification
`npm run typecheck` clean · `npm test` 486/486 · `npm run lint` 0 errors (28 pre-existing warnings) · `npm run build` succeeds.

---

## 2026-06-11 — Funding pools become VIRTUAL: per-spend charged account + settle-up paybacks

**Problem the user raised:** the old model conflated two things in `Funding.account` — *where the pooled money is held* and *what gets charged on a spend*. In reality the pool money (e.g. $1000) can't pay anyone; real charges hit cash or a card. They also asked: if I charge my own account and people pay me back later, how is that recorded so it isn't mistaken for my income/expense?

**Decision (explained to user, design settled over several questions):** the pool is now **virtual money** — the group's agreed budget, no cash parked anywhere at creation. Real balances move only on two events:
- **Spend** — charged to a real account you pick (cash/card/deposit). Split as before: my-share = `expense`, the rest = `transfer` out to ∅ (fronting the group's money, so it never counts as my spending). The charged account need not be where any money is "held."
- **Payback** — a participant settling up: a `transfer` INTO one of your deposit accounts from an empty source, tagged a NEW category **`FundingRepay`** so it's neither income nor debt, and is excluded from the funding-held net-worth adjustment. A contribution and a payback are the same primitive (others' money arriving), just dated before vs. after the spend.
"Remaining" is now signed (negative = overspent); per-person owed = pledge − paid back.

**Types** (`types/index.ts`):
- `FundingParticipant.contributed` re-documented as a *pledge* (virtual share). 
- New `FundingRepayment { id, participant, amount, account, date }` — self-contained so a single payback can be edited/deleted and "who owes what" re-derived without parsing the ledger.
- `Funding` gains `repayments: FundingRepayment[]`; `account` is now just a default charge/receive suggestion; `contributionTxId` is `''` for virtual pools (legacy upfront-contribution field kept for old rows).

**Logic** (`lib/funding.ts`):
- `FUNDING_REPAY_CATEGORY = 'FundingRepay'` exported.
- `buildSpendTxs(chargedAccount, …)` — param renamed (was `account`); both rows now booked against the chosen charged account, sharing one `createdAt` for regrouping. Behavior otherwise unchanged.
- `buildRepayTx(account, amount, participant, desc, date)` → `{ tx, repayment }` (a `FundingRepay` transfer in + the record to store).
- `groupFundingSpends(spendTxIds, transactions)` → `FundingSpend[]` — regroups the 1–2 ledger rows of each spend by shared `createdAt` (falls back to row id) so the UI can list/edit/delete a spend as one unit.
- Settle-up math: `participantRepaid`, `participantOwed` (me row never owes; floored at 0), `totalRepaid`, `totalOwed`.

**Persistence** (`lib/sheets.ts`): Funding tab extended **A2:J → A2:K** (col K = `repayments_json`); `FUNDING_HEADER` gains `repayments_json`; `getFundings` parses col K (old rows → `[]`), `upsertFunding` writes it, `deleteRowById`/`upsertFunding` ranges 'J'→'K'. No migration needed — missing col K reads as empty.

**API** (`app/api/funding/route.ts`): POST already bundles `addTxs`/`removeTxIds` generically (reused for spends AND paybacks, incl. edits). DELETE now also reverses `repayments.map(r => r.id)` so paybacks unwind with the pool.

**UI** (`app/(app)/funding/page.tsx`): rewritten.
- Loads `transactions` too (needed to regroup spends). Optimistic balance updates now go through `applyTransactionToBalances` (correct for cards vs deposits) via an `applyRows` helper; one `persist()` path posts `{funding, addTxs, removeTxIds}` then reloads so spend/payback lists stay in lockstep.
- New-pool modal reframed as a virtual budget (pledges, no cash row created; `defaultAccount` picker over deposit+credit; virtualHint banner). Empty-state now only needs ≥1 account of any type.
- Pool card: signed Remaining/Overspent tile; per-participant row showing pledge + owed/settled with a per-person "pay back" tap; a **Spends** list (charged-to account + your-share, edit/delete) and a **Paybacks** list (into-account, edit/delete).
- Spend modal gains a **Charge from** account select (deposit + credit) and doubles as the edit form; removed the hard over-remaining block (a virtual budget can be overspent on purpose). New **Record payback** modal (who paid / amount / paid-into deposit account), also the edit form.
- Charged account is read off the transaction (`tx.account`); paybacks tracked structurally on the pool. Generic-ledger reconcile still syncs spend rows (category 'Funding'); paybacks (`FundingRepay`) are managed on the funding page (same documented precedent as a split's myShareTxId).

**Locales** (`en.json`/`vi.json`): `funding.*` extended — `defaultAccount`, `virtualHint`, `virtualBadge`, `overspent`, `yourPledge`, `owesYou`, `settledUp`, `nothingOwed`, `chargeFrom`, `chargedTo`, `yourShareOf`, `spendsTitle`, `editSpend`, `spendUpdated`, `spendDeleted`, `confirmDeleteSpend`, `edit`, `recordPayment`, `editPayment`, `paymentHint`, `paymentDesc`, `whoPaid`, `payInto`, `paidInto`, `paymentsTitle`, `paymentRecorded/Updated/Deleted`, `confirmDeletePayment`; pledge-oriented wording for `subtitle/includeMe/myContribution/empty*`. (vi must match `typeof en`.)

**Tests** (`lib/__tests__/funding.test.ts`, +`transactions-route.test.ts` makePool): added coverage for charged-account spends, `buildRepayTx` (tagging + excluded from funding-held), settle-up math, and `groupFundingSpends`. Both `makePool` helpers carry `repayments`.

**Verification:** `tsc --noEmit` clean; `vitest` **544 passing**; `eslint` **0 errors** (pre-existing warnings only, incl. the established load-effect setState pattern).

---

## 2026-06-10 — Hero net-worth sparkline: intra-month money flow + draw-in animation (branch claude/bills-ui-enhancement-h9aj4s)

The dashboard hero "Liquid Net Worth" sparkline was static (last 6 **monthly** net-worth snapshots), so within a month the headline number moved but the line stayed frozen, and it never animated. Per request, the line now traces this month's daily money flow (income up / expense down), ends exactly at the live value, and reveals itself with a draw-in animation.

### `components/ui/Sparkline.tsx`
- New optional `animate` prop. When set, the `<svg>` gets the `spark-draw` class (left-to-right `clip-path` wipe). Chose a clip wipe over a stroke-dash draw-in because the existing comment notes `non-scaling-stroke` under `preserveAspectRatio="none"` distorts dashes — the clip reveals both line and fill cleanly. Updated the doc comment.

### `app/globals.css`
- Added `.spark-draw` (0.9s `clip-path: inset(0 100% 0 0)` → `inset(0 0 0 0)`) + `@keyframes spark-draw`, and a `prefers-reduced-motion` override (`animation: none; clip-path: none`).

### `app/(app)/dashboard/page.tsx`
- New `moneyFlowSpark`: walks days 1..`daysElapsed` of the current month accumulating `dailyIncome[date] − dailySpend[date]` (both already computed for the heatmap), anchors the month-start balance at `netWorth − runningFlow` so the series **ends at today's live net worth**, and prepends that start balance (so even early in the month there are ≥2 points). Returns `null` when there's been no income/expense movement yet.
- `heroStat.spark` now prefers `moneyFlowSpark`, falling back to the old monthly `netWorthSpark` when there's no activity this month (a flat line would say nothing).
- Hero `<Sparkline>` now passes `animate`.

### Verification
`npm run typecheck` clean · `npm run lint` 0 errors (28 pre-existing warnings only).

---

## 2026-06-10 — Enhance "Detected Subscriptions" card UI in Bills (branch claude/bills-ui-enhancement-h9aj4s)

Polished the `SubscriptionTracker` card on `/bills` (the "Detected Subscriptions" ExpandableCard) per a screenshot-driven request to enhance its UI.

### `app/(app)/bills/page.tsx`
- **Merchant avatars**: replaced the identical per-row `Repeat` glyph tiles with deterministic tinted initial avatars. New module-level `SUB_AVATAR_COLORS` palette (8 tints) + `subAvatar(merchant)` helper hashes the merchant name to a stable color and derives the initial letter, so each subscription reads as a distinct "brand" tile. Active rows keep a tiny `Repeat` badge in a white circle on the avatar's bottom-right corner; ghost rows fall back to a muted slate tile.
- **Annual projection**: each row now shows `{amount}/yr` (monthlyAmount × 12) under the monthly figure, right-aligned. Ghost rows render the monthly amount in muted slate instead of indigo.
- **Header subtitle**: added `subtitle` to the `ExpandableCard` summarizing `{count} active · {amount}/yr` (yearly = active monthlyTotal × 12); the `/mo` badge is unchanged.
- **Ordering**: subs are now partitioned active-first (then ghosts) via `ordered` useMemo (`Number(b.isActive) - Number(a.isActive)`); each group keeps the existing by-spend sort from `detectSubscriptions`.
- **Styling**: rows use softer `border-slate-100`/dark borders with indigo hover border + `hover:shadow-sm`; ghost rows are `opacity-75` and brighten on hover. Avatar tile bumped 9→10px square.

### Locales (`en.json` + `vi.json`)
- Added `bills.subPerYear` ("{amount}/yr" / "{amount}/năm") and `bills.subSummary` ("{count} active · {amount}/yr" / "{count} đang hoạt động · {amount}/năm").

### Verification
`npm run typecheck` clean · `npm run lint` 0 errors (pre-existing warnings only).

---

## 2026-06-10 — Enhance "Other people" rows in the New pool / Funding modal (branch claude/funding-modal-design-pb2bu3)

Made the per-person rows in the New pool modal larger and more visual, per request to enhance "especially the icon and placeholder for name, make it bigger".

Two-part change: (1) enlarged the per-person name field in the New pool modal, and (2) swapped the Funding feature icon from `Vault` to `CircleDollarSign` (the user clarified "the icon" meant the Funding icon, not a per-row avatar — an earlier user-avatar tile was added then removed at their request).

### `app/(app)/funding/page.tsx`
- **Funding icon `Vault` → `CircleDollarSign`**: updated the `PageHeader` `icon` prop (line ~198) and the empty-state glyph (line ~234). Icon was changed twice on user feedback: `Vault → HandCoins` (rejected: `HandCoins` is already the Loan category icon in `components/CategoryIcon.tsx` and the split-payment glyph in bills/transactions) → `CircleDollarSign`, which is unused anywhere else in the codebase and reads as treasury/money-pool. Other candidates were taken: `PiggyBank` (Savings), `Landmark` (Accounts), `DollarSign` (Paychecks), `Wallet` (dashboard KPI + funding no-accounts state), `Coins` (cash account type), `Banknote` (loan payments/bills).
- **Other people name input enlarged**: `h-14 flex-1 text-lg placeholder:text-lg placeholder:font-medium` so the field and its "Person's name" placeholder are noticeably bigger (was default `h-12` / `text-base`).
- **Amount input**: `h-14 text-lg`, narrowed `w-28 → w-24`.
- **Remove button**: `<X w-4 h-4>` → `<Trash2 w-5 h-5>` with padding + rounded rose hover background (`p-2 rounded-xl hover:bg-rose-50 / dark:hover:bg-rose-900/20`).
- **Add person button**: icon `Plus w-3.5` → `UserPlus w-5 h-5`, `text-xs → text-sm`, padded rounded indigo hover chip instead of underline.
- Outer list spacing `space-y-2 → space-y-3`; row gap `gap-2 → gap-2.5`.
- A per-row user-avatar tile (`UserRound` in an indigo square) was briefly added then removed per user feedback — no avatar remains.

### `components/Sidebar.tsx`
- Funding nav item icon `Vault → CircleDollarSign` in both `NAV_GROUPS` (desktop, line ~100) and the mobile nav list (line ~247); updated the `lucide-react` import accordingly.

### Imports (`app/(app)/funding/page.tsx`)
- `lucide-react`: dropped `Vault`, `X`, `UserRound`; added `CircleDollarSign`, `UserPlus`. `Plus` kept (New pool header/empty-state buttons).

---

## 2026-06-10 — Move Cash account section right under Checking in Accounts page (branch claude/cash-order-account-position-4azo7e)

### `app/(app)/accounts/page.tsx`
- Changed the `grouped` object key order in the `useMemo` on line 279 so that `cash` appears immediately after `checking`. New order: `checking → cash → savings → credit → investment → loan`. The `Object.entries` iteration that drives the rendered section list respects insertion order, so this change alone repositions the Cash section in the UI.

---

## 2026-06-10 — Link Bills to Loan accounts (bill-driven loan payments)

User flow: a car loan is a `loan` account (tracks balance/payoff) but reminders are set as Bills; recording the bill payment should reduce the loan from the linked pay-from account — without double-counting.

**Decision (explained to user):** a loan payment is split into **interest = expense** (the real cost, shows in spending/budgets) + **principal = transfer into the loan** (lowers balance). Cash leaves the pay-from account once (interest+principal = payment); the loan drops by principal only; net worth falls by just the interest. Counting the whole payment as an expense would double-count cash + inflate spending.

**Calc** (`lib/calculations.ts`): `calcLoanPaymentSplit(balance, apr, payment)` → `{ interest, principal }` (interest = balance × APR/12; principal = payment − interest, capped at balance; payment-below-interest → all interest; 0% → all principal). 5 tests.

**Shared builder** (`lib/loanPayments.ts` + 3 tests): `buildLoanPaymentTxs(payFrom, loanId, balance, apr, payment, description, category, date)` → up to two rows (interest `expense` from payFrom, principal `transfer` payFrom→loan). Reused by both the Accounts "Make payment" and the bill-driven payment so they behave identically.

**Bill ↔ loan link** (mirrors how a bill already picks its account/category):
- `types/index.ts`: `Bill.loanAccountId?`.
- `lib/sheets.ts`: Bills tab extended A–L → **A–M** (col M = loan_account_id); `rowToBill`/`upsertBill` updated, `deleteRowById` 'L'→'M', all `Bills!A2:L200` → `A2:M200`.
- `bills/page.tsx`: form gains a "Pays down loan" picker (loan-type accounts) that prefills amount (monthlyPayment) + pay-from (loan.paymentAccountId) and hides the split section (a loan payment isn't shared). `EMPTY_FORM`/`openEdit`/`handleSave` carry `loanAccountId`. `handleRecordPayment` branches on `loanAccountId`: builds the interest/principal rows via `buildLoanPaymentTxs`, posts them, advances the bill due date. New `bills.paysDownLoan`/`noLoanLink`/`paysDownLoanHint`/`loanMissing`/`loanNeedsAccount`/`loanPaymentRecorded` locales (en/vi).

**Accounts page** (`accounts/page.tsx`): `makeLoanPayment` now uses `buildLoanPaymentTxs` (interest expense + principal transfer) instead of a single full-amount transfer, posting rows sequentially; pay-from drops by the full payment, loan by principal. Removed now-unused `Transaction` import.

**Verification:** `tsc --noEmit` clean; `vitest` 462 passing; `eslint` 0 errors (pre-existing warnings only); `next build` compiled.

---

## 2026-06-10 — Prediction readiness gating (don't forecast on thin data)

Forward-looking forecasts built on 1–2 months are noise, so they're now gated behind a minimum history and replaced with a "gathering data" state.

**Calc** (`lib/calculations.ts`): `MIN_PREDICTION_MONTHS = 3`; `calcActivityMonths(transactions)` = distinct YYYY-MM with an income/expense tx (transfers ignored); `calcPredictionReadiness(transactions, minMonths?)` → `{ months, ready, monthsNeeded, required }`. 4 tests.

**Gated surfaces:**
- Dashboard (`dashboard/page.tsx`): net-worth projection dashed line only passed when `readiness.ready`; the "Spending This Month" headline shows the projected month-end figure only when ready, otherwise the actual spend with a "Spent so far" label; a subtle "Gathering data — forecasts unlock after 3 months ({have}/{required}, {needed} to go)" hint shows under the Health banner until ready.
- Planning (`planning/page.tsx`): budget reallocation suggestions (a 3-month-average prediction) are suppressed until `calcPredictionReadiness(transactions).ready`, so the Budget Reality Check card stays hidden early.

Surfaces that don't need history (safe-to-spend, loan payoff, the spending donut, current-month budget pace) are unchanged. New locales `dashboard.spentSoFar`, `dashboard.predictionsLocked` (en/vi).

**Verification:** `tsc --noEmit` clean; `vitest` 466 passing; `next build` compiled.

---

## 2026-06-10 — Funding spend constraint + PR

Added the one remaining real validation gap: a Funding pool spend can no longer exceed the pool's remaining balance. `recordSpend` blocks (toast) when `amount > poolRemaining`, the Spend modal shows an inline "Only {remaining} left" warning, and the Record button is disabled. New `funding.spendOverRemaining` locale (en/vi). (Other new inputs were already guarded: required-field disabled states, numeric-only regex, my-share clamped to spend, loan principal capped at balance, pay-from account required.)

---

## 2026-06-10 — Recurring bills: allow split even when Loan payment option is chosen (branch claude/sharp-einstein-4al9tm)

User reported that selecting the Loan payment option on a recurring bill blocked the split-with-someone UI entirely. Two gates enforced this unnecessarily:

1. **Bill form (`app/(app)/bills/page.tsx`, loan onChange):** removed `splitEnabled: id ? false : f.splitEnabled` — selecting a loan account no longer clears the split toggle.
2. **Bill form (split section visibility):** removed the `{!form.loanAccountId && (…)}` wrapper — the split section now shows regardless of whether a loan is linked.
3. **`handleRecordPayment` (loan path):** after the loan payment txs succeed, also creates `Split` receivable records for each participant. No `cashOut` fronting transfer is created — the loan payment txs already drain the full amount from the account, so adding cashOut would double-count. The split records are plain owed-to-you receivables (`frontedTxId: ''`). If participants exist, shows the `bills.toastSplitPaid` toast; otherwise shows `bills.loanPaymentRecorded` as before.

No schema changes needed — `Bill.loanAccountId` and `Bill.splitParticipants` were already independent fields that can coexist.

---

## 2026-06-09 — Income-based credit-card payment suggestion (branch claude/predicted-income-card-payment)

The Smart Payment Planner on `/credit` used to require the user to **type** a payment amount; it only decided how to split that amount across cards. Now NovaFi **estimates the amount itself** from the user's money picture (predicted income − obligations + what's owed to you), prefills it, and still lets the user override by typing. Per the user's request, the estimate factors in income (predicted, not just current), bills, budgets, loans, and splits — including ones tied to a specific card for accuracy.

### `lib/calculations.ts` — two new pure functions (+ types)
- **`predictMonthlyIncome(transactions, today)` → `PredictedIncome`** (`{ amount, method, sources }`). Forecasts a normal month's income, preference order:
  1. **Recurring paychecks** — groups income txs by `normalizeMerchant(description)` (reuses the subscription-detector helper). A group qualifies with ≥3 deposits across ≥2 distinct months, amounts within a 1.5× max/min band, latest within 45 days. Cadence = **median gap** between consecutive deposits; each source's monthly contribution = `avgAmount × (30.44 / cadenceDays)`, so weekly/biweekly/semimonthly/monthly paychecks all normalize to a month. `method: 'recurring'`, `sources` populated.
  2. **Average** of the last 3 **complete** months (zero-income months ignored so a gap month doesn't drag the mean). `method: 'average'`.
  3. **Current** partial month's income so far. `method: 'current'`. Else `{ amount: 0, method: 'none' }`.
  - New exported consts `INCOME_RECUR_MIN_OCCURRENCES/MIN_MONTHS/AMOUNT_TOLERANCE/ACTIVE_DAYS`, types `IncomeMethod`, `IncomeSource`, `PredictedIncome`. Added a small hoisted `daysBetween(a,b)` helper (order-independent day distance, built on the existing `daysSinceDate`).
- **`suggestCardPaymentBudget({ accounts, transactions, bills, budgets, loans, splits, today? })` → `CardPaymentBreakdown`**. Disposable cash for card paydown:
  `predictedIncome − billsDueThisMonth(my share) − budgetedSpending(monthly-normalized caps) − outstanding 'borrowed' loans + (unsettled 'lent' loans + split receivables)`, **floored at 0** and **capped at total card balance** → `suggested`. Bills counted only when `nextDue` is in the current month (helper `billsDueInMonth`), using `myBillShare` (split-aware). Obligations whose `account` is a credit card (a bill charged to it, a loan drawn on it, a split fronted from it) are also summed into `cardLinked.{bills,loans,splits}` for transparency/accuracy. Returns every line item (`predictedIncome`, `incomeMethod`, `incomeSources`, `bills`, `budgets`, `loanRepayments`, `incomingOwed`, `cardLinked`, `freeCash`, `cardBalance`, `suggested`). Imports `Loan`/`Split` types.

### `app/(app)/credit/page.tsx`
- Page now loads `bills`, `budgets`, `loans`, `splits` alongside `accounts`/`transactions` via `ensureResources` (each cache-seeded with `peekCache`) and passes them to the planner.
- **`SmartPaymentPlanner`** computes `suggestCardPaymentBudget` (memoized). The effective budget = the user's typed value if present, else `suggestion.suggested` (so it works with **zero input**). Input label switches to "Adjust the amount (optional)" and the placeholder shows the suggested figure when auto-driven. When income is predicted but free cash is 0, shows `simNoFreeCash` instead of the generic prompt.
- New **`IncomeSuggestion`** sub-component: indigo panel with the headline "Suggested from your income → $X", the method label (recurring / average / current), a "Use suggested $X" reset button (only when overriding), and a collapsible **breakdown** (`BreakdownRow` rows: +income, −bills, −budgets, −loans, +owed-to-you, =free cash, capped-at-balance, plus a "$Y tied to these cards" note). Imports `suggestCardPaymentBudget` + `CardPaymentBreakdown` and the `Bill/Budget/Loan/Split` types.

### Locales (`en.json` + `vi.json`)
- Reworded `credit.simSub`; added `simInputLabelAuto`, `simNoFreeCash`, `simIncomeTitle`, `simIncome{Recurring,Average,Current}`, `simUseSuggestion`, `simBreakdown{Show,Hide}`, `simRow{Income,Bills,Budgets,Loans,Incoming,FreeCash,Capped}`, `simCardLinked`.

### Tests — `lib/__tests__/calculations.test.ts` (+7, 435 → 442)
- `predictMonthlyIncome`: biweekly projection (cadence 14, ≈$4348.57/mo), stopped-paycheck → none, average fallback, no-income → none.
- `suggestCardPaymentBudget`: full breakdown arithmetic + card-linked split flagging, free-cash floored at 0, current-month-only bill filter. Added `makeLoan`/`makeSplit` fixtures.

### Verification
`npm run typecheck` clean · `npm run lint` 0 errors (pre-existing warnings only, unchanged) · `npm test` 442/442 · `npm run build` compiled successfully.

---

## 2026-06-09 — Floating navigation UI (branch claude/menu-bar-floating-ui-w0ep7p)

Reskinned the navigation surfaces to "float" (detached, rounded, elevated) instead of sitting flush against the screen edges. **No structural / functional changes** — every nav item, badge, hover/active Framer-Motion pill, the Quick-Add FAB, the More/Customize sheets, sign-out, theme toggle, and the localStorage nav ordering are untouched. All page content sections are unchanged.

### `components/Sidebar.tsx`
- **Desktop `Sidebar` (`aside`)**: was edge-to-edge full-height with a `border-r`. Now floats: `m-3` gap on all sides, `h-[calc(100vh-1.5rem)]` with `sticky top-3`, full `border` + `rounded-3xl`, and `shadow-xl` (light) / `shadow-black/40` (dark). The `w-64` width and flex placement are unchanged, so the main content simply starts after the floating panel + its gap.
- **`MobileHeader`**: was a flush sticky top bar with `border-b`. Now floats: `mx-3 mt-3`, `sticky top-3`, full `border` + `rounded-2xl` + `shadow-lg`; trimmed `py-4`→`py-3` to keep height tidy.
- **`MobileNav` bottom bar**: was `fixed bottom-0 left-0 right-0` with `border-t` + `pb-safe`. Now floats as a detached pill: `fixed bottom-4 left-4 right-4`, full `border` + `rounded-3xl`, upward/ambient `shadow` (light + dark variants). Removed `pb-safe` (no longer flush to the home indicator).
- **More / Customize slide-up sheets**: anchor bumped `bottom-[72px]`→`bottom-[96px]` so they clear the floating bottom bar (which now sits ~16px off the edge).

### `app/(app)/layout.tsx`
- Mobile content bottom padding `pb-16`→`pb-24` so page content clears the floating bottom bar (now ~16px gap + ~64px height). `md:pb-0` unchanged.

### Verification
- `node_modules` is not installed in this fresh web session, so `tsc`/`eslint`/`build` cannot run here. Changes are pure Tailwind utility-class swaps (all standard utilities, no config or API changes), so no type/lint impact is expected.

---

## 2026-06-09 — NovaFi enhancements (branch claude/novaifi-enhancements-gro8fr)

Batch of enhancements requested from two dashboard screenshots. Decisions confirmed with the user up front (Funding model, Loans = enhance the existing `loan` account type, safe-to-spend = cash-on-hand basis, cash-back = statement credit).

### Tier 1 — Safe-to-spend fix + dashboard/chart polish

**Critical: safe-to-spend was wrong.** It was based on THIS month's income only (`income − cashSpending − billsDue`), so it read near-zero before payday and ignored carried-over cash.
- `lib/calculations.ts`: new `calcSpendableCash(accounts)` = sum of **checking** balances (savings/credit/loan/investment excluded). Reworked `calcSafeToSpend(spendableCash, billsDue)` (was 3-arg `income, spending, bills`) → `spendableCash − billsDue`. Account balances already reflect every deposit/withdrawal so this is the correct point-in-time basis.
- `app/(app)/dashboard/page.tsx`: computes `spendableCash`/`leftToSpend` from the new helpers (dropped the `calcMonthCashSpending` call for this KPI; the function itself stays for other uses).
- Tests updated: `calcSafeToSpend` (2-arg) + new `calcSpendableCash` block.

**Budget Progress legend color mismatch** (`DashboardCharts.tsx`, `BudgetVsActualChart`): the default recharts legend mis-rendered the "Spent" swatch (the bar is painted per-Cell so its series `fill` was unset → black). Replaced with a custom legend whose swatches match the bars: Budget = track color, Spent = indigo `#6366f1`, plus an "Over" = rose `#f43f5e` chip. Also set a default `fill="#6366f1"` on the Spent `<Bar>`.

**Spending donut tooltip overlapped the center TOTAL** (`DashboardCharts.tsx`, `SpendingPieChart`): removed the floating recharts `<Tooltip>` (and the now-unused `CustomTooltip`). Added `activeIdx` state via Pie `onMouseEnter`/`onMouseLeave`; hovering a slice now swaps the center label to that category's name (in its color) + value instead of floating a box over the donut.

**Projected month-end spend** (`dashboard/page.tsx`): the "Spending This Month" card's top-right number now shows `calcProjectedSpend(monthSpending, daysElapsed, daysInMonth)` (run-rate forecast) with a "Projected month-end" sub-label, since the donut already shows spent-so-far. New locale `dashboard.projectedSpend`.

**Dashboard summaries (top-3 / stale savings):**
- Bills forecast now renders only the 3 soonest bills (`.slice(0,3)`) with a "+N more upcoming" link; the remaining-monthly total headline is unchanged (still counts all).
- Budget Progress keeps the full overview chart but trims the detailed `BudgetBars` cards to the top 3 by effective spend (`topBudgetData`), with a "View all N other categories" link to Planning.
- New `calcLongestUntouchedSavings(accounts, transactions, today)` → `StaleSavings | null` (oldest last-deposit savings account; deposit = income to / transfer into the account; falls back to creation date). Dashboard shows an amber nudge in the Savings Goals card when `daysSince ≥ 45`. 3 tests.
- New locales: `dashboard.moreUpcomingBills`, `moreBudgetCategories`, `staleSavingsTitle/Body/Never`.

### Tier 1b — Expandable insight cards + pull-to-refresh stacking fix

**New `components/ui/ExpandableCard.tsx`**: a `Card`-styled surface whose body collapses behind a clickable header (icon tile + title + subtitle + optional badge + chevron). Reuses `Collapsible` for the height animation; `defaultOpen` controls initial state (defaults collapsed).

Applied to the three advisory sections the user asked to make expandable:
- `planning/page.tsx` `BudgetRealityCard` → now an `ExpandableCard` (Zap/amber, badge = suggestion count).
- `planning/page.tsx` **Unbudgeted spending** → new local `UnbudgetedSpendingSection` (lives inside the Budgets card, so it's a lightweight dashed collapsible inset rather than a full card; header has count badge + chevron, body via `Collapsible`).
- `bills/page.tsx` `SubscriptionTracker` → now an `ExpandableCard` (Repeat/indigo, badge = $/mo total).

**Pull-to-refresh stuck behind the header** (`app/(app)/layout.tsx`): `<main>` had `relative z-10`, which creates a stacking context that trapped the page's `fixed z-50` refresh indicator beneath the sticky mobile header (`z-40`) — the whole `main` sat at z-10. Changed to `relative` (no z-index): keeps the positioning context for page content but no longer creates a stacking context, so the indicator (and modals) escape to the root level and paint above the header.

### Tier 2a — Card colors, bank brand icons, cash-back redemption

**More card colors** (`accounts/page.tsx`): expanded `ACCOUNT_COLORS` from 7 to 16 swatches (full hue ramp + slate/near-black). The picker maps the array, so the new options appear automatically.

**Bank brand icons** (new `lib/bankBrands.ts` + `components/BankBadge.tsx`): `getBankBrand(institution)` fuzzy-matches a free-text institution name (normalized) against ~18 known banks (Chase, AMEX, Huntington, Fifth Third, BoFA, Capital One, Citi, Discover, KeyBank, Wells Fargo, US Bank, PNC, TD, Ally, Chime, Truist, USAA, Navy Federal) → `{ label, short, color }`. We do NOT ship trademarked logos; `BankBadge` renders a tinted monogram tile in the brand color. The accounts list row shows the badge when a brand is recognized, else falls back to the type icon. 2 tests (`bankBrands.test.ts`).

**Cash-back redemption** (`credit/page.tsx`): per-card "Redeem cash back" action (Gift/emerald) with an inline amount input. Records a `transfer` from external (`account: ''`) INTO the card → `applyTransactionToBalances` lowers the owed balance (statement credit) and, being a transfer, it never counts as income/expense (same fronting pattern as loans/splits). Optimistic update + authoritative balances from the POST response. Category `Cash Back`. New `credit.cashBack*` locale keys (en/vi).

### Tier 2b — Loan account amortization + payoff advisor

Per the user: enhance the existing `loan` **account type** (not the IOU `Loan`) with real-debt features.

**Types** (`types/index.ts`): `Account` gains loan-only `monthlyPayment?`, `termMonths?`, `paymentAccountId?` (and APR is now documented as card-or-loan).

**Sheets persistence** (`lib/sheets.ts`): Accounts tab extended from columns A–L to A–O (M=monthly_payment, N=term_months, O=payment_account_id). Updated both `rowToAccount` and the dashboard batch parse (which also now reads `apr` at r[11], previously omitted), `upsertAccount` row values, `deleteRowById` last-col 'L'→'O', and every `Accounts!A2:L200` range → `A2:O200`.

**Calc** (`lib/calculations.ts`): `calcLoanPayoff(balance, apr, monthlyPayment, today)` → `LoanPayoff { months, totalInterest, monthlyInterest, amortizes, payoffMonth }` (standard fixed-payment amortization; flags loans whose payment can't cover first-month interest). `calcLoanExtraPaymentImpact(balance, apr, monthlyPayment, extra, today)` → `{ monthsSaved, interestSaved, newMonths }` for the "pay extra" advisor. `addMonthsKey` helper. 6 tests.

**Accounts UI** (`accounts/page.tsx`):
- Form shows a loan-only block (APR, monthly payment, term months, "Pay from" account select) when type=loan; `EMPTY_FORM`/`openEdit`/`handleSave` carry the three fields (cleared on non-loan).
- Loan rows show a payoff insight line ("Paid off in ~X mo · $Y interest") plus a smart "+$extra/mo → debt-free N mo sooner, save $Z" tip (extra = 10% of the payment rounded to $25). Falls back to "add APR & payment" or "payment below interest" states.
- New `makeLoanPayment(account)` action (Banknote button) records a `transfer` from the linked `paymentAccountId` INTO the loan for the scheduled amount (capped at balance) → lowers owed balance and counts as cash spending. Optimistic + authoritative balances from POST.
- New `accounts.loan*`/`monthlyPayment`/`termMonths`/`paymentAccount*`/`makePayment`/`paymentMade` etc. locale keys (en/vi).

### Tier 2c — Savings transaction history enhancement

`savings/page.tsx`: the flat history list is now a mini statement.
- Added an `isIncomingTx` helper (deposit/income or transfer INTO savings = in).
- Summary strip above the list: Total in / Total out / Net change across the full filtered set.
- Visible rows grouped by month (`txByMonth`) with a per-month header showing the month label (localized) + that month's net change.
- `useTranslation()` now also destructures `lang` for month formatting. New `savings.totalIn/totalOut/netChange` locale keys (en/vi).

### Tier 3 — Funding (new feature: treasurer-held group money pools)

Brand-new section per the user: act as treasurer holding pooled group money. Decisions: held in a real account (NOT income); only my own share of a spend counts as my expense; separate page with per-person tracking.

**Types** (`types/index.ts`): `Funding` + `FundingParticipant` ({ name, contributed, isMe }). A pool stores description, holding `account`, `participants`, `totalContributed`, `spent`, `contributionTxId`, `spendTxIds[]`, `closed`.

**Cash model** (`lib/funding.ts`, pure + 7 tests): mirrors the *inverse* of a Split.
- Others' contributions → one `transfer` from an empty source INTO the account (`buildContributionTx`): raises balance, never income.
- My own contribution → no cash row (already my money), just tracked for the pool total.
- A spend (`buildSpendTxs`) books my share as an `expense` from the account and the remainder as a `transfer` OUT to an empty destination (spending the group's money — not my expense). Helpers: `othersContribution`, `myContribution`, `totalContribution`, `poolRemaining`.

**Persistence** (`lib/sheets.ts`): new `Funding` tab (cols A–J, participants stored as JSON in col E), `getFundings`/`upsertFunding`/`deleteFunding` (auto-creates the tab like Splits/Loans). Registered `funding` as a non-batchable batch key (`BatchResult`, `NonBatchableKey`, `BATCH_KEYS`, `batchGetSheets` task). Mirrored in `lib/client/api.ts` `BatchData` and `app/api/batch/route.ts` TTL map (SHORT). `store.test.ts` fixture updated.

**API** (`app/api/funding/route.ts`): GET (cachedGet 'funding'); POST `{ funding, addTxs?, removeTxIds? }` applies/reverses cash rows then upserts the pool (used for create + spend), returns authoritative accounts; DELETE reverses the contribution + all spend rows then deletes (mirrors loan/split deletes).

**UI** (`app/(app)/funding/page.tsx`): new page. Empty/no-deposit-account states; pool cards show pool/spent/remaining + participant chips (mine highlighted) + your stake; "Spend" modal (amount + my share + note) and delete (reverses cash). New-pool modal: description, hold-in account, "Include me" + my amount, dynamic other-people rows, live pool total. Optimistic updates + authoritative balances from POST.

**Nav** (`components/Sidebar.tsx`): added Funding (HandCoins) to the Money group, the `GROUP_FOR` map, and the mobile flat list.

**Locales**: new `nav.funding`, `funding.*` namespace (en/vi), and reusable `common.pullToRefresh/refreshing/releaseToRefresh` (en/vi).

**Verification:** `tsc --noEmit` clean; `vitest` 454 passing; `eslint` 0 errors (warnings only, incl. the established load-effect setState pattern); `next build` compiled (routes `/funding` + `/api/funding` present).

---

## 2026-06-08 — Credit deepening: health-score factor, statement dates, util trend, banner notice + dashboard redesign (branch claude/relaxed-albattani-ffio8g)

Implemented all four follow-up ideas plus a dashboard reorganization.

### #1 Credit utilization as a 7th Financial Health Score factor
- **`lib/calculations.ts`**: `calcCreditUtilizationScore(util|null)` (max 15; null → neutral-good 12), `HEALTH_WEIGHTS` (savings 22 / emergency 18 / credit 15 / dti 15 / budget 12 / trend 9 / volatility 9 = 100), and `composeHealthScore(parts)` which rescales the six existing sub-scores (untouched, so their tests stand) to the new weights and returns a `breakdown` whose integers sum exactly to `score`.
- **`app/(app)/dashboard/page.tsx`**: replaced the manual 6-factor sum with `composeHealthScore({...subScores, creditUtil})`; passes `creditUtil` + the new breakdown to `FinancialHealthScore`.
- **`DashboardCharts.tsx`** `FinancialHealthScore`: `HealthScoreData` gains `creditUtil` + `breakdown.credit`; a new "Credit Use" factor row; all maxes now read from `HEALTH_WEIGHTS`.

### #2 Statement-date awareness
- **`types`/`lib/sheets.ts`**: `Account.statementDay` (1–31) persisted in **Accounts column K** (ranges widened J200→K200 everywhere; `rowToAccount` r[10]; upsert appends it).
- **`lib/calculations.ts`**: `daysUntilStatement(statementDay, today)` — days to next close (clamps 31 to short months; null when unset).
- **`/credit` page**: per-card editor now sets limit **and** statement day; shows a "Statement closes in Nd" chip and a statement-aware nudge ("statement closes in Nd — pay $X to report under 30%").
- **Dashboard credit container**: same statement-aware nudge for the worst card.

### #3 Utilization trend
- Extended the monthly **NetWorthHistory** snapshot with a `creditUtil` column (E): header, `NET_WORTH_RANGE` A2:D→A2:E, `parseNetWorthRows` r[4] (legacy → null), `appendNetWorthSnapshot` writes it, dashboard snapshot passes `creditReport.overallUtil`. `NetWorthSnapshot.creditUtil?` added.
- Dashboard builds `utilTrend` (last 6 monthly values + live current) → Sparkline in the credit container.

### #4 Health-banner credit notice
- **`DashboardCharts.tsx`** `HealthBanner`: new `creditAlerts` prop → an amber "{n} card(s) over 30%" pill beside the existing budget pill. Dashboard passes `creditReport.cardsOverTarget`.

### Dashboard redesign (cleaner, summary-first)
- Removed the **Month Income** and **Month Spending** KPI tiles (their numbers live in the calendar's month summary). KPI bento is now Net Worth hero (col-span-2, no more row-span-2) + Safe-to-Spend + Savings Rate.
- Moved the **calendar (big-picture "This Month")** up directly under the KPI bento, paired with the spending pie ("when" + "what"). Removed the old lower pie+calendar row.
- Replaced the small credit card with a **big-but-brief Credit Utilization container**: left = overall % + bar with 30% marker + utilization trend sparkline + one actionable nudge; right = top-3 per-card mini bars + "+N more on Manage". Renders only when a card has a limit.
- Removed now-unused vars (incomeDelta/spendingDelta/income+spendingTrend/prevMonth income+spending/ArrowUpRight import).

### Celebrations
- (from prior commit) unchanged; still fires on crossing below 30%/10%.

### i18n
- `charts.creditUtil`/`charts.noCards`/`charts.creditOverPill`; `credit.payBeforeStmt`/`trendLabel`/`viewMoreCards`/`statementDay`/`statementDayHint`/`statementCloses`/`statementToday`/`statementSetPrompt` (en + vi).

### Tests
- `calcCreditUtilizationScore`, `composeHealthScore` (caps at 100, breakdown sums to score, weights sum to 100, null→12), `daysUntilStatement` (this-month / today / roll-over / short-month clamp); updated `parseNetWorthRows` tests for the creditUtil column. Suite **391 passing**.

**Verification:** `npm run typecheck` clean; `npm test` 391/391; `npm run lint` 0 errors (27 pre-existing warnings); `npm run build` succeeds (29 routes). Visual check not run in-env (needs a Google session).

---

## 2026-06-08 — Surface credit utilization on the dashboard + celebrate paydowns (branch claude/relaxed-albattani-ffio8g)

Follow-up to the Smart Credit Report below. Brought the credit signal onto the main dashboard and added a delightful milestone, both reusing the existing pure helpers (no new calc logic).

- **`app/(app)/dashboard/page.tsx`** (Server Component):
  - Computes `creditReport = buildCreditReport(accounts)` and the single `worstCard` (highest-utilization card still over the 30% target, for an actionable nudge).
  - New **Credit Utilization card**, rendered only when `hasLimits` (no clutter for users without credit cards or limits). Placed right after the Assets/Liabilities/Savings/Emergency stat row. Shows the overall utilization %, a status chip, a bar with the dashed **30% target marker**, total balance/limit + available credit, a **Manage → /credit** link, and — when over target — *"Pay {amount} on {card} to get under 30%"*. Card tone flips rose↔emerald on whether you're over the cap. Module-scope literal-class maps `CREDIT_STATUS_BAR`/`CREDIT_STATUS_TEXT` (Tailwind v4). Added `CreditCard`/`Target` icons and `buildCreditReport`/`CREDIT_UTIL_TARGET` imports.
  - Passes `creditUtil={creditReport.overallUtil}` to `<Celebrations>`.
- **`app/(app)/dashboard/Celebrations.tsx`**: new `creditUtil: number | null` prop. `Stored` gains optional `creditUnderTarget`/`creditUnderIdeal`. Fires confetti + toast the first time overall utilization crosses below 30% (`celebrate.creditTarget`) or below 10% (`celebrate.creditIdeal`, supersedes the 30% message). Guarded so the first time credit becomes trackable (prev field `undefined`) baselines silently — no spurious pop for already-low or upgrading users. Added `creditUtil` to the effect deps.
- **i18n** (`en.json`/`vi.json`): `dashboard.creditUtil`, `credit.payToTargetCard` ("Pay {amount} on {card} to get under {pct}%"), and `celebrate.creditTarget`/`celebrate.creditIdeal`. The dashboard card otherwise reuses existing `credit.*` / `common.manage` keys via the server `t()`.

**Verification:** `npm run typecheck` clean; `npm test` 379/379; `npm run lint` 0 errors (27 pre-existing warnings); `npm run build` succeeds (29 routes). Visual check not run in-env (dashboard needs a Google session).

---

## 2026-06-08 — Smart Credit Report: credit-card utilization tracking + score guidance (branch claude/relaxed-albattani-ffio8g)

New feature. Credit cards now carry a **credit limit**, and a dedicated **Smart Credit Report** page tracks utilization (balance ÷ limit), guides the user toward the score-friendly targets (under 30%, ideally under 10%), and surfaces a **nav badge notice** when any card goes over the recommended cap. Built pure-function-first (tested) to match the codebase's conventions.

### Data model + storage
- **`types/index.ts`**: `Account` gains optional `creditLimit?: number` (credit cards only; absent/0 = not set, so utilization shows "unknown" rather than a fake 0%).
- **`lib/sheets.ts`**: persists `creditLimit` in **Accounts column J**.
  - Widened every Accounts read range `A2:I200` → `A2:J200` (`getAccounts`, `DASHBOARD_CORE_RANGES`, `BATCHABLE_SHEETS.accounts`, and the new badges range).
  - `rowToAccount` reads `r[9]` (empty/blank → undefined, not 0). Same parse added to the inline `parseDashboardCore` accounts mapper.
  - `upsertAccount` appends `account.creditLimit ?? ''` (10-column row) and bumped its `deleteRowById` last-col arg `'I'` → `'J'` (cosmetic; `deleteRowById` deletes the whole row regardless).
  - `batchGetBadgesData` now also fetches `Accounts!A2:J200` and returns `accounts` (for the credit-alert badge).

### Pure helpers + tests (`lib/calculations.ts`)
- `CREDIT_UTIL_TARGET = 30`, `CREDIT_UTIL_IDEAL = 10`.
- `creditUtilization(balance, limit)` → percent, or `null` when limit ≤ 0 (never invents a denominator); a negative/credit balance counts as 0% used; can exceed 100%.
- `creditUtilStatus(util)` → `'excellent'|'good'|'fair'|'high'|'maxed'|'over'` bands (≤10 / ≤30 / ≤50 / <90 / <100 / >100).
- `isOverCreditTarget(util)` (the >30% "notice" trigger), `availableCredit(balance, limit)`, `calcPaydownToTarget(balance, limit, targetPct)`.
- `buildCreditReport(accounts)` → per-card `CreditCardReport[]` + aggregate (`totalBalance/Limit/Available`, `overallUtil`/`overallStatus`, `cardsOverTarget`, `hasLimits`). Aggregate only counts cards with a KNOWN limit so an un-set card can't distort the denominator.
- `calcCreditAlerts(accounts)` = `buildCreditReport(...).cardsOverTarget` (thin badge wrapper).
- **`lib/__tests__/calculations.test.ts`**: +28 tests across all the above (boundaries, null-limit, over-limit, aggregate exclusion, alert counts). Suite now 379 passing.

### Badge ("notice when over")
- **`app/api/badges/route.ts`**: computes `creditAlerts` from accounts; response shape now `{ overdueBills, overBudget, creditAlerts }` (incl. the unauth/catch fallbacks).
- **`components/Sidebar.tsx`**: `BadgeCounts` gains `creditAlerts`; bumped the client cache key `nf_badges_cache` → `nf_badges_cache_v2` so older cached payloads don't suppress the new badge. Added a **Credit** nav item (CreditCard icon) to the desktop "Money" group and to `ALL_MOBILE_NAV` + `NAV_GROUP_OF`, both with `badgeKey: 'creditAlerts'` (amber tone via the existing non-overdue branch).

### Smart Credit Report page (`app/(app)/credit/page.tsx`, new + `loading.tsx`)
Client page (loads `/api/accounts`, builds the report client-side via `buildCreditReport`, `useAutoRefresh`):
- **Overall hero card**: big aggregate utilization %, status label, a utilization bar with a dashed **30% target marker**, and Balance / Limit / Available stats. Shows a "set your limits" prompt when no card has a limit.
- **Alert banner**: rose warning listing how many cards are above 30% (the notice), or an emerald all-clear when every card is under target.
- **Per-card rows**: util % + status chip, bar with target marker, available-to-spend, and **actionable paydown guidance** ("Pay $X to get under 30%", plus the path to the ideal 10%). Cards without a limit get an inline limit input; cards with one get inline edit — both POST the full account to `/api/accounts` (the route preserves `openingBalance`), optimistic with reconcile-on-failure.
- **"How to grow your credit score"** education card: 6 utilization-/history-focused tips.

### Accounts page integration (`app/(app)/accounts/page.tsx`)
- Add/Edit form shows a **"Credit limit ($)"** input only when type is `credit`; `handleSave` stores `creditLimit` (cleared when the type isn't credit). `EMPTY_FORM`/`openEdit` carry the field.
- Each credit-card row shows an inline utilization readout (color-coded by status) linking to `/credit`, or a "Set a limit to track utilization" link when unset.

### i18n
- **`locales/en.json` / `vi.json`**: added `nav.credit`; a full `credit.*` namespace (titles, overall card, statuses, alerts, paydown lines, 6 tips); and `accounts.creditLimit` / `accounts.utilization` / `accounts.setLimitHint`.

**Verification:** `npm run typecheck` clean; `npm test` 379/379 (+28); `npm run lint` 0 errors (only pre-existing `set-state-in-effect` warnings — the credit page's `load` effect is the same accepted pattern used by every data page); `npm run build` succeeds (29 routes incl. `/credit`). Visual check not run in-env (pages need a Google session).

---

## 2026-06-08 — Chart data correctness: adaptive currency axis formatter

**Goal:** Chart Y-axes were hardcoded to divide by 1000 (`$${(v/1000).toFixed(0)}k`), so any dataset under $1,000 collapsed every tick to "$0k" — the axis looked broken/static rather than scaling to the actual amounts. Fix all chart axis formatters so they reflect real values across magnitudes (cents-free), including negatives for net-worth charts that cross zero.

**Changes:**
- `lib/utils.ts` — Added `formatAxisCurrency(value)`: `>=1M` → `$1.2M`, `>=1k` → `$1.5k` (trailing `.0` trimmed, e.g. `$1k`/`$12k`), `<1000` → rounded `$250` (no cents). Handles negatives (`-$5k`). Distinct from `formatCompact` (which keeps cents below $1k and is used by the transactions summary cards — left untouched).
- `app/(app)/dashboard/DashboardCharts.tsx` — Imported `formatAxisCurrency`; replaced both hardcoded `tickFormatter={(v) => `$${(v/1000).toFixed(0)}k`}` (MonthlyBarChart YAxis line ~376, NetWorthTrendChart YAxis line ~590).
- `app/(app)/reports/page.tsx` — Removed the local `fmt()` helper (same `÷1000` blind spot, also never handled millions) and its `tickFormatter={fmt}`; now imports and uses `formatAxisCurrency` on the monthly cash-flow YAxis.
- `lib/__tests__/utils.test.ts` — New file: 5 tests covering small amounts (no `$0k`), no-cents rounding, thousands with `.0` trim, millions, and negatives.

**Notes:**
- Recharts is only used in those two files (`grep -rln recharts app components`), so all chart axes are now consistent.
- Recharts auto-scales the Y domain to the data already; the bug was purely the tick *label* formatter, not the domain.
- Tooltips still use full-precision `formatCurrency` (cents shown on hover) — only axis ticks use the compact form.
- Pre-existing lint warnings in DashboardCharts (unused `BarChart`/`AreaChart`/`Legend` imports, `set-state-in-effect`) are untouched and unrelated.

**Verification:** `npx tsc --noEmit` clean; `npm test` 6179/6179 passing (was 6174 + 5 new).

---

## 2026-06-08 — Dashboard/reports chart enhancements + chart accessibility (Groups A/B/C)

**Goal:** Follow-up batch after the axis-formatter fix. Three groups: (A) wire up the missing cash-flow chart + add a budget-vs-actual chart; (B) visual polish (pie center total, animated health ring, animated report bars); (C) accessibility (prefers-reduced-motion + aria-labels on all charts).

**Group A — chart data:**
- `app/(app)/dashboard/page.tsx` — Built `cashFlowData` (last 6 months income/expenses/net from the existing `monthlyTotals` map, reusing `MONTH_SHORT`); rendered a new "Cash Flow" Card (uses existing `dashboard.cashFlow`/`cashFlowSubtitle` locale keys + `BarChart3` icon) after the Net Worth Trend card. `MonthlyBarChart` was previously defined but never rendered. Also rendered `BudgetVsActualChart` above `BudgetBars` in the budget card. Imported both from `./DashboardCharts`.
- `app/(app)/dashboard/DashboardCharts.tsx` — New exported `BudgetVsActualChart`: horizontal grouped recharts BarChart (budget = grey track, spent = indigo, rose Cell when over budget), sorted by spend, height scales with category count, `return null` when `< 2` budgets (avoids a pointless single-bar chart). Complements (does not replace) the detailed `BudgetBars`.

**Group B — polish (all in DashboardCharts.tsx / reports/page.tsx):**
- `SpendingPieChart` — Added a center overlay showing `charts.total` + `formatCurrency(categoryTotal)` for the non-empty state (donut hole was empty before).
- `FinancialHealthScore` — Replaced the static `conic-gradient` ring with an animated framer-motion SVG ring (strokeDashoffset, same technique as `SavingsRateGauge`); `ringTrack` reused for the track circle.
- `reports/page.tsx` — Category breakdown bars now use `motion.div` animating width 0→pct (were static divs with a `transition-all` that never triggered).

**Group C — accessibility:**
- `components/MotionProvider.tsx` (new) — `'use client'` wrapper rendering `<MotionConfig reducedMotion="user">`; added around the app tree in `app/(app)/layout.tsx`. Makes ALL framer-motion animations honor the OS Reduce-Motion setting globally (sidebar, cards, gauges, progress bars).
- Recharts has its own animation system (not governed by MotionConfig), so each chart component now reads `useReducedMotion()` and passes `isAnimationActive={!reduced}` to Pie/Bar/Line/Area (DashboardCharts: SpendingPieChart, MonthlyBarChart, NetWorthTrendChart, BudgetVsActualChart; reports monthly cash-flow Bars). The animated SVG health ring and report bars also gate their `transition.duration` on `reduced`.
- aria-labels: every chart container changed to `<figure role="img" aria-label=...>` with a meaningful summary (pie → total, cash flow → income vs expenses, net worth → latest value, health → score/grade, reports cash flow → title).
- Removed the genuinely-unused `AreaChart` recharts import (was dead before); `BarChart`/`Legend` are now used by `BudgetVsActualChart`.

**Locales:** Added `charts.total`/`charts.budget`/`charts.spent` to `locales/en.json` & `vi.json`. (`dashboard.cashFlow`/`cashFlowSubtitle` already existed.)

**Notes:**
- `BudgetVsActualChart` intentionally duplicates the budget data shown by `BudgetBars` (one gives cross-category comparison, the other per-category detail). Flagged to the user in case they prefer only one.
- Recharts auto-scales chart domains to data already; combined with the earlier `formatAxisCurrency`, small datasets now render correctly.

**Verification:** `npx tsc --noEmit` clean; `npm run lint` 0 errors (only pre-existing `set-state-in-effect` + unused-import warnings unrelated to this work); `npm test` 6179/6179 passing; `npm run build` compiled successfully (27/27 pages).

---

## 2026-06-08 — Quick Add transfers + Top Merchants bar chart (Group D #6, #7)

**Goal:** (#6) Let users log transfers from the dashboard Quick Add (previously expense/income only); (#7) replace the reports Top Merchants text list with a horizontal bar chart. (Group D #9 sidebar work was explicitly descoped by the user.)

**#6 — Transfer in Quick Add (`app/(app)/dashboard/QuickAddTransaction.tsx`):**
- Mirrors the existing transactions-page transfer model (no API/type changes — `Transaction.toAccount` + `type:'transfer'` already supported; the POST is identical to what the transactions page already does).
- `EMPTY_FORM` gains `toAccount: ''`.
- Toggle expanded to 3-way (expense/income/**transfer**), transfer styled blue to match the transactions page.
- `handleTypeChange('transfer')` sets `category: 'Transfer'`.
- Fields are now transfer-aware: category hidden for transfers; account select relabeled "From Account" (`transactions.fromAccount`); a "To Account" select (`transactions.toAccount`) appears, its options excluding the chosen from-account.
- `handleSave` builds the transfer tx (`category:'Transfer'`, `account`=from, `toAccount`=to) and requires both accounts; Save button disabled until amount + both accounts set.
- Used existing `common.transfer` label (the stale `quickAdd.transferLabel` key still literally reads "None" — left untouched, not used).

**#7 — Top Merchants horizontal bar chart (`app/(app)/reports/page.tsx`):**
- Replaced the ranked text list with a vertical-layout recharts `BarChart` (merchant on Y, spend on X via `formatAxisCurrency`, indigo bars). Sorted descending so rank is implicit.
- Custom `Tooltip content` shows merchant name + `formatCurrency(total)` + `count` (`reports.transactions`) — the per-merchant count that the list used to show inline now lives in the tooltip (chosen option A).
- YAxis `tickFormatter` capitalizes + truncates long names to 14 chars. Height scales with merchant count. Inherits Group C treatment: `<figure role="img" aria-label>` + `isAnimationActive={!reduced}` + `!ready` skeleton.

**Notes:**
- No locale keys added — all needed keys (`transactions.fromAccount/toAccount`, `common.transfer/selectPlaceholder`, `reports.topMerchants/transactions`) already existed.
- Group D #9 (sidebar user info + collapse) intentionally NOT implemented per user.

**Verification:** `npx tsc --noEmit` clean; `npm run lint` 0 errors (pre-existing warnings only); `npm test` 6179/6179 passing; `npm run build` compiled successfully (27/27 pages).

---

## 2026-06-08 — Sidebar/nav redesign: section groups + persistent Quick Add (desktop + mobile)

**Goal:** Make the nav scannable and give quick-add a persistent home on every page (was dashboard-only). Mobile-first app, so both the desktop sidebar and the mobile bottom bar were redesigned together. (Decision: static group labels, NOT collapsible accordions — only 9 items, 1 click to anything.)

**`app/(app)/dashboard/QuickAddTransaction.tsx`:**
- Replaced `isFab?: boolean` prop with `variant?: 'header' | 'fab' | 'sidebar' | 'navFab'` (default 'header'). New triggers: `sidebar` = full-width filled indigo "+ Quick Add" button; `navFab` = raised circular center "+" for the mobile bottom bar (`-mt-7`, shadow).
- `accounts` prop is now optional. When omitted (sidebar / bottom-bar usage) it lazily fetches `/api/accounts` the first time the modal opens (nav stays mounted across routes, so ~once per session). When provided it stays in sync via effect. Account dropdowns only render `a.name`, so no stale-balance concern.

**`components/Sidebar.tsx` (rewritten):**
- Desktop `Sidebar`: logo → full-width `<QuickAddTransaction variant="sidebar" />` → grouped nav (OVERVIEW: Dashboard, Reports · MONEY: Accounts, Transactions, Paychecks · PLAN: Savings, Bills, Planning) with subtle uppercase labels → Settings + Sign out pinned at the bottom (border-top). `aside` is now `h-screen sticky top-0` with the nav region `flex-1 overflow-y-auto` so the footer pins and only the list scrolls on short viewports. Kept the `layoutId="sidebar-active"` animated pill (extracted to a `renderLink` helper). Settings moved out of the groups to the pinned footer.
- Mobile `MobileNav`: bottom bar is now **2 nav · raised center "+" (navFab) · 1 nav · More** (`primaryNav = slice(0,3)`, was 4). The "More" slide-up sheet groups its overflow items by section using `NAV_GROUP_OF` + `MORE_GROUPS` (Overview/Money/Plan/System labels, `grid-cols-4`). Customize sheet divider moved from index 4→3 and hint switched to `nav.firstThreeItems`. Extracted `renderBottomItem` / `renderMoreItem` helpers.
- Typed the nav data: `NavItem` type, `NAV_GROUPS`, `SETTINGS_ITEM`, `ALL_MOBILE_NAV: NavItem[]`. Imports `QuickAddTransaction` from `@/app/(app)/dashboard/QuickAddTransaction` and `type LucideIcon`.

**`app/(app)/dashboard/page.tsx`:** Removed the now-duplicate dashboard quick-add — the desktop header `<QuickAddTransaction>` button and the mobile floating FAB (plus the import). Quick-add is global in the nav now. `accounts` is still used by the dashboard calculations.

**Locales:** Added `nav.groupOverview/groupMoney/groupPlan/groupSystem` and `nav.firstThreeItems` to en/vi. (`nav.firstFourItems` left in place, now unused.)

**Notes:**
- Descoped per user: sidebar user-info block + desktop collapse (old item #9).
- Modal is a `fixed z-[200]` overlay, so embedding the trigger inside the nav flex doesn't affect layout.

**Verification:** `npx tsc --noEmit` clean; `npm run lint` 0 errors (pre-existing warnings only); `npm test` 6179/6179 passing; `npm run build` compiled successfully (27/27 pages).

---

## 2026-06-08 — Client-side stale-while-revalidate cache (instant section switches)

**Goal:** Switching sections visibly reloaded every number — each `'use client'` page set `loading=true`, flashed skeletons, and refetched `/api/*` on mount even though the API routes already serve from a server-side memory cache (`lib/cache.ts`). The network round trip + skeleton flash happened on every navigation. Fix: a shared client cache so revisiting a section renders cached numbers immediately and only revalidates in the background.

**New `lib/client/store.ts`:** stale-while-revalidate cache over the batch resources, mirroring the existing `useCategories`/`Sidebar` sessionStorage pattern but generalized.
- Module-memory `Map` (survives client-side navigation) + a `sessionStorage` mirror (survives full reload), both keyed by `BatchKey`.
- `peekCache(keys)` — synchronous read used to seed a page's initial state (returns null unless ALL requested keys are present, so a partial cache still shows the skeleton once).
- `ensureResources(keys, { force, ttl })` — fetches only missing/stale keys (or all on `force`), dedupes concurrent fetches per-key, returns latest cached values. Default TTL 30s (a revalidation throttle, not a correctness boundary).
- `invalidateClientCache(...keys)` — drops keys (no args = clear all) and notifies subscribers.
- `installCacheInvalidation()` — one-time global guard: monkeypatches `window.fetch` so that after any **successful mutating** request to `/api/*` (non-GET/HEAD, excluding `/api/auth`) the whole client read-cache is dropped. This keeps every page correct after a write without each mutation handler knowing about the cache. Idempotent, browser-only.
- Test seams: `__setFetcherForTests`, `__resetCacheForTests`. Fetcher defaults to `loadBatch`.

**New `components/CacheSync.tsx`:** tiny `'use client'` component that calls `installCacheInvalidation()` in a mount effect; rendered once inside `app/(app)/layout.tsx` (inside `MotionProvider`).

**Page adoption** (read path → `ensureResources`, initial state seeded via `peekCache`, `loading` initial = `peekCache(...) === null`, background re-syncs `force` past the cache): `credit`, `accounts`, `savings`, `transactions`, `planning`, `paychecks`, `reports`, `bills`.
- `load` gained an optional `force = false` param; `useAutoRefresh`/`usePullToRefresh` now call `() => load(true)`; error-retry / manual-refresh buttons changed from `onClick={load}` to `onClick={() => load(true)}` (forces fresh + avoids passing the boolean-param fn straight to an event handler).
- Removed now-redundant `setLoading(true)` at the top of `load` in pages that had it (savings/paychecks/reports) so background refreshes don't reflash the skeleton — the initial seed governs the first paint.
- Extracted `sortTransactions()` helper in the transactions page (reused by the `peekCache` seed and `load`).
- The dashboard is a server component (`force-dynamic`, its own `cachedOrFetch`) so it is intentionally left as-is.

**New `lib/__tests__/store.test.ts`:** 9 tests — fetch-only-missing, dedupe concurrent, force refetch, `peekCache` all-or-nothing, invalidate (single + clear-all), TTL freshness, subscriber notify/unsub.

**Verification:** `npx tsc --noEmit` clean; `npm run lint` 0 errors (pre-existing warnings only); `npm test` 400/400 passing (was 391, +9 store tests).

---

## 2026-06-08 — Smart Payment Allocation Simulator (credit page)

**Goal:** A budget-aware payment planner that beats generic avalanche/snowball: type how much you can pay and NovaFi splits it to maximize the immediate credit-score win — clearing the most cards above the 30% utilization cap first, since per-card spikes do the most score damage.

**`lib/calculations.ts` — `allocateSmartPayment(accounts, budget)`:**
- Considers only credit accounts with a known limit and a positive balance; aggregate denominator (overall util) still spans every limited card (mirrors `buildCreditReport`).
- Phase 1: eliminate >30% spikes, **cheapest-fix-first** (sorts by paydown-to-30%) so the most spikes are cleared per dollar.
- Phase 2: push remaining budget toward the <10% ideal, cheapest-first.
- Phase 3: any leftover goes to the largest remaining balance (general paydown), never exceeding what's owed; true surplus is reported as `leftover`.
- Returns `PaymentPlan`: `allocations` (cards that get a payment, biggest first), `allCards`, `totalPaid`, `leftover`, `spikesBefore/After`, `overallUtilBefore/After`. New exported types `PaymentAllocation`, `PaymentPlan`.
- New tests in `lib/__tests__/calculations.test.ts` (`allocateSmartPayment` describe, 6 cases): ignores ineligible cards, cheapest-spike-first, clear-then-push-to-ideal, never overpays + leftover, overall util before/after, zero-budget no-op.

**`app/(app)/credit/page.tsx`:** new `SmartPaymentPlanner` + `PlannerRow` components, rendered between the per-card list and the tips card (only when `report.totalBalance > 0`). A text/decimal input drives a `useMemo(allocateSmartPayment)`; shows a headline outcome (all spikes cleared / reduced N→M / pushing toward ideal / nothing-cleared-yet), before→after stat chips for spikes and overall utilization, and a per-card split with a before→after utilization bar. Pure display — all logic is in the calc layer. Added `Calculator` lucide icon import.

**Locales:** added `credit.sim*` keys to en/vi (`simTitle`, `simSub`, `simInputLabel`, `simPlaceholder`, `simPrompt`, `simRecommended`, `simPay`, `simArrow`, `simSpikesLabel`, `simOverallLabel`, `simAllClear`, `simReduced`, `simTowardIdeal`, `simLeftover`, `simNothing`).

**Verification:** `npx tsc --noEmit` clean; `npm run lint` 0 errors (pre-existing warnings only); `npm test` 406/406; `npm run build` compiled successfully.

---

## 2026-06-08 — Automated Limit Increase Advisor (credit page)

**Goal:** For a high-utilization card with a solid payment record, tell the user the exact limit increase to request so utilization dilutes to a healthy 15% — no cash spent. "Solid payment history" is inferred from the ledger (per the chosen approach).

**`lib/calculations.ts`:**
- `assessCardPaymentHistory(card, transactions, today)` → `CardPaymentHistory { payments, monthsWithPayment, solid }`. A card payment = a `transfer` with `toAccount === card.id` and `amount > 0` (the model that reduces a debt balance); charges/cash-advances are excluded. `solid` = ≥3 payments across ≥3 distinct months within a 12-month lookback.
- `buildLimitIncreaseAdvisories(accounts, transactions, today)` → `LimitIncreaseAdvice[]`. For each credit card with a limit, util > 30% (`CREDIT_UTIL_TARGET`), and a solid history: recommends the smallest **$100-rounded** limit that dilutes utilization to ≤15% (`LIMIT_ADVISOR_TARGET`), with `increase`, `resultingUtil`, and the `history`. Skips cards with no limit, at/under 30%, or without the history.
- New exports: `LIMIT_ADVISOR_TARGET`, `assessCardPaymentHistory`, `buildLimitIncreaseAdvisories`, types `CardPaymentHistory`/`LimitIncreaseAdvice`. 8 new tests (payment detection, solid/not-solid, lookback window, recommendation math, skip conditions).

**`app/(app)/credit/page.tsx`:** credit page now also loads `transactions` (via `ensureResources(['accounts','transactions'])`, seeded from cache) to feed the advisor. New `LimitAdvisorCard` rendered above the planner when `advisories.length > 0`; per card it shows the current utilization chip, an "Ask {bank} for a {amount} limit increase" headline (generic when no institution), the new limit, the utilization before→after, and the payment record backing the recommendation. Imports `buildLimitIncreaseAdvisories`/`creditUtilStatus` and the `Transaction` type.

**Locales:** added `credit.adv*` keys to en/vi (`advTitle`, `advSub`, `advAskBank`, `advAsk`, `advNewLimit`, `advDilute`, `advRecord`).

**Verification:** `npx tsc --noEmit` clean; `npm run lint` 0 errors; `npm test` 414/414; `npm run build` compiled successfully (29/29 pages).

---

## 2026-06-08 — Statement Date Arbitrage banner (credit page)

**Goal:** Promote the existing "pay before your statement closes" nudge (previously only a small per-card chip) into a prominent, aggregated, time-sorted flag, since the bureau reports the balance on the closing date and the action is time-sensitive.

**`lib/calculations.ts` — `buildStatementArbitrage(accounts, today, withinDays=5)`** → `StatementArbitrageItem[]`. For each credit card with a limit whose statement closes within `withinDays`, returns the single most useful pre-close payment: paydown to the 30% cap when over it, otherwise toward the 10% ideal. Skips cards with no statement day, closing beyond the window, or already at/under the relevant target. Sorted soonest-closing first. New type `StatementArbitrageItem`. 5 new tests (over-cap targets 30, under-cap targets 10, window/no-stmt-day exclusion, already-ideal skip, sort order).

**`app/(app)/credit/page.tsx`:** new `StatementArbitrageCard` amber banner rendered between the all-clear/over-target alert and the per-card list when `arbitrage.length > 0`; each line reads "{card} closes in {days} day(s): pay {amount} to report under {pct}%" (special-cased for "closes today"). Imports `buildStatementArbitrage` + `StatementArbitrageItem`.

**Locales:** added `credit.arbTitle/arbSub/arbItem/arbItemToday` to en/vi.

**Verification:** `npx tsc --noEmit` clean; `npm run lint` 0 errors; `npm test` 419/419; `npm run build` compiled successfully.

---

## 2026-06-08 — APR field + Balance-Transfer Optimizer (credit page)

**Goal:** Identify debt on high-interest cards and quantify the savings of moving it to a 0%/low-APR card. Requires a new optional `apr` field on credit accounts.

**Schema (`apr`, account column L):**
- `types/index.ts`: `Account.apr?: number` (percent; 0 is a real 0% APR).
- `lib/sheets.ts`: extended all four `Accounts!A2:K200` ranges to `A2:L200` (getAccounts, dashboard core ranges, legacy combined reader, BATCHABLE_SHEETS); `rowToAccount` reads column L; `upsertAccount` writes `account.apr ?? ''` (and its vestigial deleteRowById col arg bumped K→L). `deleteRowById` deletes the whole row, so no other delete change needed.
- `lib/auth.ts`: the provisioning header for Accounts was stale (stopped at `opening_balance`); updated to the full 12 columns incl. `credit_limit`, `statement_day`, `apr` for newly provisioned sheets.

**Accounts form (`app/(app)/accounts/page.tsx`):** added an APR input next to Credit limit (credit cards only); `EMPTY_FORM`, `openEdit`, and `handleSave` carry `apr`. handleSave now also **preserves `statementDay`** from the edit target (the API only self-maintains `openingBalance`, so the form previously wiped statementDay — fixed) and clears both off non-credit types.

**`lib/calculations.ts` — `buildBalanceTransferAdvice(accounts, introMonths=12)`** → `BalanceTransferAdvice[]`. Sources = credit cards with `apr` set, `apr > HIGH_APR_THRESHOLD` (15), and a balance, worst-APR-first. Destination pool = available room on cards with `apr <= LOW_APR_DEST_THRESHOLD` (5); room is allocated worst-APR-first and capped per card. Each entry reports monthly/annual interest cost, transferable amount, best destination name (or null → hypothetical 0% card), and interest saved over the intro window. New consts/types exported. 5 new tests.

**`app/(app)/credit/page.tsx`:** new `BalanceTransferCard` rendered after the planner when advice exists — per card: APR chip, interest cost line, and the move/save recommendation (real destination vs hypothetical 0% card). Imports `buildBalanceTransferAdvice` + `BalanceTransferAdvice`.

**Locales:** `accounts.apr` and `credit.bx*` keys added to en/vi.

**Verification:** `npx tsc --noEmit` clean; `npm run lint` 0 errors (27 pre-existing warnings, unchanged count); `npm test` 424/424; `npm run build` compiled successfully.

---

## 2026-06-08 — Ghost Subscription & Price-Creep Detector + Dynamic Budget Reallocation + parallel CI

**Ghost Subscription & Price-Creep Detector**
- The bills page already had an untested local `detectSubscriptions` (recurring detection only). Consolidated onto a tested calc-layer `detectSubscriptions(transactions, today)` in `lib/calculations.ts` and enriched the output. Groups expense txs by a normalized merchant key (strips card digits/dates/punctuation and `com`/`www` domain noise); requires ≥2 charges across ≥2 distinct months with amounts within a 1.5× max/min band (so groceries don't register). Returns per subscription: merchant (most common original description), category, monthlyAmount (latest), firstAmount, occurrences, months, first/last date, priceIncrease + pct, `hasPriceCreep`, and `isActive` (charged within 45 days). New type `Subscription`. 5 tests.
- `app/(app)/bills/page.tsx`: removed the local detector/type; `SubscriptionTracker` now uses the calc version (memoized), the monthly headline counts only active subs, and each row shows a **price-creep** badge (`↑ {amount} ({pct}%)`) and a **ghost** badge for stale ones (dimmed). Added `bills.subPriceCreep`/`bills.subGhost` locale keys + `TrendingUp` icon.

**Dynamic Budget Reallocation**
- `lib/calculations.ts`: `suggestBudgetReallocations(budgets, transactions, today, windowMonths=3)` → `BudgetReallocation[]`. Averages each budgeted category's spend over the last N **complete** months (current partial month excluded); suggests an increase when avg exceeds the budget by >10% in ≥2/3 of months, a decrease when avg is <90% in ≥2/3 of months; suggested budget is the average rounded to $5; sub-$5 deltas dropped; sorted by |delta|. Also added `denormalizeMonthlyBudget` (inverse of normalizeMonthlyBudget) so a monthly suggestion can be written back in the budget's native period. New type `BudgetReallocation`. 6 tests (incl. denormalize).
- `app/(app)/planning/page.tsx`: `reallocations` memo + `applyReallocation` (optimistic POST to `/api/budgets` with the denormalized amount, reconcile on failure). New `BudgetRealityCard` rendered between Budgets and Goals when suggestions exist — per row: direction icon, over/under copy, current→suggested, and a one-tap **Apply**. Added `planning.realloc*` locale keys.

**CI parallelization (`.github/workflows/ci.yml`)**
- Split the single sequential `test` job (lint → typecheck → test) into three independent jobs (`lint`, `typecheck`, `test`) that run in parallel, each with its own checkout + npm cache. Switched `npm install` → `npm ci` for reproducible installs, and added a `concurrency` group (`cancel-in-progress`) so a quick re-push cancels superseded runs.

**Verification:** `npx tsc --noEmit` clean; `npm run lint` 0 errors (27 pre-existing warnings, unchanged); `npm test` 435/435 (was 424, +11); `npm run build` compiled successfully.

---

## 2026-06-08 — Category split (split one expense across categories) — SHIPPED (branch claude/intelligent-dirac-t0g3xm)

Implemented the previously-deferred category split, per the agreed separate-rows +
`splitGroupId` design. User chose BOTH entry points: add-flow split AND split an
existing expense. **Distinct from the people-split** (`Split`/lib/splits.ts) — kept
fully separate (and hit the warned-about name collision: existing
`openSplitExpense`/`openEditSplitGroup` are people-split fns, so the new ones are
`openCatSplitExpense`/`openEditCatSplit`).

- `types/index.ts` — `Transaction.splitGroupId?: string`.
- `lib/tx-split.ts` (NEW, pure, 12 tests in `lib/__tests__/tx-split.test.ts`):
  `splitLineAmount`, `splitLinesTotal`, `isCompleteLine`, `validateSplit`
  (≥2 complete lines, no half-entered lines, optional locked-total match within a
  cent), `buildSplitTransactions` (shared date/desc/account/createdAt, type expense,
  same groupId), `groupLedgerItems` (folds rows sharing splitGroupId into one group
  item; a 1-survivor group renders as a single).
- `lib/sheets.ts` — **Transactions column J = splitGroupId**. All `A2:I`→`A2:J`
  (getTransactions, both batchGets, loadBatch). `rowToTransaction` + both batchGet
  tx mappers read `r[9]`. New `transactionRow()` serializer (shared) + `addTransactions()`
  (one append, N rows = atomic split write). add/update/delete bound `'I'`→`'J'`.
- `app/api/transactions/route.ts` — POST now branches: `{ splits, replaceId?,
  replaceGroupId? }` reverses+deletes the replaced row/group, appends the new rows,
  applies each to balances (so a locked-total split nets zero balance change).
  DELETE accepts `{ groupId }` to remove a whole group. Single-tx paths unchanged.
- `app/(app)/transactions/page.tsx`:
  - State: `splitMode`, `splitShared {date,description,account}`, `splitLines`,
    `splitReplace {id?|groupId?, total}`, `expandedTxSplits`. Module-level `txSort`
    extracted (reused by inserts/edits/splits).
  - Entry points: "Split into categories" button in the add/edit modal (expense,
    non-managed) → `openNewSplit` / `openCatSplitExpense(editTarget)`; a per-row
    Split icon on eligible expense ledger rows → `openCatSplitExpense(tx)`; edit a
    group → `openEditCatSplit`. New **split editor Modal** (shared fields + N
    category/amount lines + live total/remaining; save disabled until valid).
  - Ledger list view groups via `groupLedgerItems`; split groups render as a new
    `SplitGroupRow` (collapsed: merchant + "N-way split" + combined total; expand to
    per-category lines; edit re-opens editor; swipe deletes the whole group with undo).
  - `handleSaveCatSplit`... (named `handleSaveSplit`), `handleDeleteSplitGroup`
    (+ `restoreSplitGroup` undo), optimistic with authoritative-accounts response.
- i18n (en + vi): `transactions.splitByCategory/editSplit/splitHint/splitLines/
  addSplitLine/splitTotal/saveSplit/splitUnderBy/splitOverBy/splitMustMatch/
  toastSplitSaved/confirmDeleteSplit`.
- `lib/auth.ts` — refreshed stale new-spreadsheet header rows for Transactions
  (now to_account/created_at/split_group_id) and Bills (+split_participants/variable).

Why it's low-regression: every split is a normal expense row, so budgets, pie,
reports, health score, account balance and Money Calendar all keep working unchanged;
only the ledger LIST view collapses the group for display.

Verification: `tsc` clean, `eslint` 0 errors, `vitest` 364/364 (was 352), `next build` OK.

---

## 2026-06-08 — Flexible bills: variable-amount + one-time (branch claude/intelligent-dirac-t0g3xm)

User asked for "flexible bills" — variable amount each cycle (energy/gas) and a
one-time non-recurring payment. Both shipped.

- `types/index.ts` — `Bill.frequency` union gains `'once'` (non-recurring); added
  optional `variable?: boolean`.
- `lib/sheets.ts` — new **column L** = `variable`. Read range `Bills!A2:K200` →
  `A2:L200` (all 4 sites: `getBills`, both batchGets, loadBatch registry).
  `rowToBill` reads `r[11] === 'true'`; `upsertBill` appends `String(bill.variable
  ?? false)` and its delete `_lastCol` bumped `'K'`→`'L'` (cosmetic — arg unused).
- `app/(app)/bills/page.tsx`:
  - `nextDueAfter` `'once'` case = no advance. `FREQUENCY_LABELS` + the
    monthly-equivalent `m` map (`once: 0`, so one-time bills don't inflate the
    monthly recurring total) — both `Record<Bill['frequency'],…>` so TS enforced
    completeness. `EMPTY_FORM` + `openEdit` + `handleSave` carry `variable`.
  - `advanceBillDue(bill, paidAmount?)` rewritten: a `'once'` bill is **deactivated**
    (`isActive:false`) instead of rolled forward; a **variable** bill that is NOT
    split has its `amount` estimate refreshed to the actual `paidAmount` on pay
    (split bills excluded — there `paidAmount` is only your share). Called from
    `handleRecordPayment` with `tx.amount`.
  - Form: new "Variable amount" checkbox (Gauge icon) under the freq row; amount
    label switches to "Estimated Amount" when variable. One-time is just a freq
    option. Pay modal shows an indigo variable hint. Bill cards (active + paused)
    prefix the amount with `~` when variable.
- i18n (en + vi): `common.oneTime`; `bills.variableAmount/variableAmountDesc/
  variableAmountHint/estimatedAmount/variablePayHint`.

Note: the **Pay** modal already let you enter any amount per payment, so variable
amounts worked at pay-time before — this adds the estimate semantics + one-time.

Verification: `tsc` clean, `eslint` 0 errors, 352/352 tests.

---

## 2026-06-08 — Dark-mode toggle relocated to NovaFi header + budget-bar rollover fix (branch claude/intelligent-dirac-t0g3xm)

Two user-reported items from the enhancement batch (split + flexible-bill items
handled separately/discussed).

**1. Dark-mode toggle now lives on the NovaFi brand header (was per-page).**
- `components/Sidebar.tsx` — imported `ThemeToggle`; added it to the desktop
  sidebar logo row (`ml-auto`, `w-9 h-9`, after the "NovaFi / Wealth management"
  block) and to `MobileHeader` (right edge of the sticky top bar next to the
  NovaFi logo). So the toggle is anchored to the brand header on both layouts.
- `components/ui/PageHeader.tsx` — removed both `ThemeToggle` instances (mobile
  title-row + desktop control cluster) and the import. The right-hand control
  wrapper now renders **only when `action` is provided** (`{action && (<div …>)}`),
  dropping the prior `action ? … : 'hidden md:flex'` branch that only existed to
  host the toggle. Pages without an action no longer emit an empty cluster.
- `app/(app)/settings/page.tsx` — removed the **legacy** dark-mode `ToggleRow`
  (Dashboard Preferences card) plus its now-dead `darkMode` state, the
  `localStorage` init `useEffect`, and `toggleDarkMode()`. The header toggle and
  the (removed) Settings toggle always shared the same source of truth
  (`.dark` class + `nf_theme`), so nothing else changes. `settings.darkMode` /
  `settings.darkModeDesc` locale keys are now unused but left in place (inert).

**2. Budget-vs-Actual bar chart showed 0 "Spent" for rollover-only categories.**
- Repro: Shopping was over budget purely from last month's carried-over overspend
  (this-month actual spend = $0, rolledOver = full usage). The
  `BudgetVsActualChart` (`app/(app)/dashboard/DashboardCharts.tsx`) plotted raw
  `b.spent`, so its "Spent" bar was 0-length even though the BudgetBars detail
  cards + Planning page (which use `usage = spent + rolledOver`) correctly showed
  it over budget.
- Fix: chartData `spent` is now `b.spent + (b.rolledOver ?? 0)` (effective spent),
  matching BudgetBars/Planning. The over-budget Cell color (`d.spent > d.budget →
  rose`) and the sort now key off effective spent too, so the bar and color agree.

Verification: `tsc` clean, `eslint` 0 errors (26 pre-existing warnings), 352/352 tests.

---

## 2026-06-08 — NEXT SESSION: Transaction split (category split) — agreed design

**✅ DONE — shipped on branch claude/intelligent-dirac-t0g3xm (see the "Category
split — SHIPPED" entry above).** Original design note kept below for reference.

Deferred to next session by user decision (this session already shipped 5
features). **Agreed storage approach: separate rows + group ID** (NOT a single
row with a JSON splits column).

Plan when picked up:
- Schema: add a new `splitGroupId` column (J) to the `Transactions` sheet. Each
  split is a normal transaction row (its own category + amount) sharing the same
  `splitGroupId`. Update `lib/sheets.ts` ranges `A2:I` → `A2:J`,
  `rowToTransaction`, `addTransaction`, `updateTransaction`, and the delete
  column bound (`I` → `J`). Add `splitGroupId?: string` to `types/index.ts`
  `Transaction`.
- Why this approach: every existing category/total aggregation (dashboard pie,
  budgets, reports, health score, account balance, Money Calendar) keeps working
  unchanged because each split is just a normal transaction. Lowest regression
  risk.
- UI: a "Split" mode in the add-transaction flow (transactions page; consider
  QuickAddTransaction too) — enter N category+amount lines that must sum to the
  receipt total; write all rows atomically (one append with multiple values).
  Ledger groups rows by `splitGroupId` into one expandable entry; edit/delete
  operate on the whole group. Keep account-balance reconciliation correct
  (sum of splits = receipt total, already naturally handled).
- Tests: split-sum validation, grouped display, group delete restores balance.
- Watch out: existing rows have no column J (treat missing as ''); the existing
  *people* "Split Expense"/`Split` category feature is unrelated — don't conflate.

---

## 2026-06-08 — Money Calendar follow-up: restore + reword no-spend days (branch claude/blissful-einstein-CH02F)

User check: confirmed today's expense still counts in the calendar (today is
`isToday`, not `isFuture` which is strictly `date > todayIso`), and the 🔥
no-spend *streak* badge (`dashboard.noSpendStreak`, in the greeting header) was
never affected. The Money Calendar rewrite had, however, dropped the old footer
line "{n} no-spend days this month". Restored it as a subtle centered line under
the Income/Spent/Net summary (only when `noSpendDays > 0`), recomputed in the
component (`d.total <= 0 && d.date <= todayIso`). Reworded the copy to sound more
natural: `heatmap.noSpendDays` → "{n} spend-free days so far this month" (EN) /
"{n} ngày không tiêu đồng nào trong tháng" (VI).

---

## 2026-06-08 — Dashboard "Money Calendar" (spending heatmap → full month calendar) (branch claude/blissful-einstein-CH02F)

Per user request: fold everything for the month into one calendar — spending,
income, and bills due (past + upcoming) — with an at-a-glance income/expense
notice. Enhanced the existing spending heatmap rather than adding a new page.

- `app/(app)/dashboard/SpendingHeatmap.tsx` — `HeatmapDay` now carries
  `income?` and `bills?: {name, amount}[]` alongside `total` (expense, still
  drives the heat tint). Each cell shows up to two marker dots: emerald = income
  that day, amber = bills due. Footer is now dual-mode: with a day selected it
  lists that day's spent / income / each bill (name + your-share amount); with
  nothing selected it shows three summary stats for the month — Income / Spent /
  Net (indigo when ≥0, rose when negative). Added a marker legend
  (income · bills due · less→more heat). New `DetailRow` + `SummaryStat`
  subcomponents. Dropped the old no-spend-days footer line (`heatmap.noSpendDays`
  key now unused but left in place).
- `app/(app)/dashboard/page.tsx` — calendar data build now also aggregates
  `dailyIncome` (income transactions) and `dailyBills` (active bills whose
  `nextDue` is in the current month, `myBillShare(b)` for split bills), and
  passes them through `heatmapDays`.
- i18n: `heatmap.income/spent/net/billsDue` (en + vi); retitled the card
  `dashboard.spendingCalendar` → "Money Calendar" / "Lịch tài chính" with a new
  subtitle "Spending, income & bills by day".

Verification: `tsc` clean, `eslint` 0 errors, `next build` succeeds, 352/352 tests.

---

## 2026-06-08 — Annual report export: CSV + PDF (branch claude/blissful-einstein-CH02F)

The Reports page (full-year analytics) had no export — CSV existed only on the
Transactions page (current-month ledger, `lib/csv.ts`). Added a full-year export
distinct from that ledger export.

- `lib/report-export.ts` (pure, unit-tested):
  - `reportToCsv(data)` — multi-section RFC-4180 CSV: Summary, Monthly Breakdown
    (with per-month Saved + totals row), Spending by Category (with % share),
    Top Merchants. Plain 2-decimal numbers (no currency symbol) for spreadsheets.
  - `reportToHtml(data, labels)` — self-contained, print-ready HTML doc (brand
    header w/ icon, KPI cards, tables; `@media print` page-break rules). HTML-
    escapes user-controlled category/merchant names.
  - Types: `ReportExportData`, `ReportLabels`.
- `app/(app)/reports/page.tsx` — CSV + PDF buttons in the PageHeader action row
  (next to the year selector + refresh; disabled when the selected year has no
  data). CSV downloads via Blob with a UTF-8 BOM (Excel reads localized names).
  PDF renders the HTML into an off-screen iframe and calls `print()` so the user
  can "Save as PDF" — no PDF library, no navigation. Reuses existing `reports.*`
  i18n labels; added `reports.annualReport/generatedOn/exportCsv/exportPdf/
  exportCategory/exportAmount/exportShare/exportMerchant/exportVisits` and
  `common.refresh` (en + vi).
- `lib/__tests__/report-export.test.ts` — 6 tests (section presence, decimal
  formatting, per-month saved + totals, category share %, HTML doc + escaping).

Note while surveying the backlog: **net worth projection is already implemented**
(`calcNetWorthProjection`, 6 months forward, dashed projected series in
`NetWorthTrendChart` via the `projection` prop) — no work needed.

Verification: `tsc` clean, `eslint` 0 errors, `vitest` 352/352 (was 346).

---

## 2026-06-08 — PWA installability + brand icon redesign (branch claude/blissful-einstein-CH02F)

**PWA (home-screen install, no push yet — push deferred until the recurring-
transaction notifications discussion).** Followed the Next 16 PWA guide in
`node_modules/next/dist/docs/01-app/02-guides/progressive-web-apps.md`.
- `public/manifest.json` upgraded from a single SVG icon to real PNG icons
  (192, 512, maskable-512) plus the SVG; added `scope: "/"`.
- PNG icons generated from `public/icon.svg` with **sharp** (already a dep). The
  maskable variant composites the logo at 76% on a `#0B3B62` field so it survives
  circular/squircle masking. Re-runnable via a throwaway script (not committed).
- `public/sw.js` — service worker. Strategy: `/api/*` never handled (always live,
  never cached financial data); navigations = network-first → cache → offline
  shell; static assets (`/_next/static`, images, fonts, manifest) =
  stale-while-revalidate. `VERSION` constant gates cache invalidation.
- `public/offline.html` — branded offline fallback (inline CSS, dark-mode aware).
- `components/PWA.tsx` — client component mounted in `app/(app)/layout.tsx`.
  Registers the SW (production only, to avoid stale dev caches), captures
  `beforeinstallprompt` for a custom Install button on Chromium, and shows a
  Share→Add-to-Home-Screen hint on iOS (which has no programmatic install).
  Hidden when already standalone or after dismissal (`nf_pwa_dismissed`).
  i18n: new `pwa.*` keys in en + vi.
- `next.config.ts` — `headers()` for `/sw.js`: correct Content-Type, `no-cache`,
  and `Service-Worker-Allowed: /` so the SW can control the whole origin.

**Icon redesign ($5000 brief — "creative & unique").** Replaced the old crown
mark with a **"rising nova"**: a white→silver growth ribbon arcing up-right into a
glowing golden four-point nova starburst (with two twinkles), on a deep
indigo→royal-blue→azure squircle with a glassy top sheen. Reads as finance
(growth curve) + "Nova" (star) and unifies with the app's indigo accent.
- `public/icon.svg` — new master art (rounded-rect clip, gradients, glow/soft-
  shadow filters).
- `app/icon.svg` — synced copy (App Router uses this for the browser-tab icon).
- `app/favicon.ico` — regenerated (16/32/48 PNG-payload ICO via a small encoder).
- `public/icon-192/512`, `icon-maskable-512`, `apple-touch-icon.png` — re-rendered.
- `components/LogoMark.tsx` — in-app sidebar/header logo ported to the new mark
  (JSX/camelCase SVG, `lm-` prefixed ids).
- `app/layout.tsx` — `apple-touch-icon` now points to the PNG; `theme-color` meta
  aligned to `#4f46e5` (was `#1568a3`, mismatched the manifest).

Verification: `tsc` clean, `eslint` 0 errors, `next build` succeeds.

---

## 2026-06-08 — Header dark-mode toggle + Health Score help tooltip (branch claude/blissful-einstein-CH02F)

UI-enhancement pass. Two genuinely-missing items shipped; a survey of the wider
backlog found that **skeleton loaders**, the **mobile bottom nav bar**, and most
**empty states** already exist, so they were intentionally skipped (see notes).

**1. Floating dark-mode toggle (was buried in Settings only).**
- New `components/ui/ThemeToggle.tsx` — a compact sun/moon icon button. Reads/writes
  the same source of truth as the Settings toggle: the `.dark` class on
  `<html>` + `localStorage` key `nf_theme` (the key the pre-paint script in
  `app/layout.tsx` reads), so the two controls stay in sync automatically. State
  initializes to `null` and resolves from the live DOM class in `useEffect` after
  mount → no hydration mismatch (server and first client render both show Sun).
  Animated icon swap via framer-motion `AnimatePresence mode="wait"`.
- Wired into `components/ui/PageHeader.tsx` so **every section page** gets it for
  free (PageHeader is used by accounts, transactions, bills, planning, paychecks,
  reports, savings, settings). Dual placement: mobile instance rides the title row
  (`ml-auto … md:hidden`); desktop instance sits in the right-hand control cluster
  next to the page action (`max-md:hidden` to avoid clashing with the base `grid`
  display utility). The control wrapper is `hidden md:flex` when a page has no
  `action`, so pages without an action button don't get a stray mobile gap.
- i18n: added `nav.toggleTheme` (aria/title label) to `locales/en.json` + `vi.json`.

**2. Contextual tooltip on the Financial Health Score.**
- `app/(app)/dashboard/DashboardCharts.tsx` `FinancialHealthScore` header now has a
  `HelpHint` (the existing popover primitive, already used on Budget Progress)
  explaining the 0–100 six-factor weighting and A–F grade cutoffs.
- i18n: added `charts.healthHelpTitle` + `charts.healthHelp` to both locales.

**Skipped (already implemented — confirmed by code survey):**
- Skeleton loaders — `components/ui/Skeleton.tsx` + per-route `loading.tsx` on all pages.
- Mobile bottom nav bar — `MobileNav` in `components/Sidebar.tsx` (3 tabs + raised
  "+" FAB + slide-up "More" sheet, even user-reorderable).
- Empty states — accounts/paychecks/bills/transactions/savings/planning all already
  have them; a few sub-tab empties are bare `<p>` text and could be unified into a
  shared `EmptyState` component later (deferred, low value).

Verification: `tsc --noEmit` clean, `eslint` 0 errors, `vitest` 346/346 passing.

---

## 2026-06-07 — Revert Safe-to-Spend to income basis; keep cash-basis "spent" (branch claude/safe-to-spend-calc-aZapf)

Follow-up to the checking-balance change below. User reconsidered and wants Safe-to-Spend driven by **income and upcoming bills, minus money already spent** — i.e. the ORIGINAL `income − spending − bills` formula — using **logged income this month** (accepting the early-month/pre-payday behavior), and **leaving budgets out** for now.

This fully reverts the prior commit's code: `lib/calculations.ts`, `app/(app)/dashboard/page.tsx`, and `lib/__tests__/calculations.test.ts` were restored to their pre-change state via `git checkout HEAD~1 -- …`. Net effect on code = none versus before this branch.

Final state (unchanged original design):
- `calcSafeToSpend(income, spending, bills) = roundCents(income − spending − bills)`, can go negative (surfaces the shortfall, no floor at 0).
- Dashboard: `spending` = `calcMonthCashSpending(transactions, accounts, thisMonth)` (cash-basis "money already spent": expenses from deposit accounts + payments toward debt; card charges excluded so a charge + its payoff aren't double-counted). `leftToSpend = calcSafeToSpend(monthIncome, monthCashSpending, upcomingBillsTotal)`, spread over `daysRemaining = daysLeft + 1` via `calcSafeToSpendDaily`.
- `calcCheckingBalance` (added below) is removed again; no longer referenced.

Known limitation the user accepted: because `monthIncome` is logged income only, the KPI can read a large negative ("overspent") early in the month before payday is recorded, and savings sweeps don't reduce it. Budget integration deferred.

**Verification:** `tsc --noEmit` clean; calc suite 234/234 pass.

---

## 2026-06-07 — Fix Safe-to-Spend basis: checking cash on hand, not month income flow (branch claude/safe-to-spend-calc-aZapf)

User asked to verify the Safe-to-Spend calculation ("I think we have something wrong"). The three pure functions were arithmetically correct and well-tested, but the **inputs** fed in at `app/(app)/dashboard/page.tsx` were on the wrong basis.

**Root cause:** `leftToSpend = monthIncome − monthCashSpending − upcomingBillsTotal` computes this month's *net cash flow*, not money actually available. It implicitly assumes you start each month with a $0 balance, so the error equals your real start-of-month checking balance. Concretely: before payday is logged, `monthIncome` is ~0 while bills are still due, so the KPI showed a large false "overspent" deficit even when the account was flush. Mirror bug: money already swept to savings still counted as spendable (a deposit→deposit transfer isn't subtracted by `calcMonthCashSpending`).

**Decision (user choice):** drive Safe-to-Spend from **checking-only balance − bills still due**. Savings is treated as set aside (not spendable).

Changes:
- `lib/calculations.ts` — new pure fn `calcCheckingBalance(accounts)`: sums `type === 'checking'` balances only (savings/credit/loan/investment excluded). Refactored `calcSafeToSpend` from `(income, spending, bills)` to `(availableCash, billsDue) => roundCents(availableCash − billsDue)`; rewrote its comment to explain the cash-on-hand basis and why the old income-flow basis showed a false early-month deficit. Still surfaces a negative shortfall (no floor at 0). `calcSafeToSpendDaily` unchanged.
- `app/(app)/dashboard/page.tsx` — import `calcCheckingBalance`, drop unused `calcMonthCashSpending` import. Compute `checkingBalance = calcCheckingBalance(accounts)` and `leftToSpend = calcSafeToSpend(checkingBalance, upcomingBillsTotal)`. Removed the `monthCashSpending` line. `daysRemaining`/`dailySafeToSpend`/`overspent` and the KPI card (lines ~344-360) consume the same vars, so no display plumbing changed. `overspent` now means "checking cash < bills still due."
- `lib/__tests__/calculations.test.ts` — new `calcCheckingBalance` suite (checking-only from MIXED_ACCOUNTS = 5000; multi-checking sum; zero when none). Rewrote the `calcSafeToSpend` suite to the 2-arg signature (cash − bills; negative shortfall; no-bills; cent rounding). Added `calcCheckingBalance` to imports.

Note: `calcMonthCashSpending` is now unused by the app but kept (with its 6-case test suite) as a valid cash-basis utility for possible future use.

**Verification:** `tsc --noEmit` clean; full suite 343/343 pass; eslint clean on the two touched source files.

---

## 2026-06-06 — Premium animation Phase 4: gamified micro-interactions (branch claude/premium-animation-design-JCTbK)

Final phase: juicy, tactile feedback on the key financial moments. Three pieces,
all reduced-motion-aware.

**1. Financial Health ring count-up + 'A' glow**
- **`app/(app)/dashboard/DashboardCharts.tsx`**: extracted the static conic-gradient
  gauge into a new `HealthRing` client sub-component. On mount it sweeps the arc
  from 0 → score (`animate(0, score, { duration: 1.4, ease: 'easeOut' })`) and
  counts the number up in lockstep, driven imperatively via refs (style.background
  + textContent) so the per-frame updates don't re-render. An 'A' grade gets a soft
  emerald `drop-shadow` glow. Reduced-motion paints the final state instantly.
  Added `animate` + `useRef` to the existing imports.

**2. Urgent-bill ambient pulse glow**
- **`app/globals.css`**: new `.pulse-glow` utility + `@keyframes pulse-glow` — a
  soft rose halo (`box-shadow`) that breathes ~2.4s; added to the reduced-motion
  media block (animation: none).
- **`app/(app)/bills/page.tsx`** (active bill row, `isUrgent` icon tile) and
  **`app/(app)/dashboard/page.tsx`** (bill-forecast `isUrgent` icon circle): append
  `pulse-glow` to the existing urgent (≤3 days) styling.

**3. Quick-Add receipt slide-in**
- **`app/(app)/dashboard/RecentTransactions.tsx` (new, `'use client'`)**: the
  dashboard "Recent" ledger, extracted from the server page. Tracks shown ids in
  `seen` state (lazy-seeded with the initial rows so they don't animate on load).
  After a Quick Add → `router.refresh()`, the new row is absent from `seen`, so it
  slides in from the top (`initial y:-18, scale:.96` → spring `stiffness 380,
  damping 30`) while `layout` springs the older rows down; `AnimatePresence`
  fades out rows that fall off the list. Honors reduced-motion.
- **`app/(app)/dashboard/page.tsx`**: replaced the inline recent-tx list with
  `<RecentTransactions items={…} emptyTitle/emptySub={t(…)} />`; swapped the now-unused
  `CategoryIconBadge` import for `RecentTransactions` (badge now lives in the new
  component).

**i18n:** none new (empty-state strings still translated server-side and passed in).

**Verification:** `npm run typecheck` clean; `npm run lint` 0 errors (29 warnings = 28
pre-existing + 1 same-class setState-in-effect in RecentTransactions); `npm test`
341/341; `npm run build` succeeds. Visual check not run in-env (no Google session).
Completes the 4-phase premium-animation pass.

---

## 2026-06-06 — Premium animation Phase 3: tuned Recharts glide (branch claude/premium-animation-design-JCTbK)

Phase 3: fluid data morphing. Recharts has no Framer-style spring physics (its
engine only supports ease/linear), so — per the agreed approach — charts use a
tuned native ease-out glide that also re-runs on dataset changes (year selector /
filters interpolate bar heights instead of snapping). All animation is gated on
`useReducedMotion()`.

**Changes:**
- **`app/(app)/dashboard/DashboardCharts.tsx`**: added a `useChartAnim(duration)`
  helper (next to `useChartReady`) returning
  `{ isAnimationActive: !reduce, animationDuration: reduce ? 0 : duration, animationEasing: 'ease-out' }`.
  Spread onto the `SpendingPieChart` `<Pie>` (700ms), `MonthlyBarChart` bars + net
  line (800ms; expenses bar gets `animationBegin={120}` for a subtle stagger), and
  `NetWorthTrendChart` `<Area>` + projection `<Line>` (900ms). Extended the
  framer-motion import with `useReducedMotion`.
- **`app/(app)/reports/MonthlyComparisonChart.tsx`**: same inline anim object
  (800ms, reduced-motion-aware) spread onto both bars; expenses staggered via
  `animationBegin={120}`. So switching the year selector glides the bars to the new
  dataset. Added `useReducedMotion` import.

**i18n:** none new.

**Verification:** `npm run typecheck` clean; `npm run lint` 0 errors (28 pre-existing
warnings, unchanged); `npm test` 341/341; `npm run build` succeeds. Visual check not
run in-env (no Google session). Phase 4 (gamified micro-interactions) deferred.

---

## 2026-06-06 — Premium animation Phase 2: gliding sidebar pill + odometer net worth (branch claude/premium-animation-design-JCTbK)

Phase 2 of the premium-animation pass: physical-weight layout morphs. Per the
product decision, the Net Worth card stays settings-driven (no new Full↔Liquid
toggle) — instead its hero number gets a slot-machine digit roll on load.

**Changes:**
- **`components/ui/RollingNumber.tsx` (new, `'use client'`)**: odometer-style
  currency display. Each digit is a vertical 0–9 reel masked to one glyph and
  sprung to its target (`stiffness 190, damping 24`), with a left→right stagger
  (`delay = digitIndex * 0.05`, capped 0.5s) so the number cascades into place.
  Non-digit chars (`$ , . -`) render statically at the same `1em` height. Reuses
  AnimatedNumber's container contract — `block`, `whitespace-nowrap`, shrink-to-fit
  via a `ResizeObserver` font-size loop (tabular figures keep width stable while
  rolling). Honors `useReducedMotion()` (renders the final string) and exposes the
  value to AT via an `sr-only` span (reels are `aria-hidden`).
- **`app/(app)/dashboard/page.tsx`**: hero Net Worth number swapped from
  `AnimatedNumber` → `RollingNumber` (same `maxSize/minSize/className`). All other
  KPIs keep `AnimatedNumber`.
- **`components/Sidebar.tsx`** (desktop `Sidebar`): added a gliding hover pill.
  New `hovered` state (set on `onMouseEnter`, cleared on the nav's `onMouseLeave`)
  drives a `motion.div layoutId="sidebar-hover"` (`bg-slate-100 dark:bg-slate-800/70`)
  that floats between non-active items (spring `bounce 0.2, duration 0.4`), sitting
  under the existing `sidebar-active` indigo pill. Replaced the static
  `hover:bg-slate-50 dark:hover:bg-slate-800` classes (kept the text-color hover).

**i18n:** none new.

**Verification:** `npm run typecheck` clean; `npm run lint` 0 errors (28 pre-existing
warnings, unchanged); `npm test` 341/341; `npm run build` succeeds (all routes).
Visual check not run in-env (no Google session). Phases 3–4 deferred.

---

## 2026-06-06 — Premium animation Phase 1: ambient shimmer + fluid entrance (branch claude/premium-animation-design-JCTbK)

First phase of a multi-phase premium-animation pass. Goal: mask Google Sheets API
latency so the app feels fast — replace the flat gray skeleton pulse with an
ambient sweeping shimmer, and make resolved content glide in instead of snapping.

**Note on scope:** the brief floated morphing skeleton shapes into real cards via
Framer `layoutId`. That can't cross Next.js's `loading.tsx` Suspense boundary (the
skeleton fallback unmounts as the real segment mounts, so the two never coexist for
a shared-element transition). Achieved the same *perceived* effect with a shimmer +
a staggered entrance reveal instead.

**Changes:**
- **`app/globals.css`** (`@layer utilities`): added a `.shimmer` utility (light +
  `.dark` tints matching the old `bg-slate-100 dark:bg-slate-700/50`) with a
  `@keyframes shimmer-sweep` that slides an oversized (`background-size: 200%`)
  translucent gradient highlight left→right (~1.8s, compositor-only via
  `background-position`). Gated behind `@media (prefers-reduced-motion: reduce)` →
  static tint, no sweep.
- **`components/ui/Skeleton.tsx`**: base `Skeleton` primitive now renders
  `shimmer rounded-2xl` instead of `animate-pulse bg-*`. All 9 layout-exact
  skeleton compositions (`DashboardSkeleton`, `AccountsSkeleton`, …) upgrade
  automatically — no other edits.
- **`components/ui/Reveal.tsx` (new, `'use client'`)**: `StaggerReveal` wraps a
  column of sections, cloning each direct child into a `motion.div` item that
  fades + rises (`opacity 0→1`, `y 12→0`, 0.4s `easeOut`) with parent
  `staggerChildren: 0.06`. Honors `useReducedMotion()` → renders children untouched
  (instant, no transform), matching the AnimatedNumber/Collapsible convention.
- **`app/(app)/dashboard/page.tsx`**: moved `space-y-5 sm:space-y-7` onto a
  `<StaggerReveal>` wrapping the stacked sections (Header → bills/recent rows);
  `<Celebrations>` watcher and the fixed mobile FAB stay outside it.

**i18n:** none new.

**Verification:** `npm ci` (deps were absent); `npm run typecheck` clean;
`npm run lint` 0 errors (28 pre-existing warnings only, none in changed files);
`npm test` 341/341 pass. Visual check not run in-env (dashboard returns null
without a Google session). Phases 2–4 (sidebar/number morphs, Recharts easing,
gamified micro-interactions) deferred per phase-by-phase delivery.

---

## 2026-06-06 — Redesign Nova: organic furry forest mascot (branch claude/novaifi-mascot-asset-RURcb)

Replaced the dashboard health-banner mascot's glossy "squishy blob" with a premium, fully organic furry creature, per request. No armor/metal/cyber themes (none existed; the new design is entirely botanical). Kept the component a lightweight pure-SVG + framer-motion asset (no raster, no new deps) and — critically — kept the exact `NovaAvatar({ status, size })` contract and all `status`-driven cues so the avatar stays in lock-step with `HealthBanner` and the rest of the dashboard. No chart/data/status-computation logic touched; `lib/colors.ts` untouched.

- **`app/(app)/dashboard/NovaAvatar.tsx`** (full rewrite): new creature anatomy, all inline SVG paths/gradients:
  - Soft fur body (warm cream→tan radial gradient `nova-body-${status}`), lighter belly patch, furry crown tufts, two rounded furry ears, status-tinted dapple markings + a forehead sprout-heart.
  - Multi-layered eyes: sclera → warm honey iris (`nova-iris-${status}`) → status-tinted iris ring → dark pupil → two-layer catchlights; delicate heart-nose + soft mouth.
  - Small paws cradling a carved **wooden seed-pod** (`nova-pod-${status}`) with a stylized **"N" worked into the grain** (`POD_GRAIN_N` strokes over faint horizontal `POD_GRAIN_H` arcs).
  - **Tail** = cluster of leaves (`LEAVES`, each almond + centre vein) and rounded buds with pink tips, sprouting from behind.
  - **Glow**: two blurred radial layers — warm nature-green base (`#a6d49a`) + a `STATUS_COLOR[status]`-tinted layer — so the warm glow still tracks health (user-confirmed).
- Data-driven moods via the kept `MOODS: Record<HealthStatus, Mood>` map. Per status: ear splay (`earTilt` 0→28°), mouth, brows, `pupilDy` (worried up-glance), tail `leafLift` (+10° thriving → −8° sagging), `blush`, `sweat`, `sparkle`. great = perky ears/open smile/blush/lifted leaves/sparkle; good = gentle smile/blush; neutral = soft flat; warning = lowered ears/worried mouth/sweat/sagging; danger = droopy ears/frown/furrowed brows/sweat.
- Animations, all `useReducedMotion`-gated (degrade to a calm static creature). Deliberately **de-synced for natural motion** — nothing moves in lock-step:
  - "Breathing": container float (period `breath`, status-keyed — livelier thriving, slow/heavy in danger) + body scale on `breath` **plus a slow body sway** (`rotate` on `breath*1.7`); the two glow layers shimmer on `breath` vs `breath*1.25`.
  - Eye-group **blink** retuned to a real cadence — quick close / softer open (`times [0,.92,.945,.99,1]`, ~5.2s).
  - **Per-leaf** sway: each `LEAVES` entry has its own `dur`/`amp`; `Leaf` rotates about its stem on that duration with an offset vertical `y` bob (`dur*1.35`), so the tail never moves in unison.
  - **Ear idle wiggle**: `Ear` is now a `motion.g` oscillating ±1.6° around its `earTilt` base (offset L/R) for subtle life.
  - Conditional sparkle (great) / sweat drip (warning·danger).
- **Welcome-back wave** (new): on mount and on `document` `visibilitychange`→visible, Nova lifts its right paw off the pod and waves. Driven by `useAnimationControls` (`wave`): lift-in → `rotate` oscillation (`WAVE_ARM` shoulder pivot 43,46) → lower-out; a `waving` state cross-fades the resting `PAW_R` out during the wave. Throttled to ≤1×/20s via a `lastGreet` ref; skipped entirely under reduced-motion. Client-only (`'use client'`, guarded effect).
- Sub-components `Ear` and `Leaf`. Added `SIDE_FUR` (wispy fur flicks on the lower silhouette) on top of `CROWN_FUR` for a softer, furrier edge. Unique `<defs>` ids per status to avoid cross-instance bleed. `role="img"` + `aria-label` preserved.
- **`DashboardCharts.tsx`** usage unchanged (`<NovaAvatar status={status} size={56} />`).

Frame review: generated a static preview SVG (all 5 states + a wave-pose panel) and shared it before committing; iterated on user feedback ("more natural" + "wave when they open back the website").

**Verification:** `npm run typecheck` clean; `npm run lint` 0 errors/0 warnings on the file; `npm run build` succeeds (all routes).

---

## 2026-06-05 — Fix sparkline gap: drop stroke-dash draw-in (branch claude/blank-space-lines-3FFJs)

The KPI sparkline (e.g. the Liquid Net Worth hero tile) showed a blank gap in the middle of the line. Root cause: the `.spark-line` CSS draw-in animated `stroke-dashoffset` with `stroke-dasharray: 1`, relying on `pathLength={1}` to normalize the single dash to the full line. But the SVG renders with `preserveAspectRatio="none"` (stretched ~11× horizontally) and `vectorEffect="non-scaling-stroke"`, which makes the browser measure the dash in post-transform screen space — ignoring the `pathLength` normalization. The single dash no longer covered the stretched line, leaving it partially unpainted. (The shaded area fill has no stroke/dash, so it stayed continuous — which is why only the line showed the gap.)

- **`components/ui/Sparkline.tsx`**: removed `className="spark-line"` and `pathLength={1}` from the line `<path>` so it always paints in full on render. Kept `vectorEffect="non-scaling-stroke"` (constant stroke width under the non-uniform stretch). Updated the header comment.
- **`app/globals.css`**: removed the now-unused `@keyframes spark-draw`, the `.spark-line` rule, and its `prefers-reduced-motion` override.

---

## 2026-06-05 — Expressive Nova mascot + section-wide header identity (branch claude/novaFi-banner-ui-design-W3TMR)

Two-part UI enhancement. (1) Redesigned the dashboard's Nova health-banner mascot from a simple color-changing face into a fully expressive, data-driven blob creature. (2) Brought the dashboard's premium header language to the remaining sections via a shared `PageHeader` primitive (icon emblem + `font-display` title). Verified: `npm run typecheck` clean, `npm run lint` 0 errors (pre-existing setState-in-effect warnings only, none in changed files), `npm run build` succeeds (all routes).

### Nova mascot redesign
- **`app/(app)/dashboard/NovaAvatar.tsx`** (full rewrite): every expression now reads off `HealthStatus` through a `MOODS` map. New behaviours, all reduced-motion-gated:
  - **Squishy blob body** (`BLOB` squircle path) replacing the plain circle, with a glossy top highlight and a radial body gradient.
  - **Blinking eyes** — eyes wrapped in a `motion.g` that periodically squashes `scaleY` (single keyframe via `times`, no JS state), plus catchlights and happy-pupil offset.
  - **Eyebrows** that arch up (great/good), angle outward (warning) or furrow into an angry V (danger), and **rosy cheeks** when happy (radial-gradient blush).
  - **Little arms** (`Arm` sub-component) that wave when thriving, rest at the sides, or droop when stressed; **bead of sweat** on warning/danger.
  - **Floating coins** (1–2, with `$` glyph) tossed around a prospering Nova; **sparkle crown** when great.
  - **Pulsing status aura** + breathing speed that varies by mood (livelier when great, slow/heavy when danger).
- **`app/(app)/dashboard/DashboardCharts.tsx`**: bumped the banner's `NovaAvatar` from `size={48}` → `size={56}` to give the richer character more presence. Banner layout otherwise unchanged.

### Section header consistency (`PageHeader`)
- **`components/ui/PageHeader.tsx` (new)**: shared section-page header — a tinted, rounded icon emblem (own `TONE_TILE` map mirroring `Card`'s tones) beside a `font-display` h1 + subtitle, with an optional right-aligned `action` slot (`flex … w-full md:w-auto`). Standardizes title sizing (`text-2xl md:text-4xl`) and adds the missing `font-display` that the dashboard header already had.
- Applied `PageHeader` to every remaining section, each with its own icon + accent `tone`, preserving existing action buttons/controls:
  - `accounts` → `Landmark` / indigo; `savings` → `PiggyBank` / purple (action only when accounts exist); `paychecks` → `DollarSign` / emerald; `bills` → `Calendar` / amber; `transactions` → `ArrowLeftRight` / indigo (toolbar buttons kept in a `flex-wrap` action); `reports` → `BarChart3` / indigo (year selector + refresh in action); `planning` → `Target` / purple (`mb-4 md:mb-6`, no action); `settings` → `SlidersHorizontal` / default (`mb-6`, reset/save in action).
  - Removed the per-page hand-rolled header `<div>`s and their inconsistent `text-3xl`/`text-base`/no-`font-display` styling. All icons used were already imported in each page.

---

## 2026-06-05 — Modern dashboard UI pass: playful + data-dense (bento, Nova mascot, heatmap, count-up, sparklines, celebrations, haptics)

A design-language upgrade of the dashboard toward a "playful & friendly + rich & data-dense" direction, building reusable primitives first so the same patterns aren't re-hand-rolled. Mobile-first throughout. Verified: `npm run typecheck` clean, `npm run lint` 0 errors (28 pre-existing warnings only, none in new files), `npm run build` succeeds (28 routes), `npm test` 341/341 pass.

### Foundation (design language)
- **`app/layout.tsx`**: added `Plus_Jakarta_Sans` via `next/font/google` as a display face exposed through the `--font-display` CSS variable (variable applied on `<body>`). Inter stays the default body font.
- **`app/globals.css`**:
  - Global `font-variant-numeric: tabular-nums` + `font-feature-settings: 'tnum'` on `body` — money columns/KPIs now line up (digit glyphs only; prose unaffected).
  - Semantic finance tokens in `@theme`: `--color-success/danger/warning/savings` (mirror the emerald/rose/amber/violet language).
  - New utilities: `.font-display` (opt-in display face + tight tracking), `.bento-hero` (soft mesh radial-gradient backdrop, light + dark), `.spark-line` (CSS `stroke-dashoffset` draw-in keyframe, reduced-motion aware).
- **`lib/colors.ts` (new)**: single JS source of palette for canvas/SVG that can't read CSS vars — `SEMANTIC`, `STATUS_COLOR` (+ `HealthStatus` type), `HEATMAP_SCALE`/`HEATMAP_SCALE_DARK`, `CONFETTI_COLORS`.

### Reusable primitives (new)
- **`components/ui/Card.tsx`**: added a `tone` prop (`default|emerald|rose|amber|purple|indigo`) driving accent border classes, and a **`CardIcon`** helper for the tinted rounded icon-tile pattern (lucide child inherits `currentColor`, so one `tone` styles tile + glyph). Full literal class strings per tone (Tailwind v4 needs literals).
- **`components/ui/AnimatedNumber.tsx`**: count-up number that also auto-fits font size like FitText. Writes the running value via `textContent` (no per-frame React re-render) and fits against the final/widest string once. Serializable props only (`kind: 'currency'|'percent'|'plain'`, `prefix`/`suffix`/`decimals`) so it can be used from the Server Component dashboard — **no function props across the RSC boundary**. Respects `prefers-reduced-motion`.
- **`components/ui/Sparkline.tsx`**: pure-SVG inline trend line (no recharts, no client JS → renders straight from the Server Component). Area fill + CSS draw-in via `.spark-line`/`pathLength=1`.
- **`lib/haptics.ts` (new)**: `haptic()` + `Haptics.{light,medium,success,warning}` over the Vibration API (no-ops where unsupported). Wired into `SwipeToDelete` (light tick on reveal, medium on delete confirm), `QuickAddTransaction` (success buzz on save, light on FAB tap).
- **`lib/confetti.ts` (new)**: dependency-free canvas confetti burst, self-removing after ~1.4s, no-op under reduced motion / SSR. Palette from `lib/colors`.

### Dashboard features
- **`app/(app)/dashboard/NovaAvatar.tsx` (new)**: animated SVG "Nova" mascot whose color + mouth expression track `HealthStatus` (great/good/warning/danger/neutral), gentle breathing/float (reduced-motion aware), sparkle when thriving. Replaces the static icon tile in `HealthBanner` (`DashboardCharts.tsx`; removed the now-unused `Icon` destructure).
- **`app/(app)/dashboard/SpendingHeatmap.tsx` (new)**: GitHub-style month grid, daily-spend intensity (sqrt-scaled, sky-blue ramp), localized weekday headers, today ring, future days faint/dashed, tap-to-select day detail + month total + no-spend-day count + Less→More legend. Light haptic on tap.
- **`app/(app)/dashboard/Celebrations.tsx` (new)**: renders null; fires confetti + success haptic + toast the first time a milestone is newly crossed (savings rate ≥20%, health grade improved, a goal newly achieved). Uses `localStorage` (`nf_milestones_v1`) with a silent first-load baseline so a returning user's existing wins don't all pop.
- **`app/(app)/dashboard/page.tsx`** (Server Component) rework:
  - **Bento KPI grid**: Net Worth is a hero tile (full-width mobile, `lg:row-span-2` desktop, `.bento-hero` gradient) with count-up + a large sparkline + delta chip; the other four KPIs (income/spending/safe-to-spend/savings-rate) are 2-up tiles using `CardIcon` + `tone`. Income & spending get small sparklines; savings rate keeps the radial gauge.
  - Assets/Liabilities/Savings tiles converted to `AnimatedNumber` count-up (liabilities passes `-totalDebt`).
  - Spending pie converted from a full-width card into a **2-up "what vs when" row** with the new `SpendingHeatmap`.
  - Server-side additions: 6-month income/spending/net-worth trend arrays; per-day spend map → `heatmapDays` + `todayIso` (local, not UTC); no-spend streak (consecutive zero-expense days up to today, capped 45, 0 when the user has no expenses); `achievedGoals`. No-spend streak ≥2 shows a 🔥 chip by the greeting; greeting + hero/headline numbers use `.font-display`.
- **i18n** (`locales/en.json`, `locales/vi.json`): added `dashboard.{noSpendStreak,spendingCalendar,spendingCalendarSub}`, new `heatmap.{noSpend,noSpendDays,less,more}`, new `celebrate.{savingsRate,health,goal}`.

---

## 2026-06-05 — Performance & reusability pass: collapse Sheets round-trips, faster writes, lazy charts (branch claude/musing-curran-c60675)

Latency in NovaFi is dominated by Google Sheets round-trips (quota ~60 reads + 60 writes/min/user), payload size, and client-bundle weight — not CPU. This pass cut round-trips and trimmed the bundle, building shared helpers first so the same boilerplate isn't rewritten per route/page. All existing invariants preserved (writes never auto-retried, ledger-row-first ordering, balance math stays in the pure tested `lib/calculations.ts`). Verified: `npm run typecheck` clean, `npm run lint` 0 errors (pre-existing warnings only), `npm run build` succeeds, `npm test` 331/331 pass (+7 new).

### Part 0 — Reusable foundations (consumed by all later parts)
- **`lib/cache.ts`**: added `cachedOrFetch(key, ttl, fetcher)` (get-or-populate; replaces the 3× copy-pasted cache IIFE in the dashboard and the body of every cached GET route) and `invalidateMany(spreadsheetId, resources[])` + named groups `TX_CACHES`/`ACCOUNT_CACHES`/`BILL_CACHES`/`BUDGET_CACHES`/`GOAL_CACHES` (replace the scattered per-line `invalidateCache(...)` clusters). Only uniformly-invalidated groups are named; conditional/partial routes (loans, paychecks, budget reorder, splits) pass explicit arrays so semantics are unchanged.
- **`lib/apiRoute.ts` (new)**: `withSession(handler)` (auth + 401 guard, hands the handler `{accessToken, spreadsheetId, req}`) and `cachedGet({resource, ttl, fetch})` (composes withSession + cachedOrFetch with the per-user key `${resource}:${spreadsheetId}` — same key the mutating routes invalidate).
- **`lib/sheets.ts`**: extracted pure `parseSettingsRows(rows)` (+ `SETTINGS_RANGE`) out of `getSettings`, and `parseNetWorthRows(rows)` (+ `NET_WORTH_RANGE`) out of `getNetWorthHistory`, so the combined dashboard batch reuses them. Extracted `persistChangedAccounts(...)` (the identity-check "write only changed accounts" loop that was **duplicated** in the transactions + loans routes and inlined in paychecks DELETE) — now shared by transactions/loans/paychecks/splits.
- **`lib/client/api.ts` (new)**: `loadBatch(keys)` (one `/api/batch` round trip, typed) and `apiMutate(url, method, body)` (standard JSON mutation, throws `ApiError` w/ status+body). `import type`-only from server modules so the browser bundle stays clean.
- **Converted ~12 routes** to `cachedGet`/`withSession`/`invalidateMany`: accounts, bills, budgets, goals, contacts, settings, categories, paychecks, loans, splits, transactions, transactions/backfill-categories. Badges left hand-written (bespoke non-`{error}` 401 body). **Fixed a latent staleness bug**: settings `PUT` previously invalidated nothing → now invalidates `['settings','categories','dashboard']` (it carries dashboard-affecting toggles + the custom/hidden category lists); also cached the settings GET (was uncached).

### Part 1 — Batch the read paths
- Extended `/api/batch` + `batchGetSheets` with two new keys: `loans` (lazy-tab getter like contacts/splits) and `settings` (returns the `TaxSettings` object). Added to `BatchResult`, `BATCH_KEYS`, and the route TTL map.
- Migrated the 4 fan-out client pages from N parallel `fetch`es to ONE `loadBatch(...)`: **transactions** (5→1), **planning** (5→1), **paychecks** (3→1), **reports** (3→1). (bills + savings already used `/api/batch`.)
- **Dashboard: 3 Sheets round-trips → 1.** `batchGetDashboardData` now folds Settings + NetWorthHistory into a single `values.batchGet` (8 ranges) and returns `settings`+`netWorthHistory` too (parsed via the reused parsers). NetWorthHistory may be absent on legacy sheets (would 400 the batch), so there's a graceful fallback to the 7 always-present ranges + the auto-creating `getNetWorthHistory`. Dashboard page now uses one `cachedOrFetch(dashKey, 45_000, …)` instead of three cache IIFEs (`getNetWorthHistory`/`getSettings` no longer imported there).

### Part 4.1 — Tame polling
- `hooks/useAutoRefresh.ts` default interval **30s → 60s** (the on-visibility refetch already covers the common "back to tab" case). Halves steady-state background Sheets load on the 3 auto-refreshing pages (savings/transactions/accounts), which all use the default.

### Part 2 — Faster writes (kill the post-mutation full reload)
- Transactions `POST`/`PUT`/`DELETE` now return `{ ok, accounts: <recomputed> }` — the authoritative post-write balances the route already computes (no extra Sheets read).
- **transactions/page.tsx**: the page was already optimistic for the list; the redundant full `load()` after add/edit/delete/restore is replaced by `setAccounts(data.accounts)` from the response. Owner-sync edits (loan/split-managed rows) still `load()` (they touch loans/splits). Net: a plain add/edit/delete is now write + **0** extra reads (was write + a full 5-resource reload).
- **accounts/page.tsx** `handleSave`: dropped the redundant success-path `load()` (optimistic state already reflects every displayed field; only the invisible `openingBalance` is server-maintained). `handleDelete` was already fully optimistic.
- Other pages (savings/bills/planning/paychecks) keep `load()` after writes but it's now a **single batched call** (from Part 1), not 3–5.

### Part 3 — Trim the client bundle (measured with `route-bundle-stats.json`)
- Finding: **recharts (~420 KB chunk) was already route-isolated** by Turbopack to only `/dashboard` + `/reports`; the other 7 routes never load it. framer-motion is needed app-wide for drag gestures (Modal/SwipeToDelete) so it stays.
- New reusable **`lib/dynamicChart.tsx`** = `next/dynamic(loader, {ssr:false, loading: skeleton})` for charts.
- **Reports route: 1204 KB → 791 KB First Load JS (−413 KB).** Extracted the pure `SpendingPaceWidget` (no recharts) out of `DashboardCharts.tsx` into `app/(app)/dashboard/SpendingPaceWidget.tsx` (reports imported it, transitively pulling the recharts-heavy module); extracted the reports BarChart into `app/(app)/reports/MonthlyComparisonChart.tsx` loaded via `dynamicChart`. Reports no longer statically imports recharts. Dashboard keeps charts eager (it's a Server Component → can't `ssr:false`, and charts are its core content); only 3 of its exports use recharts.
- Locale lazy-loading was assessed and **deliberately not done**: a correct fix needs an SSR/hydration refactor (server must pass the active dict) with a caching tradeoff (dict moves from a cached JS chunk into the per-request HTML), for a modest ~28 KB universal gain — not worth the risk here. Noted as a possible follow-up.

### New tests
- `lib/__tests__/cache.test.ts`: `cachedOrFetch` (hit skips fetcher; miss fetches + caches under TTL) and `invalidateMany` (clears named resources for one spreadsheet, leaves others).
- `lib/__tests__/sheets-parse.test.ts` (new): `parseSettingsRows` (mapping + defaults) and `parseNetWorthRows`.

---

## 2026-06-04 — Home "Budget Progress" container: match the Planning page's last-month comparison (branch claude/progress-container-comparison-IAwHC)

**Bug reported (from a Home screenshot):** The Home **Budget Progress** container (the `BudgetBars` component) didn't show the last-month comparison the way the **Planning** page does. Its headline number and "vs last mo" figure ignored the rolled-over deficit, so they disagreed with the bar / "left" / "over" beneath them and with the Planning page. Visible symptoms with budget rollover on: a Transportation row read **`$0.00 / $150.00`** at the top yet showed a partly-filled bar, **`$87.13 left`**, and **`-$212.87 vs last mo`**; a Shopping row read **`$0.00`** in red yet **`$754.77 over`**.

**Root cause:** `BudgetBars` already computed `usage = b.spent + rolledOver` (and used it for the bar, `remaining`, and the `over` flag), but two spots still used the raw `b.spent`:
- The top-right headline rendered `formatCurrency(b.spent)` instead of `formatCurrency(usage)`, so when this month's actual spend was `$0` but a deficit had rolled over, it printed `$0.00` (even in red while saying "$X over").
- The month-over-month badge computed `diff = b.spent - b.prevMonthSpent` instead of `usage - b.prevMonthSpent`, so it differed from the Planning page, whose `BudgetItem` uses `momDiff = usage - prevSpent`.

**Fix (`app/(app)/dashboard/DashboardCharts.tsx`, `BudgetBars`):**
- Headline amount now renders `formatCurrency(usage)` (the effective usage incl. rolled-over deficit), matching the bar/`remaining`/`over` it sits above and the Planning page's headline.
- The "vs last mo" badge now computes `diff = usage - b.prevMonthSpent` (added a comment mirroring the Planning page's rationale), so the two pages report the same number.

No data-model, i18n, or prop changes — the dashboard already passes `prevMonthSpent` and `rolledOver` into `BudgetBars`. The category-% chip still uses raw `b.spent` (unchanged; matches Planning's `categoryPct`).

**Verification:** `npm ci` then `tsc --noEmit` clean; full vitest **324 passing**; `eslint` on the changed file — 0 errors (only pre-existing unused-import / setState-in-effect warnings remain).

---

## 2026-06-04 — Add per-person edit to Split-an-Expense (loan-style)

User: "we're missing edit button inside the split, make them similar to Loan, allow user to edit the transaction per person or total amount." The Loans tracker had a Pencil edit button per open loan; the Splits tracker's pending rows only had Record-payment + Delete. Mirrored the loan-edit model.

Changes:
- `app/api/splits/route.ts`: new **PUT** handler mirroring the loans PUT. Accepts `{ updated: Split; newTx?; removeTxId? }` — reverses the old fronted transfer's balance + deletes the row, applies the new fronted transfer, then upserts the split, all in one in-memory balance pass via `applyTransactionToBalances` + `persistChanged`. Paybacks (`repaidAmount`/`repaymentTxIds`) untouched. Invalidates splits + cash caches.
- `app/(app)/transactions/page.tsx`:
  - New state: `splitEditFor` (open split id), `splitEditForm` ({contactId, amount, account, date, category, description}), `savingSplitEdit`.
  - `openSplitEdit(split)`: toggles the inline edit panel; closes the payback panel first (one panel open per row); pre-fills from the split.
  - `handleEditSplit(split)`: rebuilds the fronted `cashOut` transfer via `buildSplitTx` from new amount/account/desc, recomputes `settled` against existing `repaidAmount`, optimistically updates `splits`, calls PUT `/api/splits` with `removeTxId: split.frontedTxId`, `load()`s when a cash row changed, reverts + toasts on failure.
  - `renderPendingSplitRow`: added a Pencil edit button (between Record-payment and Delete, `ml-auto` moved onto it) and a second `<Collapsible open={editing}>` panel with description, person (contact Select), their-share amount, date, category, pay-from account, Cancel/Save.
- i18n: `bills.toastSplitUpdated` (en: "Shared payment updated", vi). Reused existing keys (theirShare, person, selectContact, payFromOptional, txFronted, common.edit/save/date/category/description).

Design notes: per-person edit (matches Loan, which edits a single contact even for group loans). For a single-person split that one share IS the group total, so "edit total amount" is covered. Does NOT redistribute a multi-person group total or re-touch your own recorded expense share (same best-effort caveat as the ledger-row amount sync). `description` edits only that row's `billName`; grouping keys on billId+date so no group break.

**Verification:** `tsc --noEmit` clean; splits tests 20/20 pass; both locale JSONs parse.

---

## 2026-06-04 — Replace per-person split edit with whole-group edit (branch claude/split-group-edit)

Follow-up to PR #69 (per-person inline split edit, now merged to master). User clarified they want to "edit the whole group": re-open the full split form for a group, edit the total AND each person's share, add/remove people, redistribute like creating. Chose this over "fixed total, redistribute rest" and over keeping the per-person model. So this PR REPLACES the per-row edit with a group-level edit (the group form can still edit a single person, so nothing is lost).

Changes (`app/(app)/transactions/page.tsx`):
- Removed per-person edit: state `splitEditFor`/`splitEditForm`/`savingSplitEdit`, fns `openSplitEdit`/`handleEditSplit`, the per-row Pencil button + its inline edit Collapsible in `renderPendingSplitRow`.
- New state: `editingGroupKey` (group whose card is replaced by the form), `editingGroupSplits` (snapshot of members to reconcile against), `savingEditGroup`.
- New `openEditSplitGroup(group: SplitGroup)`: pre-fills the SHARED `splitExpenseForm` + `splitParticipants` (one row per member, key = split id) with the group's total/description/date/category/account; forces `includeMe:false` (your own share isn't part of a group — it's a standalone expense row with no back-link, so group edit never touches it).
- New `cancelEditGroup()` resets the shared form + clears editing keys. `openSplitExpense()` now also clears the editing keys so add-mode is clean.
- New `handleSaveEditGroup()`: resolves shares via `resolveSplit(total, amounts, false)`, then reconciles resolved participants against `editingGroupSplits` by contactId — existing member → PUT `/api/splits` (rebuild fronted tx, preserve paybacks, recompute settled; skips members whose every field is unchanged); new person → POST `{split, tx}`; removed member → DELETE (cascades cash reversal). All members reuse the group's `billId` so a date change moves the whole group together. Sequential awaits (shared account balance mutates server-side), then `load()` to resync.
- Extracted the split-an-expense form JSX into a reusable `renderSplitExpenseForm()` used both at the top (add mode) and in place of a group's card (edit mode, when `editingGroupKey === group.key`). In edit mode it hides the create-only help text and the "include my share" controls and swaps the footer to Save/Cancel→cancelEditGroup. Added a Pencil button to each pending group header (restructured header into a flex row: toggle button + edit button, avoiding nested buttons).
- Modal `onClose` also clears editing keys.

No API change: reuses the splits `PUT` added in #69. No new i18n keys (reuses `bills.toastSplitUpdated`, `common.save`, etc.).

Caveat (same as create / per-person): does NOT touch your own recorded expense share, and reducing a member's share below what they've already repaid marks them settled.

**Verification:** `tsc --noEmit` clean; splits tests 20/20; eslint 0 errors (only pre-existing set-state-in-effect warnings).

---

## 2026-06-04 — Group-edit: reconcile YOUR own share (myShareTxId back-reference) (same branch claude/split-group-edit)

User asked why the whole-group split edit didn't include the "include my share" option, and wanted editing it to move both the total and update their personal expense. Root cause: your own share is a standalone `expense` ledger row created at split time with NO link back to the group's Split records, so edit had no reliable way to find/update it.

Fix — give the group a back-reference to that expense row:
- `types/index.ts`: `Split.myShareTxId?: string` — id of your personal expense row, denormalized onto every group member ('' = not included).
- `lib/sheets.ts`: new Splits column P `my_share_tx_id`. `SPLITS_HEADER` += 'my_share_tx_id'; getSplits range `A2:O1000`→`A2:P1000` + parse `r[15]`; upsertSplit appends `split.myShareTxId ?? ''`. (`deleteRowById`'s last-col arg is unused — deletes by id row — so no change needed there. Additive column; legacy rows read as ''.)
- `handleSaveSplitExpense` (create): capture the created my-share expense's id into `myShareTxId` and stamp it on every member split.
- `openEditSplitGroup`: look up the group's `myShareTxId` → find that tx in `transactions` → pre-fill `includeMe` + `myShare` from it. Total is pre-filled BLANK so the form sums the parts (your share + everyone's) and round-trips the stored amounts while letting you edit your share and watch the total move.
- `handleSaveEditGroup`: now resolves with the real `includeMe`/`myShare`. Reconciles the personal expense FIRST: update in place (PUT /api/transactions) when it changed, create (POST) when newly included, delete (DELETE) when dropped to 0 — yielding the final `myShareTxId`, stamped onto every written member. Members whose cash-bearing fields are unchanged but whose my-share link changed get a cheap bare metadata upsert (POST split, fronted tx untouched); fully-unchanged members are skipped. So editing only your share = one transactions PUT + zero member cash churn (its id is unchanged).
- `renderSplitExpenseForm`: removed the `!editing` gates so the include-my-share checkbox, the your-share input, and the your-share preview show in edit mode too.

Caveat (pre-existing data): groups created before this column have `myShareTxId=''`; their old my-share expense (if any) is an unlinked orphan, so re-adding a share on edit creates a new expense rather than updating the orphan.

**Verification:** `tsc --noEmit` clean; full suite 324/324 pass; eslint 0 errors (only pre-existing set-state-in-effect warnings).

---

## 2026-06-03 — Extend the loan-style record-payment UI to the Transactions "Split an Expense" tracker (branch claude/bills-payment-ui-consistency-Vi0D0)

**Request (follow-up):** After converting the Bills "Owed to You" tracker, the user asked to upgrade the **Transactions-page one-time "Split an Expense"** tracker the same way — partial, loan-style record-payment per person instead of the checkbox.

**No data-model change needed** — the `Split` type / sheet / splits API already gained `repaidAmount` + `repaymentTxIds` in the previous change; this reuses them.

**`app/(app)/transactions/page.tsx`:**
- Replaced `handleSplitToggle` with `openSplitPayback(split)` + `handleRecordSplitPayback(split)` (same logic as the Bills page: clamp to remaining, accumulate `repaidAmount`, settle when covered, bundle a `cashIn` `buildSplitTx` when an account is chosen, then `load()` to refresh ledger/balances). New `renderPendingSplitRow(split)` helper draws the loan-style row (remaining, progress bar + "{paid} of {total} paid", **Record payment** button, delete, inline amount/account form).
- Uses its **own** payback state (`splitPaybackFor` / `splitPaybackForm` / `recordingSplitPayback`) so it never collides with the existing loan payback state (`paybackFor` etc.) on the same page. Removed the now-unused `settlingSplitId`.
- Pending group-card totals now sum **remaining** (`splitRemaining`); settled-history checkmarks became static badges (un-settle removed — delete is the reversal path).
- **Managed-tx integrity:** added `repaymentTxIds` to `managedTxIds` (locks each payback leg from generic-ledger account/type edits, like loan repayments). `syncOwnerAmount` gained a split-repayment branch mirroring the loan-repayment one: editing a payback leg's amount adjusts the split's `repaidAmount` and re-derives `settled` (instead of falling through to the fronted/share sync). `handleDeleteSplit` now also reloads when `repaymentTxIds.length`.

**i18n:** none new — reuses the keys added in the Bills change (`bills.recordSplitPayment`, `bills.splitPaidOf`, `bills.toastSplitPartial`, `loans.*`). Both trackers (Bills + Split-an-Expense) are now consistent with Loans.

**Verification:** `tsc --noEmit` clean; `next build` compiles; `eslint` 0 errors (27 pre-existing warnings unchanged); full vitest **324 passing**.

---

## 2026-06-03 — Bills "owed to you" payback gets the loan-style record-payment UI with partial amounts (branch claude/bills-payment-ui-consistency-Vi0D0)

**Request:** Make the Bills "pay back" option consistent with Loan/Split — a "record payment" flow with an amount (and grouped when needed). Clarified with the user: scope is the **"Owed to You"** tracker on the Bills page (people repaying their share of a shared bill); paybacks should **allow partial amounts** (Loan-style, tracking a remaining balance and accumulating until settled); recorded **per person** for multi-person bills.

**Before:** A shared-bill receivable was settled with an all-or-nothing **checkbox toggle** ("mark transferred") — `handleSplitToggle` wrote one full cash-in `transfer` and flipped `settled`, with un-settle reversing it. No partial repayment was possible.

**Data model — `Split` now mirrors `Loan`'s partial-payback shape (`types/index.ts`):** added `repaidAmount: number` (cumulative paid back) and `repaymentTxIds: string[]` (one cash-in transfer id per payback). `settled` now means `repaidAmount >= amount`. Legacy `settleTxId` kept for older fully-settled rows (still reversed on delete); `frontedTxId` unchanged.

**Storage (`lib/sheets.ts`):** `SPLITS_HEADER` gains `repaid_amount` + `repayment_tx_ids` (cols N/O). `getSplits` reads `A2:O1000` and parses `repaidAmount` (`Number`) + `repaymentTxIds` (`'|'`-split, filtered). `upsertSplit`/`deleteSplit` widen the row-clear range from `'M'` → `'O'` and append the two new cells (`repaymentTxIds` joined by `'|'`). Old 13-column rows read back as `repaidAmount: 0`, `repaymentTxIds: []` — backward compatible.

**API (`app/api/splits/route.ts`):** `DELETE` now reverses + deletes `[frontedTxId, settleTxId, ...repaymentTxIds]` so removing a partially-repaid split restores every linked account exactly (same model as loans). `POST` was already capable of bundling `{ split, tx }`, so each payback reuses it.

**Helper (`lib/splits.ts`):** new exported `splitRemaining(s)` = `settled ? 0 : roundCents(amount − repaidAmount)`.

**Bills UI (`app/(app)/bills/page.tsx`):**
- Replaced `handleSplitToggle` with `openSplitPayback(split)` (toggles an inline form, pre-filling the amount with the remaining and the account with the fronted-from account) and `handleRecordSplitPayback(split)` — clamps the entered amount to the remaining, accumulates into `repaidAmount`, marks `settled` once it covers the share, and (when an account is chosen) bundles a `cashIn` `buildSplitTx` so the balance + receivable move together. Optimistic update with rollback on failure.
- New `renderPendingSplitRow(split, showBill)` helper renders the loan-style card: contact (+ bill name for standalone rows), remaining amount, a progress bar + "{paid} of {total} paid" once partially paid, a **Record payment** button (HandCoins), delete, and the inline amount/account form (reusing `loans.paybackAmount` / `loans.intoAccount` / `loans.noAccount` / `loans.confirmPayback` labels). Used for both single-person cards and each person inside a multi-person group.
- Pending single/multi rows and `totalOwed` + the group-card total now sum **remaining** (via `splitRemaining`) instead of original amounts. Settled-history checkmarks became static badges (un-settle removed — deletion is the reversal path, matching loans). Removed the now-unused `settlingSplitId` state.
- New split creations (Bills `handleRecordPayment`, Transactions split-an-expense, splits test helper) initialize `repaidAmount: 0`, `repaymentTxIds: []`.

**i18n:** added `bills.recordSplitPayment`, `bills.splitPaidOf` ("{paid} of {total} paid"), `bills.toastSplitPartial` to `en.json` + `vi.json`; reworded `splitPayNote`/`splitPayNoteGroup` from "mark them transferred" → "record their payment". `markTransferred`/`toastSplitUnsettled` remain (still used by the Transactions-page one-off split tracker, which keeps its checkbox).

**Scope note:** Only the Bills "Owed to You" tracker was converted, per the clarification. The Transactions-page one-off split tracker still uses the checkbox toggle (its `settleTxId` path is untouched and backward compatible).

**Verification:** `tsc --noEmit` clean; `next build` succeeds; `eslint` 0 errors on changed files (pre-existing hook-dep/setState warnings only); full vitest **324 passing**.

---

## 2026-06-03 — Health Banner: invisible days-left bar + final Safe-to-Spend dedup (branch claude/health-banner-safe-spend-dX3fo)

**Bugs reported (from a Home/dashboard screenshot):** (1) The Health Banner and the dedicated "Safe to Spend" KPI card "still the same" — both showed `-$136.48 over for the month`. (2) The little progress bar under "27d left" looked broken (a flat gray line, no fill).

**Bug 1 — banner/card collision (root cause):** The 2026-06-03 dedup pass (branch `claude/unruffled-mccarthy-cbf03a`) made the banner echo the *daily* safe-to-spend, which de-duped the **on-track** case but NOT the **overspent** case: when `safeToSpend < 0` the banner rendered `charts.safeOver` = `"{amount} over for the month"`, byte-for-byte identical to the card's `dashboard.safeToSpendOver` = `"over for the month"` on the same negative number. (Note: when overspent, `calcSafeToSpendDaily` passes the shortfall through unchanged, so daily == whole-month total == the same figure — there's no framing that makes them differ.) **Fix (user-chosen): drop the safe-to-spend segment from the banner entirely** so the KPI card is its sole owner. The banner's on-track second line is now just `{net}` net (net cashflow is unique to the banner — no card shows it); the `monthIncome === 0` and `monthSpending > monthIncome` branches are unchanged.

**Bug 2 — invisible bar (root cause):** Tailwind **v4**. The fill color was built at runtime: `cfg.iconColor.replace('text-', 'bg-')`. Two problems: (a) Tailwind v4 only emits classes it finds as *literal strings* in source, so a runtime-constructed `bg-amber-600` is never generated → no background → invisible fill; (b) `String.replace` only swaps the first match, so `"text-amber-600 dark:text-amber-400"` became `"bg-amber-600 dark:text-amber-400"` — the dark variant stayed `text-`, broken too. **Fix:** added a static, literal `barColor` to each status config (`bg-emerald-500` / `bg-indigo-500` / `bg-amber-500` / `bg-rose-500` / `bg-slate-400`) and the bar now uses `cfg.barColor`. The width math `((daysInMonth - daysLeft) / daysInMonth) * 100` (month-elapsed %) was always correct — only the color was missing.

**Files changed:**
- `app/(app)/dashboard/DashboardCharts.tsx` — `HealthBanner`: removed the `safeToSpend` / `dailySafeToSpend` props (no longer used); the on-track branch renders just `{cashFlow} net`; added `barColor` to all five status configs and switched the days-left bar to `cfg.barColor`.
- `app/(app)/dashboard/page.tsx` — `<HealthBanner>` no longer passes `safeToSpend` / `dailySafeToSpend` (both values are still computed for the Safe-to-Spend KPI card, which is unchanged).
- `locales/en.json` / `locales/vi.json` — removed the now-dead `charts.safeDaily` and `charts.safeOver` keys (were banner-only).

**Verification:** `tsc --noEmit` clean (after `npm ci`); full vitest **324 passing**; `eslint` on the two changed dashboard files — 0 errors (only the pre-existing unused-import / setState-in-effect warnings remain).

---

## 2026-06-03 — Merge "Divide total" / "Per person" split modes into one smart resolver (branch claude/cranky-germain-50e0ee)

**Request:** Every split surface (Bills, Split-an-Expense, group Loans) had a two-tab toggle — **Divide total** (type a total, blank rows auto-divide the remainder) vs **Per person** (type each share, total auto-sums). User wanted the two combined into one input that detects intent: e.g. with 4 people, typing 3 shares + a total auto-fills the 4th; typing only a total auto-divides evenly; leaving the total blank sums up the typed shares. Also asked that Bills "inherit" the same formula so Loans/Splits/Bills all share one calculation (Bills stays in its own section, just shares the math).

**Design — the toggle is replaced by "is the Total field filled?":**
- **Total filled** → divide it across people: typed amounts honored, blank boxes evenly split the remainder (you join that pool when `includeMe`). = existing `computeSplitShares`.
- **Total blank** → infer the total by summing the typed parts (blanks = 0) plus your own typed share when included. = existing `sumPerPersonShares`.
- One UX consequence: when a Total is set, your own share is always the remainder — to type a fixed personal share, leave Total blank. No functionality lost, just expressed differently.

**Change — `lib/splits.ts`:** new `resolveSplit(total, amounts, includeMe, myAmount=0)` that delegates to `computeSplitShares` when `total != null && total > 0`, else `sumPerPersonShares`; always returns the resolved group `total` so callers don't re-derive it. The two underlying functions are unchanged (still exported/tested). Added a `resolveSplit` suite to `lib/__tests__/splits.test.ts` (7 cases incl. the 4-people auto-fill, even divide, inferred sum, zero-total→infer, includeMe both ways, over-allocation).

**Forms refactored** — each dropped its `*SplitMode` state + the toggle UI, derives `hasTotal = (totalInput ?? 0) > 0`, and calls `resolveSplit`. When `!hasTotal`: the "your share" input appears (Bills/Splits) and the Total field shows the inferred sum as its placeholder with label `bills.totalAmountAuto`; when `hasTotal`: participant boxes show auto-share placeholders and the "Split equally" affordance appears.
- `app/(app)/bills/page.tsx` — removed `billSplitMode`; `resetSplitMode()` now only clears `billMyShare`. Bill `amount` field always editable (no more disabled "computed total" swap). `includeMe` is always true here.
- `app/(app)/transactions/page.tsx` — same for the Split-an-Expense form (`seSplitMode` removed; `includeMe` is the checkbox) and the group-loan form (`loanSplitMode` removed; `includeMe` always false; `loanUnassigned` = `computed.myShare` only when a total is typed).

**i18n:** added `bills.splitSmartHint` (combined explanation) and `bills.totalAmountAuto` to `locales/en.json` + `vi.json`. Old keys (`splitModeDivide/PerPerson/Hint`, `splitAutoHint`, `computedTotal`) left in place, now unused.

**Verification:** `tsc --noEmit` clean; full vitest 324 passing (incl. 20 in splits.test.ts); `eslint` on the 3 changed files — 0 errors (only pre-existing setState-in-effect / no-unused-expression warnings remain, untouched).

---

## 2026-06-03 — Rework Safe-to-Spend into a forward-looking daily allowance (branch claude/exciting-raman-cc0515)

**Problem reported:** The Safe-to-Spend KPI duplicated metrics already on the dashboard. It was `income − cashSpending − billsThisMonth`, i.e. just "income minus spending" with bills netted — the same backward-looking "what's left this month" idea that Savings Rate (a %), the Health Banner's "net" (`income − spending`), and the banner's own "after bills" line all already expressed. It never answered the question a safe-to-spend number exists for: how much can I spend from here to month-end without going under. User asked to enhance or replace it; said "you decide."

**Decision:** Replace the static total with a **forward-looking per-day allowance** (Simple/Copilot-style "safe to spend") — distinct from every other KPI because it's a *rate* over the days remaining, and it nets out the bills *still due* rather than all bills this month. Skipped the savings-reserve variant (no clean per-month savings-target concept exists yet — that'd be a separate feature).

**Formula:** `leftToSpend = monthIncome − monthCashSpending − upcomingBillsTotal` (bills still due, since already-paid bills are part of `monthCashSpending` — avoids double-counting). `dailySafeToSpend = leftToSpend / daysRemaining`, where `daysRemaining = daysLeft + 1` so today counts and it's never 0. Switched the bills input from `billsThisMonth` (all bills due this month, incl. already-passed) to `upcomingBillsTotal` (rest-of-month forecast, already computed on the page) — so `billsThisMonth` was removed.

**Changes:**
- `lib/calculations.ts` — `calcSafeToSpend` now wraps its result in `roundCents` and its comment reframed as "money left to spend for the rest of the month." New pure fn `calcSafeToSpendDaily(leftToSpend, daysRemaining)`: returns the shortfall unchanged when `leftToSpend < 0` (no allowance to give), returns the full leftover when `daysRemaining <= 0`, else `roundCents(leftToSpend / daysRemaining)`.
- `app/(app)/dashboard/page.tsx` — removed the `billsThisMonth` block; compute `leftToSpend` from `upcomingBillsTotal`, plus `daysRemaining`, `dailySafeToSpend`, `overspent`. The Safe-to-Spend StatCard now shows `${daily}/day` (indigo) with annotation `"{total} left · {days}d to go"` when on track, or the negative `leftToSpend` total (rose) with `"over for the month"` when overspent. HealthBanner still receives the leftover total via `safeToSpend={leftToSpend}` so its "after bills" line stays consistent.
- `locales/en.json` / `locales/vi.json` — new keys `perDay` ("/day" / "/ngày"), `safeToSpendNote` ("{total} left · {days}d to go"), `safeToSpendOver` ("over for the month").
- `lib/__tests__/calculations.test.ts` — added a `calcSafeToSpendDaily` suite (spread, cent-rounding, negative passthrough, zero-days) and a cent-rounding case for `calcSafeToSpend`.

**Verification:** `npx vitest run lib/__tests__/calculations.test.ts` → 234 passed. `tsc --noEmit` clean, `eslint` clean on changed files.

---

## 2026-06-03 — Smooth height animation for expandable groups (branch claude/tender-wiles-0213ec)

**Problem reported:** Expanding a group row (loans, splits, bills, merchant view) popped its body in instantly, snapping the rows below it down. User wanted the reveal to animate smoothly "instead of pushing the container after expanding."

**Root cause:** Every expandable group rendered its body with `{open && (<div>…</div>)}`. Conditional mount/unmount means there's no height to transition — the element appears at full height in one frame, so siblings jump.

**Change — new reusable component `components/ui/Collapsible.tsx`:** animates open/close by transitioning the CSS `grid-template-rows` from `0fr` → `1fr` (the standard zero-JS height trick — no `ref`/measuring, works for any content height). Outer div is `grid transition-[grid-template-rows] ease-out` toggling `grid-rows-[0fr]`/`grid-rows-[1fr]`; inner wrapper is `overflow-hidden min-h-0` so the body clips while collapsed and eases the rows below it down on expand. Default `duration={300}` (overridable). Honors `prefers-reduced-motion` via `motion-reduce:transition-none`. Content stays mounted while collapsed (clipped), which is fine for these small lists.

**Applied** (replaced `{open && (…)}` with `<Collapsible open={open}>…</Collapsible>`, body markup unchanged):
- `app/(app)/transactions/page.tsx` — open multi-person loan group, settled loan group, merchant-view transaction list, pending split group, settled split group, and the settled-splits History section reveal.
- `app/(app)/bills/page.tsx` — the Sharing History section reveal.

The chevron rotation (`transition-transform rotate-180`) already animated and now visually matches the body easing. Bills' multi-person *pending* cards are always-expanded breakdowns (no toggle), so they were left as-is.

**Verification:** `tsc --noEmit` clean; `eslint` 0 errors on changed files (only the two pre-existing `bills/page.tsx` purity/setState-in-effect warnings remain, untouched by this change).

---

## 2026-06-03 — Banner safe-to-spend dedup + smoother Collapsible (branch claude/unruffled-mccarthy-cbf03a)

User questions/asks:
1. Confirm splits/loans/shared-bills only log *their share as my expense* and never as income when paid back. **Verified correct** — no code change. Only `myShare` is a `type:'expense'` tx (`app/(app)/transactions/page.tsx:884`); every other-person share (fronted on pay + payback on settle) is `buildSplitTx`/loan tx = `type:'transfer'` with an empty counterparty (`lib/splits.ts:29`). Transfers never count as income/expense: `calcMonthIncome`/`calcMonthExpense` filter strictly (`lib/calculations.ts:39`), `aggregateMonthlyTotals` `continue`s past them (`:478`). Fronted cash also doesn't dent Safe-to-Spend (`calcMonthCashSpending` only counts transfers whose `toAccount` is a debt acct; a fronted share's toAccount is empty — `:98`).

2. **Health Banner restated Safe-to-Spend as a whole-month lump total** (`{net} net · {leftToSpend} after bills`) while the KPI card had already moved to the forward-looking *daily* allowance (`calcSafeToSpendDaily`). User flagged the redundancy/inconsistency. **Fix:** banner now shows the daily figure too, so both speak the same language.
   - `HealthBanner` (`app/(app)/dashboard/DashboardCharts.tsx`): added `dailySafeToSpend` prop; kept `safeToSpend` only to detect the overspent case. Second line is now `{net} net · {daily}/day to spend`, or `{net} net · {shortfall} over for the month` when `safeToSpend < 0`.
   - `app/(app)/dashboard/page.tsx`: pass `dailySafeToSpend={dailySafeToSpend}`.
   - i18n: removed `charts.afterBills`; added `charts.safeDaily` ("{amount}/day to spend") + `charts.safeOver` ("{amount} over for the month") in en + vi.

3. **Collapsible open animation still not smooth** — rewrote `components/ui/Collapsible.tsx`. Was the grid-template-rows `0fr→1fr` trick (interpolates fr units, not composited, reflows whole subtree). Now measures content height via `ResizeObserver` on an inner ref and animates exact `height` (0↔px) + `opacity` fade with `transition-[height,opacity] ease-out motion-reduce:transition-none`. Keeping height synced to live content means a nested expand (splits history has a nested Collapsible) re-animates the parent instead of clipping. Same `open`/`duration`/`className` API — all call sites unchanged.

**Verification:** `tsc --noEmit` clean; 234 calc tests pass; no stale `afterBills` refs.

---

## 2026-06-03 — Distinct Loan/Split identity for transfer-type ledger rows (same branch)

User: loan (and split) cash movements showed as generic blue "Transfer" in the transaction history; wanted a distinct icon + name while keeping `type:'transfer'` (so income/expense math is untouched). Chose scope **Loans + Splits** and **backfill existing** rows.

Changes:
- `components/CategoryIcon.tsx`: added `Loan` (HandCoins, violet) and `Split` (Users, teal) to `CATEGORY_ICONS`.
- `app/(app)/transactions/page.tsx` `buildLoanTx`: transfer category `'Transfer'`→`'Loan'`.
- `lib/splits.ts` `buildSplitTx`: transfer category `'Transfer'`→`'Split'` (covers both one-off-split fronting and shared-bill/split paybacks).
- `locales/en.json` + `vi.json`: `categories.Loan` / `categories.Split` (Cho vay / Chia sẻ).
- **Backfill (existing rows):** `lib/sheets.ts` new `setTransactionCategories(updates)` — writes column F in place via `values.batchUpdate` (no delete+append, so rows don't reorder; matches ids→sheet row from `Transactions!A2:A`). New route `app/api/transactions/backfill-categories/route.ts` (POST): loads loans+splits+transactions, maps each loan `principalTxId`/`repaymentTxIds`→'Loan' and split `frontedTxId`/`settleTxId`→'Split', updates only rows whose category differs (idempotent), invalidates transactions+dashboard cache, returns `{updated}`. Transactions page fires it once per browser (localStorage guard `nf_loan_split_cat_backfill_v1`) and `load()`s again if anything changed.

Notes: real account-to-account transfers (savings page `category:'Transfer'`) intentionally stay 'Transfer'. 'Loan'/'Split' don't pollute spending charts/category totals (those count only `type:'expense'`). Edit-form transfer category select still uses EXPENSE_CATEGORIES (won't list Loan/Split) — acceptable since these are managed via the loans/splits UI.

**Verification:** `tsc --noEmit` clean; 317 tests pass; eslint 0 errors (only pre-existing warnings).

---

## 2026-06-03 — "Editable but safe" for loan/split-owned ledger rows (same branch)

Context: after giving loan/split transfers a distinct Loan/Split category, user noticed the generic transaction editor could mis-handle them. Investigation: the generic transactions API is loan/split-UNAWARE (grep confirmed), and every ledger row (incl. these transfers) had inline pencil-edit + swipe-delete. Risks: editing amount/account desyncs the owning loan/split (its remaining + account-balance reconciliation) and swipe-delete orphans the owning record's txId. (Note: the category dropdown is actually HIDDEN for `type:'transfer'` — `form.type !== 'transfer'` gate — so the original "shows expense categories" worry was moot.)

User chose **"editable but safe"**: keep harmless edits (date/description), lock the rest.

Changes (`app/(app)/transactions/page.tsx`):
- New `managedTxIds` memo = Set of all loan `principalTxId`/`repaymentTxIds` + split `frontedTxId`/`settleTxId`. `editManaged = !!editTarget && managedTxIds.has(editTarget.id)`.
- Edit modal when `editManaged`: violet hint banner (`t('transactions.managedRowHint')`, HandCoins icon); type tabs, amount `<input>`, from-account & to-account `<Select>`s all `disabled` (+ `disabled:opacity-60 disabled:cursor-not-allowed`). Date + description stay editable. Category select is already hidden for transfers, and locked type tabs prevent flipping it via handleTypeChange.
- Merchant view's edit pencil opens the same modal, so it's covered too.
- Swipe-delete: `SwipeableRow` gains `managed` prop → passes `disabled` to `SwipeToDelete`. `components/ui/SwipeToDelete.tsx` gained a `disabled?` prop (early-returns children with no drag wrapper, AFTER all hooks to respect rules-of-hooks). Managed rows = no swipe/delete; remove them via the Loans/Splits UI (whose DELETE routes cascade properly).
- i18n: `transactions.managedRowHint` (en + vi).

Why safe: with amount/account/type unchanged, the transactions PUT (reverse-old + apply-new) nets zero balance change; only date/description differ. Minor accepted cosmetic: editing the transfer's date doesn't change the loan/split record's own stored date.

**Verification:** `tsc --noEmit` clean; 317 tests pass; eslint 0 errors (only pre-existing setState-in-effect warnings).

---

## 2026-06-03 — Unlock amount editing on loan/split-owned rows with write-back sync (same branch)

User refined "editable but safe": amount SHOULD be editable (category is the only truly-fixed thing). Design decision: amount is cleanly per-row editable (lives on each transfer) so it can be synced back; `account` is a SHARED identity (a loan's many paybacks share one account; a split has two cash legs) and `type` must stay `transfer` — so those stay locked, category strict.

Changes (`app/(app)/transactions/page.tsx`):
- Amount `<input>` no longer `disabled` for managed rows (account selects + type tabs stay disabled; category still hidden for transfers).
- New `syncOwnerAmount(original, newAmount)` called from `handleSave` after the transactions PUT when `managedTxIds.has(editTarget.id)` && amount changed:
  - **loan principal** (`principalTxId`): set `loan.principal = newAmount`; recompute `settled = repaidAmount >= roundCents(newAmount) - 0.005`; POST /api/loans (bare = metadata upsert).
  - **loan repayment** (`repaymentTxIds`): `repaidAmount = max(0, repaid - original.amount + newAmount)`; recompute settled vs principal; POST /api/loans.
  - **split** (`frontedTxId`/`settleTxId`): set `split.amount = newAmount`; POST /api/splits; then also PUT the OTHER cash leg (sibling fronted/settle tx) to the new amount so both legs stay equal.
  - Throws on any failure → handleSave's catch reloads to resync. `load()` runs after success too.
- Balance correctness: the edited row's balance is handled by the generic transactions PUT (reverse original + apply updated on the unchanged account); loan number fields are metadata-only; the split sibling PUT adjusts the second leg (settled split nets zero on the account, unsettled leaves them owing the new amount).
- Hint updated (`transactions.managedRowHint`, en+vi): "Editing the amount also updates the linked loan/split. The account, type and category stay fixed to keep everything in sync."

Best-effort caveat (accepted by user): for a split this syncs the person's share + both cash legs, but does NOT rebalance the original group total or your own recorded expense share. Swipe-delete stays disabled for managed rows (deleting from the ledger would orphan the owning record — remove via Loans/Splits, whose DELETE cascades).

**Verification:** `tsc --noEmit` clean; 317 tests pass; eslint 0 errors.

---

## 2026-06-02 — Show negative "after bills" instead of flooring at $0.00 (branch claude/negative-balance-display-kPg8b)

**Problem reported:** On the dashboard "Watch spending" card, the "after bills" figure (safe-to-spend) was clamped to `$0.00` whenever bills exceeded what was left. The user couldn't see the actual shortfall — e.g. it showed `$0.00 after bills` when they were really under. They asked to surface the real negative amount so they know exactly how far under they are.

**Root cause:** `calcSafeToSpend(income, spending, bills)` returned `Math.max(0, income - spending - bills)`, flooring any deficit to 0.

**Changes:**
- `lib/calculations.ts` — `calcSafeToSpend` now returns the raw `income - spending - bills` (can be negative). Added a comment explaining the deficit is intentionally surfaced. `formatCurrency` already renders the minus sign, so no display plumbing was needed.
- `app/(app)/dashboard/DashboardCharts.tsx` — the "after bills" value in the spending-status card is now coloured rose (`text-rose-600 dark:text-rose-400`) when `safeToSpend < 0`, matching the app's existing over/negative convention (e.g. the budget "over" label); stays slate when ≥ 0. The dashboard StatCard for safe-to-spend already keyed its colour/bg off `safeToSpend > 0`, so it now correctly shows rose for a negative value with no change.
- `lib/__tests__/calculations.test.ts` — updated the two `calcSafeToSpend` cases that asserted the old floor: `(5000, 5500, 0)` now expects `-500`, `(1000, 800, 300)` now expects `-100`. Renamed them to describe surfacing the shortfall.

**Verification:** `npx vitest run lib/__tests__/calculations.test.ts` → 225 passed.

---

## 2026-06-02 — Safe-to-Spend made cash-aware (counts debt paybacks) (branch claude/hardcore-brahmagupta-59dff5)

**Problem reported:** Safe-to-spend mirrored net income but ignored money paid toward debt. Example: $1000 net income, pay back $900 on a credit card → safe-to-spend still showed $1000. Root cause: the dashboard fed `calcMonthExpense` (which sums only `type === 'expense'`) as the "spending" arg, and a credit-card payback is a `type === 'transfer'` (cash → debt account), which every aggregation deliberately skips. So debt paybacks never reduced safe-to-spend.

**Decision (user-chosen):** Use a **cash model** for safe-to-spend — count money when it actually leaves the bank: card payments/debt paybacks count; card *purchases* don't count until paid. This avoids double-counting a card purchase and its later payoff. (The accrual `calcMonthExpense` is unchanged and still drives savings rate / MoM — those are a separate concept.)

**Changes:**
- `lib/calculations.ts` — new pure fn `calcMonthCashSpending(transactions, accounts, monthKey)`. Sums, for the given month: (1) `expense` tx whose `account` is NOT a credit/loan account (cash out of a deposit account), plus (2) `transfer` tx whose `toAccount` IS a credit/loan account (payment settling debt). Ignores card charges, deposit-to-deposit transfers, and income. Uses the existing hoisted `roundCents`.
- `app/(app)/dashboard/page.tsx` — import `calcMonthCashSpending`; compute `monthCashSpending = calcMonthCashSpending(transactions, accounts, thisMonth)` and pass it (instead of `monthSpending`) into `calcSafeToSpend(monthIncome, monthCashSpending, billsThisMonth)`. `monthSpending` (accrual) still used everywhere else (savings rate, etc.).
- `lib/__tests__/calculations.test.ts` — new `calcMonthCashSpending` suite (6 cases): deposit-account expenses count; card charges ignored; payments into a debt account count; charge+payoff in one month = single count (no double-count); deposit→deposit transfer ignored; income/other-month ignored.

**Not changed / known edge case:** income posted directly to a debt account (e.g. a card refund, `type === 'income'` on a credit account) is still included in `monthIncome` for safe-to-spend; it isn't spendable cash, but it's rare and `calcMonthIncome` is shared with savings rate. Bills (`billsThisMonth`) left as-is — separate forecast construct, user didn't raise it.

**Verification:** `npx vitest run lib/__tests__/calculations.test.ts` → 225 passed. `tsc --noEmit` clean.

---

## 2026-06-02 — PR6 deferred: dead-code sweep + batch read endpoint (branch claude/pr6-deferred-cleanup)

The two parts intentionally left out of the original PR6 (performance/cleanup), done off master.

**1. Dead/legacy code removal (zero non-test references, confirmed with `grep -rn`):**
- `lib/calculations.ts`: removed `calcDebtScore` (the "legacy, retained for back-compat" debt-to-asset score — only tests referenced it), `calcGoalProgress`, `calcCategoryPct`, and `calcPaycheckEffectiveRate`. Each had no internal callers and no app usage. `calcProjectedSpend` was *kept* — it looked unused externally but is called internally by `calcSpendingPace`.
- `lib/utils.ts`: removed `formatPercent` (no references anywhere, not even a test).
- `lib/__tests__/calculations.test.ts`: removed the four now-orphaned `describe` blocks and their import names in sync (19 tests removed: 302 → 283).
- Checked but **kept**: `lib/csv.ts` (`transactionsToCsv` is used by the transactions page) and `lib/retry.ts` (all exports are live — `withRetryProxy` is used by `sheets.ts`/`auth.ts`, and `withRetry`/`isRetryableError`/`backoffDelay` are used internally by it; the test-only external counts were misleading because the calls are intra-file).

**2. Batch read endpoint (cut per-page round-trips + Sheets quota):**
- Added `batchGetSheets(accessToken, spreadsheetId, keys[])` to `lib/sheets.ts`, mirroring `batchGetDashboardData`. It fetches the always-present sheets (accounts/transactions/bills/paychecks/budgets/goals) in a single `spreadsheets.values.batchGet` (UNFORMATTED_VALUE), and routes Contacts/Splits through their existing getters since those tabs may not exist yet and a missing range fails the whole batch. All reads run concurrently. Exposes `BATCH_KEYS` and a `BatchKey` type.
- Extracted shared row parsers so the batch path and the single-resource getters can't drift: `rowToAccount`, `rowToGoal`/`parseGoals` (preserves the position sort), `rowToBudget`/`parseBudgets`. `getAccounts`/`getGoals`/`getBudgets` now delegate to these.
- New route `app/api/batch/route.ts`: `GET /api/batch?keys=a,b,c`. It reuses the **same per-resource cache keys** (`accounts:<id>`, `bills:<id>`, …) the individual GET routes use and mirrors each resource's TTL — so the mutating routes' existing `invalidateCache()` calls keep it fresh with zero extra wiring. Only cache-missing keys hit Sheets. Invalid/empty `keys` → 400; Sheets failure → 500.
- `app/(app)/bills/page.tsx`: replaced the 6-request fan-out (`/api/bills,accounts,paychecks,transactions,contacts,splits`) with one `/api/batch` call.
- `app/(app)/savings/page.tsx`: replaced the 3-request fan-out (`/api/accounts,transactions,goals`) with one `/api/batch` call.

No new sheets test added: the codebase tests only pure functions (no googleapis/module mocking anywhere), and the extracted parsers are behavior-identical to the already-exercised getters.

Verified: `tsc --noEmit` clean; eslint 0 errors (only pre-existing `set-state-in-effect` + `_lastCol` warnings); 283 tests pass.

---

## 2026-06-02 — Budget rollover: fixed cap, deficit-only on usage (branch claude/budget-calculation-bug-INfrq)

**Request:** the budget cap must stay **fixed**. When rollover is on, only last month's **overspend** should carry into this month's progress-bar usage; an **underspend** carries nothing (a new month starts at 0 used). Master had reverted to the two-way carryover model (`effectiveBudget = 2·base − prevMonthSpend`), which *moves the cap* up on underspend / down on overspend — the wrong behavior.

**Change (replaces the two-way model with deficit-only-on-usage):**
- `lib/calculations.ts`: removed `calcRolloverCarryover`/`calcEffectiveBudget`; added `calcRolloverDeficit(baseBudget, prevMonthSpend) = max(0, prevMonthSpend − baseBudget)` and `calcEffectiveSpent(spent, rolledOverDeficit) = spent + rolledOverDeficit`.
- `app/(app)/planning/page.tsx`: replaced `effectiveMonthlyAmount`/`carryoverAmount` with a single `rolledOverDeficit(budget)` (0 when rollover off). `totalBudgeted` sums the **fixed** `monthlyAmount`; `overBudgetCount` compares `calcEffectiveSpent(spent, deficit)` to the fixed cap. Per-budget: `monthly = monthlyAmount` (fixed), `usage = spent + rolledOver`; `pct`/`over`/`remaining`/`projected` use `usage`; `momDiff`/`categoryPct` still use actual `spent`. `BudgetItem` now takes `rolledOver`/`usage`, the header shows `usage / cap`, and the meta badge is a single rose `+{deficit} {t('planning.rolledOver')}` ("from last month") shown only when `rolledOver > 0` (no more green surplus badge).
- `lib/__tests__/calculations.test.ts`: swapped the carryover/effective-budget suites for `calcRolloverDeficit` (surplus→0, overspend→overage, exact/new→0) and `calcEffectiveSpent` (usage = spend + deficit).

Note: editing a budget still recomputes the deficit against the current cap (no per-month cap history is stored) — accepted per user as the intended/"normal" behavior. Branch was reset to latest master (9687d5a) before applying this, since earlier snapshot/revert work on it was abandoned.

Verified: `tsc --noEmit` clean; eslint 0 errors (pre-existing setState-in-effect warning only); 298 tests pass.

---

## 2026-06-02 — Loan create/payback: write cash transaction + loan atomically server-side (branch claude/awesome-goldberg-6BQLc)

**Goal:** Complete the money-flow consistency pass. Loan create and payback still posted the cash `transfer` transaction and the loan as two separate client requests (`/api/transactions` then `/api/loans`). A failure between them could leave a loan with no matching ledger row, or an orphan transfer with no loan. Now mirrors the delete path: one request writes both.

**Changes:**
- `app/api/loans/route.ts` — `POST` now accepts either a bare `Loan` (back-compat / note-only) or `{ loan, tx }`. When `tx` is present it `addTransaction`s it, applies the balance via `applyTransactionToBalances(accounts, tx, 'apply')`, persists changed accounts, and invalidates transactions/accounts/dashboard/badges caches — then upserts the loan. Added `addTransaction` import and `Transaction` type. Extracted a shared `persistChanged()` helper (identity-check on the accounts array) now used by both POST and DELETE.
- `app/(app)/transactions/page.tsx` — `handleAddLoan` and `handleRecordPayback` no longer POST to `/api/transactions` separately; they send `{ loan, tx }` (or `{ loan }` for note-only) to `/api/loans` in a single call. The loan object already carries the tx id in `principalTxId` / `repaymentTxIds`, so the reference matches what the server persists.

**Notes:**
- `buildLoanTx` sets `createdAt`, so same-day replay ordering during reconcile is preserved.
- This closes the create/payback gap flagged in the earlier audit; the loan↔transaction lifecycle (create, payback, delete) is now fully server-side and balance-consistent.

**Verification:** `npm run typecheck` clean, `npm run lint` 0 errors (pre-existing warnings only), `npm test` 309/309 passing.

---

## 2026-06-02 — Loan delete: reverse + delete linked cash transactions server-side (branch claude/awesome-goldberg-6BQLc)

**Goal:** Part of a money-flow consistency pass (sync transactions with accounts/paychecks/loans). A loan's principal and each payback are real `transfer` transactions that move account balances. Deleting a loan reversed those transactions in a **fragile client-side loop** (`handleDeleteLoan`): it DELETE'd each linked tx id one-by-one, then deleted the loan. If the page closed or a request failed mid-loop, you could end up with the loan gone but live orphan transfers still distorting balances (or partial reversal).

**Fix:** Moved the cascade into the loans API so it's atomic within one request.
- `app/api/loans/route.ts` — `DELETE` now loads loans, finds the target loan, deletes it, then collects `[principalTxId, ...repaymentTxIds]`, and for each still-existing transaction reverses its balance effect via `applyTransactionToBalances(working, tx, 'reverse')` and deletes the row, persisting only changed accounts with `upsertAccount`. Invalidates transactions/accounts/dashboard/badges caches when any tx was reversed. Added imports (`getTransactions`, `deleteTransaction`, `getAccounts`, `upsertAccount`, `applyTransactionToBalances`, `Account`). Mirrors the transactions/paychecks DELETE pattern.
- `app/(app)/transactions/page.tsx` — `handleDeleteLoan` no longer loops over `/api/transactions` DELETE (that would now double-reverse balances). It just DELETEs the loan and calls `load()` to refresh when the loan had any linked cash transaction.

**Notes:**
- Loan create/payback still post the tx then the loan from the client (tx-first, with error toast). A mid-step failure there can still orphan a transfer; not changed in this pass (lower risk than delete, and the existing flow already posts the balance-affecting tx first).
- Bill deletion intentionally leaves past payment expense transactions in place — a paid bill is a real historical expense, not owned by the recurring template.

**Verification:** `npm run typecheck` clean, `npm run lint` 0 errors (pre-existing warnings only), `npm test` 309/309 passing.

---

## 2026-06-02 — Paycheck delete now reverses its deposit (branch claude/awesome-goldberg-6BQLc)

**Bug (user):** "for the paycheck, it is only calculate the amount to deposit… we still don't have any formula that handle removal if we delete or change the paycheck amount, my account is messed up."

**Root cause:** Logging a paycheck created TWO unlinked records — a Paychecks row, plus a separate income `Transaction` (with its own random `generateId()`) that actually drives the account balance. `DELETE /api/paychecks` only deleted the Paychecks row, leaving the deposit transaction in the ledger. Since balances are reconciled from the transaction ledger, the deposit lingered and the account balance stayed inflated. There was also no link between the two, so the orphan deposit couldn't be found, and no edit path existed (changing an amount = delete + re-add, which left the orphan behind).

**Fix:** Make the paycheck *own* its deposit transaction via a shared id, and reverse it on delete.
- `app/(app)/paychecks/page.tsx` — `handleSave` now posts the auto-created deposit transaction with `id: entry.id` (the paycheck's id) instead of a fresh `generateId()`, so the paycheck and its deposit are deterministically linked.
- `app/api/paychecks/route.ts` — `DELETE` now, after removing the Paychecks row, looks up the transaction whose id equals the paycheck id; if found it calls `deleteTransaction` and reverses the balance via `applyTransactionToBalances(accounts, tx, 'reverse')`, persisting only changed accounts with `upsertAccount` (mirrors the transactions DELETE route). Added imports (`getTransactions`, `deleteTransaction`, `getAccounts`, `upsertAccount`, `applyTransactionToBalances`) and now invalidates `transactions`, `accounts`, and `badges` caches too. No-ops cleanly when a paycheck has no deposit account, and for legacy paychecks whose unrelated-id transaction can't be linked.

**Notes:**
- Forward-looking only. Paychecks logged BEFORE this change still have a random-id deposit transaction that can't be auto-linked, so deleting them won't reverse the deposit. Existing inflated balances must be repaired by manually deleting the leftover "Paycheck" income transactions on the Transactions page (then Settings → reconcile). Not auto-migrated — would require a fuzzy paycheck↔transaction match against real financial records.
- "Change the paycheck amount": there's still no in-place edit UI; the supported flow is delete + re-add, which is now balance-correct because delete reverses the old deposit and the re-add posts a fresh linked one.

**Verification:** `npm run typecheck` clean, `npm run lint` 0 errors (pre-existing warnings only), `npm test` 309/309 passing.

---

## 2026-06-02 — Revert budget rollover calculation to its original model (branch claude/blissful-brown-R7bUj)

**User request:** The rollover iterations that followed the original feature (the deficit-only redefinition + the frozen monthly-cap snapshot, all shipped earlier today) confused them. Lowering a budget amount showed a phantom "from last month" deficit that *re-raising the amount back to the initial value did not clear* — because the snapshot had frozen the lowered cap. They asked to **keep the Budget Rollover setting/toggle** but **revert the calculation code back to how it worked when the feature was first added** (`e3d5d39`), undoing all my later "fix" iterations (d5ae700 snapshot, 2ddd0ca edit-stability, 197d27d carry-from-history).

**Why the original model fixes the complaint:** `e3d5d39` has **no snapshot** — it derives everything live from the current cap and last month's actual spend, so restoring a budget amount immediately restores the display. The stuck-deficit class of bug can't occur because nothing is frozen.

### Restored the original two-way carryover model
- `carryover = baseBudget − prevMonthSpend` — positive (surplus) → larger effective cap; negative (overspend) → smaller effective cap.
- `effectiveBudget = baseBudget + carryover` — the **cap/denominator** moves, not the spent/numerator. (Deficit-only `usage = spent + deficit` is gone.)

### Files
- **`lib/calculations.ts`** — removed `calcRolloverDeficit`/`calcEffectiveSpent`; restored `calcRolloverCarryover` + `calcEffectiveBudget`.
- **`lib/__tests__/calculations.test.ts`** — swapped the deficit/effective-spent suites (incl. the snapshot regression test) back for the original `calcRolloverCarryover`/`calcEffectiveBudget` suites. Suite: **309 pass.**
- **`types/index.ts`** — removed `Budget.activeMonth`/`prevMonth`/`prevCap`.
- **`lib/sheets.ts`** — removed `monthKey` (export), `monthlyEquivalent`, and `reconcileBudgetMonths`; `getBudgets` range `A2:H200` → `A2:E200` (no snapshot parse); `upsertBudget` drops the snapshot write (`deleteRowById` last col `H` → `E`; appends 5 cols). Legacy cols F–H in existing sheets are now simply ignored (harmless leftover data; rows are deleted whole on upsert so they don't accumulate).
- **`app/api/budgets/route.ts`** — GET no longer imports/calls `reconcileBudgetMonths`; returns `getBudgets` directly.
- **`app/(app)/planning/page.tsx`** — import → `calcRolloverCarryover`/`calcEffectiveBudget`; `saveBudget` no longer writes the snapshot (`{ id, category, amount, period, position }` only); replaced `rolledOverDeficit()` with `effectiveMonthlyAmount()` + `carryoverAmount()`; `totalBudgeted`/`overBudgetCount` and per-budget `monthly`/`pct`/`over`/`remaining`/`projected` use the effective cap with plain `spent` (no more `usage`/`rolledOver`); `BudgetItem` takes `carryover` instead of `rolledOver`/`usage`, header shows `spent / effectiveCap`, and the meta badge is the two-way `+/−$X rollover` pill (emerald surplus / rose deficit).
- **`locales/en.json` + `vi.json`** — added `planning.rollover` ("rollover" / "chuyển tiếp") for the badge. `planning.rolledOver` left in place (now unused).

**Kept (per user):** the Budget Rollover toggle in Settings, the `budgetRollover` setting + its Sheets persistence (`e3d5d39`).

Verified: `npm run typecheck` clean, `npm run lint` 0 errors (25 pre-existing warnings), `npm test` 309/309 pass, `npm run build` succeeds.

---

## 2026-06-02 — Roll over last month's overspend even without a frozen snapshot (branch claude/budget-rollover-carry-from-history)

**Bug (user):** All Planning budgets showed `$0.00` used with empty bars at the start of June, even though the "vs last mo" line and 3-month average proved last month had real spending — e.g. Shopping ($291.67/mo cap) spent ~$1,338 and Transportation ($150 cap) spent ~$213 last month (both **overspent**). Nothing rolled over. "the amount isn't roll over too… I will need to keep that amount over the next month if overspent and the progress bar should display with proper percentage."

**Root cause:** `rolledOverDeficit()` returned `0` whenever `budget.prevMonth !== prevMonthKey || prevCap === undefined`. The frozen-cap snapshot (shipped earlier today) is only captured at a month boundary going forward, and the **first reconcile this month already advanced these legacy budgets to `activeMonth = '2026-06'` with an empty snapshot** — so they carry nothing until *next* month. The transaction history needed to compute the overspend was available, but the gate refused to use it.

**Decision (user):** make the overspend carry in **now**, from history, using last month's cap.

**Fix — `app/(app)/planning/page.tsx`:**
- `rolledOverDeficit()` now picks `lastMonthCap = (prevMonth === prevMonthKey && prevCap !== undefined) ? prevCap : monthlyAmount(budget)` — prefer the frozen cap when present (accurate across cap edits), otherwise **fall back to the budget's current monthly cap**. So `calcRolloverDeficit(lastMonthCap, prevSpentForCategory(cat))` carries a genuine prior overspend immediately instead of waiting a full month.
- `saveBudget()` now **freezes the pre-edit cap** the first time a snapshot-less budget is edited: `hasSnapshot = base.prevMonth === prevMonthKey && base.prevCap !== undefined`; when false it sets `prevMonth = prevMonthKey`, `prevCap = monthlyAmount(base)` (the OLD amount). Without this, the current-cap fallback would let lowering a cap retroactively turn last month's under-cap spend into a fabricated deficit (the d5ae700 bug). Freezing the old cap keeps the carried overspend measured against the real prior cap; changing this month's amount only moves the bar's denominator. The server's `upsertBudget` then persists the snapshot.

**Behavior note:** because the fallback uses transaction history, a budget whose category was overspent last month carries that overspend in even if it lacks a snapshot — including, by design, a newly added budget on a previously-overspent category. Surplus/underspend never carries (deficit-only). Requires the **Budget Rollover** setting to be ON.

**Tests:** pure-function suite unchanged (the cap-selection logic lives in the component); `calcRolloverDeficit`/`calcEffectiveSpent` still green. Verified `tsc --noEmit` clean, eslint 0 errors (pre-existing warnings only), 306 tests pass.

---

## 2026-06-02 — Stop budget edits from making the rollover bar jump/fill (branch claude/budget-rollover-progress-bar-V50Ng)

**Bug (user):** "When I change the budget amount, the progress bar goes full and it brings last month's number, subtracting it from the new budget I just set." Carry-in rollover (frozen `prevCap`, shipped earlier today) was correct in the math, but **editing the amount** still misbehaved in the UI.

**Root cause:** `saveBudget` in `app/(app)/planning/page.tsx` rebuilt the optimistic `Budget` object from the form only — `{ id, category, amount, period }` — **dropping** `position`/`activeMonth`/`prevMonth`/`prevCap`. So immediately after an edit the local row had no snapshot → `rolledOverDeficit()` returned 0 and the bar briefly shrank; then the next `/api/budgets` load returned the server-preserved snapshot and the bar **jumped back** to include the carried-over deficit (looking like the edit "filled" it). The deficit denominator is the new `amount`, so a lowered cap made the jump land at/over 100%.

**Decision (user):** keep the **carry-in / fill-the-bar** behavior (a genuine prior overspend should eat into this month's bar) — only kill the edit-time jump.

**Fix — `app/(app)/planning/page.tsx` `saveBudget`:** carry the existing row's snapshot through the edit. `const base = editBudget ?? sameCategory;` then the new budget includes `position/activeMonth/prevMonth/prevCap` from `base`. Now the optimistic state matches what the server stores, so the bar is stable across an edit. Because `prevCap` is the **frozen** last-month cap (untouched by the edit), changing this month's `amount` only moves the bar's denominator — it can never fabricate or resurrect a deficit. (Server `upsertBudget` already preserved these fields; this aligns the optimistic UI with it.)

**Tests:** existing `calcRolloverDeficit(500, 499.36) === 0` frozen-cap regression in `lib/__tests__/calculations.test.ts` still covers the "edit can't invent a deficit" math. Verified `tsc --noEmit` clean, eslint 0 errors (pre-existing warnings only), 306 tests pass.

---

## 2026-06-02 — Make budget rollover accurate via a frozen monthly-cap snapshot (branch claude/budget-calculation-bug-INfrq)

**Bug:** After lowering a budget (e.g. Insurance $500 → $110), the Planning card showed the spent amount and progress bar inflated by a phantom "+$X from last month" deficit, turning the bar full and red ("$279.36 over") even though nothing was spent this month. The Dashboard and reports correctly showed the category as **not** over budget, so the views disagreed.

**Root cause:** the opt-in rollover (Planning only) computed `rolledOverDeficit = max(0, prevMonthSpend − currentBudget)` and displayed `usage = spent + rolledOverDeficit`. Because the deficit was measured against the **current** cap and `Budget` stored only a single `amount` (no per-month history), lowering the cap retroactively reinterpreted last month: $499.36 spent under the old $500 cap (not overspent) exceeded the new $110 cap → fabricated $389.36. Dashboard/`BudgetBars` use plain `spent`, hence the mismatch.

**Decision (user):** keep carrying a real prior overspend **into this month's bar** (old behavior), but make it accurate so editing the cap never invents a deficit. This requires knowing last month's *actual* cap, which wasn't stored — so we now snapshot it.

**Data model — `types/index.ts`:** `Budget` gained `activeMonth?`, `prevMonth?`, `prevCap?`. `activeMonth` (YYYY-MM) is the month the current `amount` has been the active cap for; at each month rollover the just-ended month is frozen into `prevMonth`/`prevCap` (the monthly-equivalent cap that was active then).

**Persistence — `lib/sheets.ts`:**
- Budgets now span cols A–H (was A–E). `getBudgets` reads/maps F=`activeMonth`, G=`prevMonth`, H=`prevCap`; range `A2:H200`.
- `upsertBudget` preserves the snapshot fields across edits (merges from the existing row; a brand-new budget starts `activeMonth = current month` and carries nothing until it has lived a full month). Writes all 8 cols; delete extent `H`. `deleteRowById` deletes the whole row, so extra cols are safe.
- Added `monthKey(date?)`, `monthlyEquivalent(amount, period)`, and `reconcileBudgetMonths(...)`: on the first load of a new month it freezes `prevMonth = oldActiveMonth`, `prevCap = monthlyEquivalent(amount, period)`, `activeMonth = currentMonth` via an **in-place** `F:H` batch update (no row reordering). Legacy budgets with no prior `activeMonth` carry nothing the first time (we can't know a past cap → no phantom); accurate from the next month on. Only writes when a month actually changed.
- The batch readers (`A2:D200`) for the Dashboard are untouched — they don't need snapshots.

**Route — `app/api/budgets/route.ts`:** GET now calls `reconcileBudgetMonths` after `getBudgets` (cache-miss path) and caches/returns the reconciled budgets.

**UI — `app/(app)/planning/page.tsx`:** restored the `budgetRollover`-gated rollover, but `rolledOverDeficit(budget)` now returns `0` unless `budget.prevMonth === prevMonthKey` and `budget.prevCap` is set, otherwise `calcRolloverDeficit(budget.prevCap, prevSpentForCategory(cat))` — i.e. last month's spend vs last month's **frozen** cap. `usage`/`pct`/`over`/`remaining`/`projected`/`overBudgetCount` and the "+$X from last month" badge use that accurate deficit. Net effect: lowering Insurance to $110 (under $500 last month) shows `$0 / $110`, empty bar, no badge; a genuine prior overspend still carries into the bar.

**Tests — `lib/__tests__/calculations.test.ts`:** added a regression asserting `calcRolloverDeficit(500, 499.36) === 0` (frozen cap) while `calcRolloverDeficit(110, 499.36) ≈ 389.36` (the old phantom).

**Note:** Dashboard still shows current-month actual spend only (separate data path, no snapshots) — intentional; Planning is the surface that reflects carry-over.

Verified: `tsc --noEmit` clean; eslint 0 errors (only the pre-existing planning setState-in-effect + sheets `_lastCol` warnings); 299 tests pass (223 in the calculations suite).

---

## 2026-06-02 — Loans/IOU tracker + split bills count only my share

**Goal (per user decisions):** Add a personal lend/borrow (IOU) tracker, and make the Bills section's monthly/cashflow totals reflect only the user's share of split bills.

**Loans / IOUs** — a two-way tracker in the Transactions section. Money model: lending moves cash **out of an existing account** (no new account is created) via a `transfer` transaction with an empty counterparty, so it shifts the balance but is **not** counted as spending or income (transfers are already excluded from those aggregates). Repayment moves cash back **in** the same way. Borrowing is the mirror. Supports **partial paybacks** (running remaining, auto-settles at zero). An account is optional — with none picked, the loan is a pure note with no balance effect.
- `types/index.ts` — new `Loan` interface: `{ id, direction: 'lent'|'borrowed', contactId, contactName, account, principal, repaidAmount, date, note, settled, settledDate, principalTxId, repaymentTxIds[] }`.
- `lib/sheets.ts` — `Loans` tab (`A:M`, lazily auto-created via `ensureSheet`/`isMissingTabError`) with `getLoans`/`upsertLoan`/`deleteLoan`; `repaymentTxIds` stored pipe-joined. Added `Loan` to type imports + `LOANS_HEADER`.
- `lib/auth.ts` — new spreadsheets provision a `Loans` tab + header.
- `app/api/loans/route.ts` — GET (cached `loans:<id>`, SHORT TTL), POST upsert, DELETE.
- `lib/calculations.ts` — pure `calcLoanRemaining(principal, repaidAmount)` → `max(0, round(principal − repaid))`; 6 new tests in `lib/__tests__/calculations.test.ts`.
- `app/(app)/transactions/page.tsx`:
  - Reuses the existing **Contacts** list (fetches `/api/contacts`, inline "+ Add new contact"); fetches `/api/loans` in `load()`.
  - Module-level `buildLoanTx(direction, kind, amount, account, desc, date)` builds the cash `transfer` (cash out when lending principal or repaying a borrow; cash in otherwise; empty counterparty); `roundCents` helper.
  - Header **"Loans"** button (with open-count badge) + a summary card (owed-to-you / you-owe) — both open the Loans modal.
  - **Loans modal** (the "container"): inline add-loan form (direction toggle, contact, amount, account, date, note), owed/you-owe totals, open loans with remaining + progress bar + inline **Record payback** form, and a settled section. `handleAddLoan`/`handleRecordPayback`/`handleDeleteLoan`/`handleAddLoanContact`. Adding/repaying with an account also posts the cash transfer and calls `load()` to refresh balances; deleting a loan reverses all its linked transfers.
- i18n: new `loans.*` block in `locales/en.json` + `locales/vi.json`.

**Split bills → my-share-only totals** (`app/(app)/bills/page.tsx`): added module-level `myBillShare(bill)` (= `calcSplitShares(amount, splitAmount).mine` for shared bills, else full amount). The **Monthly** summary card, the cashflow calendar (`totalBillsAmt` + day tooltips), and the timeline (`totalThisMonth` + titles) now use `myBillShare` so they reflect what actually leaves your account. The per-bill card still shows the full amount plus the `you X / them Y` badge. (Dashboard bill forecast still uses full amounts — possible follow-up.)

**Verification:** `npm run typecheck` clean, `npm run lint` 0 errors (pre-existing warnings only), `npm test` 305/305 passing (299 prior + 6 new `calcLoanRemaining` tests).

---

## 2026-06-02 — Shared/split bills with "Owed to You" tracking

**Goal:** Let a bill be shared with another person. **Final money model (per user decision):** marking a shared bill paid records **only your own share** as the expense — the other person covers their part separately. The other person's share is tracked in a new **"Owed to You"** section with a Transferred checkbox; this tracker is **purely informational and creates no transactions**. Because the expense is already just your share, Spending / category totals / Safe-to-Spend / Reports / balances are all correct immediately, with no offsetting/refund entries. Contacts are reusable but kept minimal.

(Note: this shipped in two commits — the first implemented a "front the full amount, then post an offsetting refund when they pay you back" model; the second simplified to the "expense = my share, informational tracker" model described here. This entry reflects the final shipped behavior.)

**Data model:**
- `types/index.ts`:
  - `Bill` gained `splitContactId?: string` and `splitAmount?: number` (the other person's share of `amount`; your share = `amount - splitAmount`).
  - New `Contact` interface `{ id, name, createdAt }` — reusable people you split with.
  - New `Split` interface — one "owed to you" record created per split-bill payment: `{ id, billId, billName, contactId, contactName, amount, category, account, date, settled, settledDate }`. `billName`/`contactName` are denormalized for display; `category`/`account`/`date` capture how the bill was paid (context only); `settled`/`settledDate` track whether they've paid you. No transaction is linked — settling is informational.

**Persistence (`lib/sheets.ts`):**
- Added a generic `ensureSheet(sheets, spreadsheetId, title, header)` helper that lazily creates a tab + header row on demand (so spreadsheets provisioned before this feature get `Contacts`/`Splits` without a migration — mirrors the existing NetWorthHistory pattern).
- Added `isMissingTabError(err)` — the lazy-create `catch` for `getContacts`/`getSplits` now only swallows a missing-tab error (HTTP 400 / "Unable to parse range") and rethrows real failures (network/auth/5xx) instead of masking them as empty.
- Bills now persist split columns I/J. Extracted a shared `rowToBill` parser (legacy 8-col rows simply parse as unsplit). `getBills`, `upsertBill`, and both batch readers (`batchGetBadgesData`, `batchGetDashboardData`) use the wider `Bills!A2:J200` range / shared parser. `upsertBill`/`deleteBill` last-col bumped to `J`.
- New `Contacts` tab (`A:C`) CRUD: `getContacts`/`upsertContact`/`deleteContact` (lazy-ensure on read/write).
- New `Splits` tab (`A:K`) CRUD: `getSplits`/`upsertSplit`/`deleteSplit` (lazy-ensure). `settled` stored as `'true'/'false'`.
- Added `Contact`/`Split` to the type imports.

**Spreadsheet bootstrap (`lib/auth.ts`):** New spreadsheets now create `Contacts` and `Splits` tabs and seed their headers; Bills header extended with `split_contact_id`, `split_amount`.

**APIs:**
- New `app/api/contacts/route.ts` (GET cached `contacts:<id>` LONG TTL, POST upsert, DELETE) and `app/api/splits/route.ts` (GET cached `splits:<id>` SHORT TTL, POST upsert, DELETE) — modeled on the existing bills/goals routes.

**Calculations (`lib/calculations.ts`):** Added pure `calcSplitShares(total, theirShare)` → `{ mine, theirs }`, clamping `theirShare` to `[0, total]` and rounding to cents. Used for the modal preview, the bill-card badge, and to default the Record Payment amount to your share. Covered by 6 new tests in `lib/__tests__/calculations.test.ts`.

**Bills UI (`app/(app)/bills/page.tsx`):**
- `load()` now also fetches `/api/contacts` and `/api/splits`; added `contacts`/`splits` state plus inline new-contact state and `settlingSplitId`.
- Add/Edit bill modal: new "Split this bill" section — checkbox to enable, contact picker (with an inline "+ Add new contact" option that creates a reusable `Contact` via `handleAddContact`), a "Their share ($)" input, and a live your-share/their-share breakdown via `calcSplitShares` (shown whenever the bill amount > 0, so it never blanks out while editing).
- Active bill cards show a split badge (`{name} · you X / them Y`) when the bill is shared.
- Record Payment: for a shared bill the amount **defaults to your share** (`calcSplitShares(...).mine`); recording posts that expense, advances the due date, and — only after the expense write is confirmed `ok` — creates a pending `Split` ("owed to you") record (avoids an orphaned record if the expense fails).
- New "Owed to You" section: per-contact pending totals, and a row per split with a **Transferred checkbox** (`handleSplitToggle`). Toggling only flips `settled`/`settledDate` and writes the split — **no transaction is created**. A trash button (`handleDeleteSplit`) removes a record.
- Everything routes through the existing transactions plumbing, so account balances, dashboard Safe-to-Spend, Spending, and Reports stay consistent.

**i18n:** Added ~24 `bills.*` keys to `locales/en.json` and `locales/vi.json` (split section, owed-to-you section, transferred states, toasts).

**Verification:** `npm run typecheck` clean, `npm run lint` 0 errors (only pre-existing warnings), `npm test` 296/296 passing (290 prior + 6 new `calcSplitShares` tests). Dependencies were installed in the container (`npm ci`) so the checks could run.

---

## 2026-06-02 — Per-paycheck full tax figure + Bills cashflow includes tips

**Goal:** Two related paycheck issues.
(1) The per-paycheck card's "Taxes" line only showed income tax (federal + state + local), omitting FICA (Social Security + Medicare). This made it disagree with the YTD "Taxes & Deductions" card (computed as gross − net, which includes FICA), and the card's own lines didn't reconcile to net. The user wants each paycheck to show the full tax amount so they know how much to set aside.
(2) The Bills cashflow calendar summed only `netAmount` for paychecks, excluding tips (`gratuityAmount`), so it understated the deposited income. It should show net income = take-home + tips, matching the auto-created income transaction.

**Changes:**
- `lib/calculations.ts` — Added `calcPaycheckTotalTax(grossAmount, netAmount, k401, hsa)` returning `max(0, gross − net − k401 − hsa)`. This back-derives the full tax (income + FICA) since the stored `PaycheckEntry` doesn't persist FICA separately. Keeps the card balanced: wages − totalTax − (401k+HSA) + tips = take-home, and matches the YTD gross − net basis.
- `app/(app)/paychecks/page.tsx`:
  - Swapped the `calcPaycheckEffectiveRate` import for `calcPaycheckTotalTax`.
  - Per-paycheck card "Taxes" line now shows `calcPaycheckTotalTax(...)` (full income + FICA) instead of `federalWithheld + stateWithheld + localWithheld`.
  - The effective-rate label now derives from the full tax (`totalTax / gross`) so it stays consistent with the new Taxes figure.
- `app/(app)/bills/page.tsx` — In `CashflowCalendar`, all three paycheck displays now add `+ (p.gratuityAmount ?? 0)`: the header `totalPaychecksAmt` sum, the per-day tooltip, and the footer summary badges.
- `lib/__tests__/calculations.test.ts` — Added a `calcPaycheckTotalTax` describe block (full-tax back-derivation incl. the user's 819.93/708.60 → 111.33 case, exclusion of 401k/HSA, and non-negative clamp).

**Notes:**
- `calcPaycheckEffectiveRate` is kept (still has its own tests) but is no longer used by the page; the card now reports the full effective tax rate.
- Edge case: if a user has IRA contributions (`iraAnnual`), `gross − net − k401 − hsa` folds IRA into the "Taxes" figure since IRA isn't stored or shown anywhere on the card. This keeps the card arithmetic exact and matches the YTD basis; IRA is typically 0.

**Verification:** `npm run typecheck` clean, `npm run lint` 0 errors (pre-existing warnings only), `npm test` 293/293 passing.

---

## 2026-06-02 — Paycheck: keep full amount as real money, only calculate tax to set aside

**Goal:** Switch paychecks from a withholding model (deposit net take-home, taxes disappear) to a full-deposit model: the entire amount received is deposited as real money, and the app just calculates the tax to set aside (save). Per the user's choice, "tax to set aside" = all taxes (federal + state + city + FICA); 401k/HSA are NOT subtracted; the deposited amount is the full amount received (wages + tips).

**Changes:**
- `types/index.ts` — `PaycheckEntry`: added `ficaWithheld: number` (FICA to set aside, now persisted) and rewrote field comments for the full-deposit model. In this model `netAmount` = wages kept (= `grossAmount`) and `k401`/`hsa` are 0 (nothing auto-deducted); the federal/state/local/FICA fields are amounts to SAVE, not withheld.
- `lib/sheets.ts` — Persist FICA in a new Google Sheets column **L** for the `Paychecks` tab:
  - `getPaychecks` range `A2:K` → `A2:L`; `rowToPaycheck` reads `ficaWithheld: Number(r[11] ?? 0)`.
  - `addPaycheck` appends `entry.ficaWithheld ?? 0` as the 12th value.
  - `deletePaycheck` last column `'K'` → `'L'`.
  - Dashboard batchGet: `Paychecks!A2:K` → `A2:L` and its inline paycheck parser now reads `ficaWithheld` from `r[11]`.
- `lib/calculations.ts` — Replaced `calcPaycheckTotalTax(gross, net, k401, hsa)` with `calcPaycheckTaxToSave(entry)`: sums the explicit `federalWithheld + stateWithheld + localWithheld + ficaWithheld`, with a legacy fallback (`gross − net − k401 − hsa`) for old entries that predate the model / lack stored FICA. Returns `roundCents(max(explicit, legacy))`.
- `app/(app)/paychecks/page.tsx`:
  - `handleSave` now stores `ficaWithheld = preview.ficaSs + preview.ficaMedicare`, `k401 = 0`, `hsa = 0`, `netAmount = preview.grossPaycheck`. The auto-created income transaction deposits the **full amount** = `preview.grossPaycheck + gratuity` (was `preview.netPaycheck + gratuity`).
  - YTD cards: replaced "YTD Net"/"YTD Taxes & Deductions" with "YTD Deposited (real money)" (= gross + tips) and "YTD Tax to Set Aside" (= Σ `calcPaycheckTaxToSave`).
  - Per-paycheck row: "Taxes" column → "Set aside" (positive amount, no minus since it's earmarked, not removed); 401k+HSA column now only shows when > 0; deposit label → "Deposited"; effective-rate line uses `calcPaycheckTaxToSave / gross`.
  - Live preview: dropped the 401k/HSA deduction lines; taxes shown as positive "set aside" amounts under a "Set aside for taxes" hint; bottom line shows "Real money deposited" (= gross + tips) and "Tax to set aside" (= `preview.totalTax`).
  - Swapped import `calcPaycheckTotalTax` → `calcPaycheckTaxToSave`.
- `app/(app)/bills/page.tsx` — Updated the cash-flow comment to "Real money deposited" (the `netAmount + gratuity` math is unchanged and still correct since `netAmount` now equals gross).
- `locales/en.json` & `locales/vi.json` — paychecks keys: new `ytdDeposited`, `ytdTaxToSave`, `taxToSetAsideHint`, `realMoneyDeposited`, `taxToSetAside`, `setAside`, `deposited`; removed now-unused `ytdNet`, `ytdTaxes`, `netOfTaxable`, `netTakeHome`, `totalTakeHome`; updated `subtitle` and `effectiveTaxRate` copy.
- `lib/__tests__/calculations.test.ts` — Replaced the `calcPaycheckTotalTax` describe block with `calcPaycheckTaxToSave` tests (explicit-sum full-deposit entry, legacy back-derivation, never-negative).

**Notes:**
- Backward compatibility: legacy paychecks (logged under the old net-deposit model, no stored FICA) still display their full tax via the legacy fallback in `calcPaycheckTaxToSave`, and their deposit display (`netAmount + gratuity`) reflects what was actually posted.
- The 2026 tax engine (`lib/tax.ts`) is unchanged; `preview.totalTax` (fed + state + city + FICA) is exactly the "tax to set aside" total.

**Verification:** `npm run typecheck` clean, `npm run build` succeeds, `npm run lint` 0 errors (pre-existing warnings only), `npm test` 306/306 passing.

---

## 2026-06-02 — Paycheck: simplify YTD cards + use deposited (gross) amount everywhere

**Goal:** Follow-up to the full-deposit model. (1) Simplify the paycheck UI: collapse the four YTD cards to just two — "YTD Income (deposited)" and "YTD Tax" — and drop the verbose "real money" / "set aside" wording from the live-preview and per-paycheck card. (2) Make the deposited (full gross + tips) amount the single source of truth everywhere it's shown, so legacy entries (whose stored `netAmount` is an after-tax figure) no longer display the after-tax amount.

**Changes:**
- `lib/calculations.ts` — Added `calcPaycheckDeposited(p)` = `roundCents(grossAmount + (gratuityAmount ?? 0))`. This is now the one place that defines "what was deposited" — always the full amount, independent of how `netAmount` was stored (fixes legacy entries that recorded net < gross).
- `app/(app)/paychecks/page.tsx`:
  - YTD memo reduced to `{ ytdIncome, ytdTax }` (income via `calcPaycheckDeposited`, tax via `calcPaycheckTaxToSave`); grid is now 2 cards (`grid-cols-2`) — "YTD Income (deposited)" and "YTD Tax". Removed the Taxable Wages and Tips cards.
  - Per-paycheck "Set aside" column relabeled "Tax"; the "Deposited" figure now uses `calcPaycheckDeposited(p)` (was `netAmount + gratuity`).
  - Live preview bottom lines renamed: "Real money deposited" → "Income (deposited)" (`paychecks.income`), "Tax to set aside" → "Tax" (`paychecks.tax`); removed the "Set aside for taxes" hint line.
  - Imported `calcPaycheckDeposited`.
- `app/(app)/bills/page.tsx` — All three cash-flow paycheck sums now use `calcPaycheckDeposited(p)` instead of `netAmount + gratuity`; imported the helper.
- `locales/en.json` & `locales/vi.json` — paychecks keys: added `ytdIncome`, `ytdTax`, `income`, `tax`; removed now-unused `ytdTaxableWages`, `ytdDeposited`, `ytdTaxToSave`, `ytdTips`, `hsa`, `setAside`, `taxToSetAsideHint`, `realMoneyDeposited`, `taxToSetAside`.
- `lib/__tests__/calculations.test.ts` — Added a `calcPaycheckDeposited` describe block (gross + tips, missing tips → 0, full gross regardless of withheld tax).

**Notes:**
- Account balances are transaction-driven: a newly logged paycheck posts an income transaction for the full amount (`grossPaycheck + gratuity`) and the balance increments by that full amount, so the whole system already uses the deposited amount going forward. Paychecks logged under the OLD net-deposit model still have a net-valued transaction, so their historical account balance reflects net — that historical ledger data is intentionally NOT auto-migrated here (would require a fuzzy paycheck↔transaction match and mutating financial records); offered separately to the user.

**Verification:** `npm run typecheck` clean, `npm run build` succeeds, `npm run lint` 0 errors (pre-existing warnings only), `npm test` 309/309 passing.

---

## 2026-06-02 — Account delete: block when transactions still reference it (branch claude/awesome-goldberg-6BQLc)

**Goal:** Final part of the money-flow consistency pass. Deleting an account previously removed only the account row, leaving every transaction that referenced it (as source `account` or transfer `toAccount`) as an orphan pointing at a non-existent account. User chose the non-destructive "Block & warn" behavior over cascade-delete.

**Changes:**
- `app/api/accounts/route.ts` — `DELETE` now loads transactions first and counts those where `t.account === id || t.toAccount === id`. If any exist it returns HTTP 409 `{ error: 'account_has_transactions', count }` WITHOUT deleting. Otherwise deletes as before. Imported `getTransactions`.
- `app/(app)/accounts/page.tsx` — `handleDelete` detects the 409, restores the optimistically-removed account, and shows `accounts.toastHasTransactions` (with the count) instead of the generic failure toast.
- `locales/en.json` & `locales/vi.json` — added `accounts.toastHasTransactions` ("Can't delete: {count} transaction(s) still use this account. Move or delete them first.").

**Notes:**
- The transaction check also implicitly covers paycheck deposits and loan principal/payback transfers (those are transactions on the account), so an account in active use by a paycheck or loan can't be silently orphaned either.
- Non-destructive by design: no history is ever deleted; the user reassigns/deletes the referencing transactions (and any linked paycheck/loan) first, then the account.

**Verification:** `npm run typecheck` clean, `npm run lint` 0 errors (pre-existing warnings only), `npm test` 309/309 passing, locale JSON valid.

---

## 2026-06-02 — Balance Check (reconcile): stop the debt-overpayment clamp from inflating credit-card balances (branch claude/admiring-meitner-3kc96)

**Symptom (user report):** Running the "Balance Check" / reconcile on a credit card (Capital One) proposed a much higher "after" balance (e.g. $1,212.36 → $2,166.54). It behaved as if reconciliation only summed expenses and ignored the income/paybacks.

**Root cause:** `applyTransferToBalance(balance, amount, isDebt)` clamped debt payoffs at zero with `Math.max(0, balance - amount)`, but its inverse `reverseTransferToBalance` (`balance + amount`) did NOT clamp. So `apply` and `reverse` were not true inverses — the exact invariant `deriveOpeningBalance` and `reconcileAccountBalance` rely on. When a card **payment** replays chronologically *before* the charge it covers (a backdated payment, or simply because the opening balance was set to the current owed amount while transaction history exists), the running owed balance is still low/zero at that point, so the clamp silently discards the payment while the later expenses still pile on — inflating the reconciled balance.

**Fix:**
- `lib/calculations.ts` — `applyTransferToBalance` now returns `roundCents(isDebt ? balance - amount : balance + amount)` (no zero clamp). Overpaying a card now yields a legitimate negative (credit) balance — money the bank owes you — and `apply`/`reverse` round-trip exactly. Updated the surrounding reconcile/`deriveOpeningBalance` comments that referenced the now-removed clamp and its "known limitation".
- `lib/__tests__/ledger.test.ts` — Replaced the "clamps debt payoff transfers at zero" test with "lets a debt payoff transfer overshoot into a credit balance" (200 − 300 → −100) plus a new apply/reverse-inverse test. Added a `reconcileAccountBalance` regression test: a backdated card payment that replays before its charge now reconciles to the true owed balance (0), not the inflated value (1000).
- `lib/__tests__/calculations.test.ts` — Updated `applyTransferToBalance` overpayment test (50 − 100 → −50) and replaced the `reverseTransferToBalance` "KNOWN LIMITATION" clamp test with an exact apply/reverse round-trip test.

**Notes:**
- Both the live transaction route and the reconciler go through `nextBalanceForAccount` → `applyTransferToBalance`, so live balances and reconcile stay consistent; live credit-card payoffs that overpay can now show a negative (credit) balance, which is financially correct.
- Verification: standalone Node repro confirmed clamped reconcile = 1000 vs fixed = 0 for the backdated-payment scenario. `tsc --noEmit` shows no errors in the changed files (the unrelated module-not-found errors are because `node_modules` isn't installed in this environment).

---

## 2026-06-02 — Remove the Balance Check (account reconcile) feature (branch claude/admiring-meitner-3kc96)

**Goal:** Per user request, remove the "Balance Check" / reconcile tool entirely. Balances are transaction-driven and can be adjusted manually, so the reconcile maintenance tool is no longer wanted.

**Changes:**
- Deleted `app/api/accounts/reconcile/route.ts` (the dry-run preview + apply endpoint).
- `lib/calculations.ts` — Removed the entire "Reconciliation" section: `reconcileAccountBalance`, `deriveOpeningBalance`, `detectBalanceDrift`, `planReconcile`, the private helpers `compareTxChronological` and `ledgerForAccount`, and the types `BalanceDrift`, `ReconcileBackfill`, `ReconcilePlan`. Updated the unified-ledger comment ("Both the route and the reconciler…" → "The route's apply/reverse paths…").
- `app/(app)/settings/page.tsx` — Removed the Balance Check card and all its plumbing: the `ReconcilePlan` import, the four reconcile state vars, `checkBalances()`/`applyReconcile()`, and the card JSX. Dropped now-unused imports (`Scale`, `CheckCircle2`, `AlertTriangle` from lucide-react; `formatCurrency`).
- `locales/en.json` & `locales/vi.json` — Removed the 10 `settings.reconcile*` keys from both.
- `lib/__tests__/ledger.test.ts` — Removed the imports and describe blocks for `reconcileAccountBalance`, `deriveOpeningBalance`, `detectBalanceDrift`, `planReconcile` (including the credit-card clamp regression test added earlier). The `nextBalanceForAccount` / `applyTransactionToBalances` tests stay.
- Stale-comment cleanup: `app/api/transactions/route.ts` and `lib/sheets.ts` no longer reference the deleted reconcile endpoint.

**Notes:**
- Kept the shared ledger functions (`nextBalanceForAccount`, `applyTransactionToBalances`, `applyExpense/Income/Transfer*` apply+reverse) — they drive live balance updates on add/edit/delete and are unrelated to reconcile.
- Kept the `Account.openingBalance` field and its self-maintenance in `app/api/accounts/route.ts` plus the sheet column I read/write. It is now unused for computation but harmless; removing it would be a sheet-schema change. (Offered as a separate cleanup if desired.)
- `reconcileBudgetMonths` in `lib/sheets.ts` is a separate budget feature and was left intact.
- Note: this supersedes the credit-card debt-payoff clamp fix from earlier today for the reconcile path specifically — but the clamp removal in `applyTransferToBalance` is retained because it also affects live balance updates (overpaying a card now correctly yields a credit balance instead of being silently discarded).

**Verification:** `locales/*.json` parse OK; no remaining `settings.reconcile` references; no `tsc` errors reference any removed identifier (remaining tsc output is pre-existing missing-`node_modules`/`@types` noise in this environment).

---

## 2026-06-02 — PR6: Performance (pagination) + README rewrite (branch claude/pr6-performance-cleanup)

**Request (PR6 of 6):** "Performance — reduce loaded transactions (~20–30, expand more), same in Savings; reduce API calls. Cleanup unused/legacy code. Redesign/rewrite README." User said "you decide" on pagination size/style.

**Done (focused, low-risk subset):**
- `app/(app)/transactions/page.tsx` — `PAGE_SIZE` 50 → **25** (page already had visibleCount + "Show more"; just retuned to the requested 20–30 range).
- `app/(app)/savings/page.tsx` — added pagination to the savings transaction history (it previously rendered ALL matching tx): `SAVINGS_PAGE_SIZE = 25`, `visibleCount` state, `selectAccount()` helper that resets the window when the account filter changes, `visibleTx = savingsTx.slice(0, visibleCount)`, and a "Show more" button (reuses `t('transactions.showMore', {count})`).
- `README.md` — full rewrite. Fixes: product name was wrongly **"NoviFi"** throughout → **NovaFi**; corrected Financial Health Score weights (Savings 25 / Emergency 20 / **DTI 20** / **Budget 15** / Trend 10 / Volatility 10 — README had budget/DTI swapped); "liquid net worth excludes loan balances" (was "excludes illiquid investments"); **removed the phantom Daily Push / Vercel Cron section** (no such route exists — verified `app/api` has no cron/push route); updated to **11 sheet tabs** (added Contacts/Splits/Loans); added **Loans & IOUs** and **shared/split bills** (PR1 model) and the **tabbed Settings** (PR5); de-brittled the test-count claim; updated stack to Next.js 16 / React 19 / Tailwind v4 / Radix.

**Deferred (flagged as a follow-up task/PR, intentionally NOT done here to keep PR focused + within budget):** open-ended dead-code/legacy sweep (unused *exports* like possibly `calcDebtScore`/`lib/csv.ts`/`lib/retry.ts` — ESLint already 0 unused vars) and API-call batching (bills page fires 6 parallel fetches; savings 3 — could reuse `batchGet*` helpers in `lib/sheets.ts`). Spawned as a separate task.

**Verification:** `tsc --noEmit` clean; eslint 0 errors (25 pre-existing warnings); 298 tests pass; no "NoviFi" left in README. Branch off master.

---

## 2026-06-02 — PR5: Settings UI redesign — in-page tabs + polish (branch claude/pr5-settings-redesign)

**Request (PR5 of 6):** "Potentially enhance the UI, more clean and organized." Settings was one long flat scroll of 9 cards. **Iteration history:** (1) first built tabbed in-page pill-nav; (2) user said keep it ONE single page, reverted to non-clickable group bands; (3) user then preferred the tabbed switcher back ("easier to navigate"). **Final = in-page tabs.** The tabs live INSIDE the Settings page (sticky pill row under the page title); the app nav bar (`components/Sidebar.tsx`) is unchanged — "Settings" stays one nav entry. **Lesson: confirm structural direction (tabs vs single page) up front on a "you decide" redesign; the user iterated twice on this.**

**Final design (`app/(app)/settings/page.tsx`, behavior unchanged):**
- **In-page sticky tab nav** (`section` state: `general | taxes | categories | about`), pill buttons with icons, horizontally scrollable on mobile. Each tab renders only its cards.
  - **General**: Name Preference, Language & Region, Dashboard Preferences (toggles).
  - **Taxes & Payroll**: Payroll Deductions, Federal Tax, State & Local, FICA.
  - **Categories**: Custom Categories (add/hide/restore expense + income).
  - **About & Data**: App Update, Data Storage.
- Consistent `SectionTitle` (indigo icon chip + title) on **every** card. Icons: User, Globe, SlidersHorizontal, Receipt, Landmark, Building2, ShieldCheck, Tags, RefreshCw, Database.
- Module-level `ToggleRow` for the 3 dashboard-preference switches (~30 lines dup removed); federal-brackets switch stays custom (colored callout).
- Heavy 2026 IRS bracket **table + standard deduction in a `<details>` expandable** (summary shows active filing status); "Maximize savings" callout stays visible.
- `locales/en.json` + `vi.json`: added `settings.sectionGeneral/sectionTaxes/sectionCategories/sectionAbout`.

All handlers (save/reset/hard-refresh/category add-hide-restore/lang/dark mode) preserved verbatim. Branch off master.

**Verification:** `tsc --noEmit` clean; eslint 0 errors (25 pre-existing warnings); 298 tests pass.

---

## 2026-06-02 — PR4: UI fixes — toast close button + account-group pluralization (branch claude/pr4-ui-fixes)

**Request (PR4 of 6):** (1) The notification toast's little ✕ didn't close the popup. (2) Creating a Savings/Checking account showed a doubled "s" in the section header ("Savingss", "Checkings") and a stray "s" in Vietnamese.

**Root causes & fixes:**
- `lib/toast.tsx` — `<Toast.Root open>` was hard-coded open with no `onOpenChange`, so Radix's close (✕ click, swipe, duration) could never actually dismiss it; removal relied solely on a manual `setTimeout`. Fixed: dropped the forced `open`, added per-toast `duration={t.action ? 6000 : 3500}` and `onOpenChange={(open)=>{ if(!open) remove(t.id) }}` so the close button, swipe, and auto-timeout all funnel through one removal path (and auto-dismiss now pauses on hover, via Radix).
- `app/(app)/accounts/page.tsx` — section header rendered `{label}s` (singular type label + literal "s"). Added `ACCOUNT_TYPE_GROUP_LABELS` (localized plurals) and render `{label}` instead. `ACCOUNT_TYPE_LABELS` (singular) is still used by the add-account type picker.
- `locales/en.json` + `vi.json` — added `accounts.groupChecking/Savings/Credit/Investment/Loan` (en: "Checking", "Savings", "Credit Cards", "Investments", "Loans"; vi: natural noun forms with no plural "s").

**Verification:** `tsc --noEmit` clean; eslint 0 errors (25 pre-existing warnings); 298 tests pass. Branch off master.

---

## 2026-06-02 — PR2: Edit button for Loans / IOUs (full edit) (branch claude/pr2-loan-edit)

**Request (PR2 of 6):** Loans & IOUs had add / payback / delete but no edit. User chose FULL edit — including principal amount & account — with the principal cash transfer adjusted so balances stay correct.

**Changes:**
- `app/api/loans/route.ts` — added `PUT { updated, newTx?, removeTxId? }`: reverses+deletes the old principal transfer and applies the new one in one in-memory balance pass (`applyTransactionToBalances` + `persistChanged`), then `upsertLoan(updated)`; invalidates tx/accounts/dashboard/badges + loans caches. Paybacks (`repaymentTxIds`) are untouched — only the principal cash row is rebuilt.
- `app/(app)/transactions/page.tsx` — new `editingLoanId` state; `openEditLoan(loan)` pre-fills the existing inline loan form; `handleEditLoan()` rebuilds the principal `transfer` via `buildLoanTx(direction,'principal',…)` from the edited amount/account/direction/date, recomputes `settled` against the new principal (`repaidAmount >= principal`), and calls the PUT with `removeTxId = original.principalTxId`. The inline form's save button switches between add/edit (`handleEditLoan` + `loans.saveChanges`); added a Pencil edit button on each open-loan card; modal close / cancel / add all reset `editingLoanId`.
- `locales/en.json` + `vi.json` — added `loans.toastUpdated`, `loans.saveChanges`.

**Notes:** Editing direction with existing paybacks is an unusual combo — paybacks keep their original cash direction (only the principal transfer is rebuilt); typical edits (fix amount/account/note/contact/date on a fresh loan) are exact. Branch is off master (does not include PR1).

**Verification:** `tsc --noEmit` clean; eslint 0 errors (25 pre-existing warnings); 298 tests pass.

---

## 2026-06-02 — PR1: Shared bills as Loan-style receivables + dashboard "my share" sync + due-date colors (branch claude/pr1-bills-loan-model)

**Request (NovaFi enhancement, PR1 of 6):** When paying a SHARED bill, the FULL amount should leave the assigned account (you really pay the whole bill), but your expense tracker must count only YOUR share. The other person's share is tracked like a Loan receivable ("Owed to You"); when you mark them transferred, that cash returns to the account (NOT income, but logged in transfer history). Plus: dashboard summaries must use "my share" for bills everywhere; budget summary must include rollover; due-date colors red ≤3d / yellow 4–7d; fix the mobile-truncated HealthBanner subtitle.

**Model (mirrors loans):** On pay → my-share `expense` (counts as spending) + a `transfer` cash-OUT of the friend's share (empty counterparty, so it moves the balance but is NOT income/expense). On settle → a `transfer` cash-IN of their share (empty counterparty). Net account impact = your share; spending = your share always; the receivable is the friend's share. Delete reverses both transfers atomically server-side.

**Changes:**
- `types/index.ts` — `Split` gains `frontedTxId?` / `settleTxId?` (ids of the fronted-out and settle-in transfers).
- `lib/sheets.ts` — `SPLITS_HEADER` + 2 cols (`fronted_tx_id`, `settle_tx_id`); `getSplits` range `A2:M1000` parses `r[11]`/`r[12]`; `upsertSplit` writes them; `deleteRowById` last-col `K`→`M`. Legacy rows read as `''` (note-only).
- `lib/calculations.ts` — added exported `myBillShare(bill)` (single source of truth; full amount unless split → `calcSplitShares(...).mine`).
- `app/api/splits/route.ts` — rewritten to mirror loans route: POST accepts bare `Split`, `{split, tx}` (write+apply balance), or `{split, removeTxId}` (reverse+delete); DELETE reverses `frontedTxId`+`settleTxId` atomically via `applyTransactionToBalances` + `persistChanged`.
- `app/(app)/bills/page.tsx` — removed local `myBillShare` (imports shared one); added `buildSplitTx('cashOut'|'cashIn', …)` (transfer w/ empty counterparty); `handleRecordPayment` fronts friend's share when an account is selected (bundled `{split, tx}`), note-only otherwise; `handleSplitToggle` settle→cash-in `{split, tx}`, unsettle→`{split, removeTxId}`; due-date colors: `isUrgent = daysUntil<=3` (red, incl. overdue), `isDueSoon = 4..7` (yellow), else normal — applied to card border, icon, amount.
- `app/(app)/dashboard/page.tsx` — `billsThisMonth` + `upcomingBillsTotal` + bill-forecast row amount now use `myBillShare`; `budgetData` adds `rolledOver` (via `calcRolloverDeficit` when `settings.budgetRollover`); `overBudgetCount` compares `spent+rolledOver` to cap.
- `app/(app)/dashboard/DashboardCharts.tsx` — `BudgetData` gains `rolledOver?`; `BudgetBars` uses `usage = spent + rolledOver` for pct/over/remaining/projected and shows a `+{rolledOver} from last month` amber chip; `HealthBanner` subtitle no longer one truncating string — renders wrapping segments `{net}` · `{after bills}` (and `overIncome`/`recordPaycheckHint` branches) so it doesn't clip on mobile.
- `locales/en.json` + `vi.json` — added `bills.txFronted`, `bills.txSettled`; rewrote `bills.splitHelp` / `bills.splitPayNote` for the full-charge model; added `charts.netLabel`, `charts.afterBills`, `charts.overIncome`, `charts.recordPaycheckHint`.
- `lib/__tests__/calculations.test.ts` — added `myBillShare` suite (4 cases).

**Verification:** `tsc --noEmit` clean; eslint 0 errors (pre-existing setState-in-effect + `_lastCol` warnings only); 302 tests pass (was 298 + 4 new). User confirmed: no existing shared-bill data to migrate.

---

## 2026-06-02 — NovaFi enhancements: budget MoM w/ rollover, modal top clipping, sign-out → Settings + confirm, compact 2-decimals, loans-as-expense balance (branch claude/practical-kare-cf7794)

**Request (4 areas):** (1) Budget "vs last month" comparison should use the current month's USAGE including the rolled-over amount (rollover treated as current-month usage). (2) UI: modal/pop-up top was being clipped by the app top frame (status bar / header) — fix so the whole popup shows like Bills; also: confirm before signing out (misclick guard) and MOVE sign-out into Settings. (3) Transactions: show numbers to 2 decimals, collapsing to k/m when they don't fit the container. (4) Loans: lending ("lent") assigned to a credit card was reducing the owed balance like a payoff instead of adding to it; treat lent as an expense for the balance only (money moves), without affecting real income/expense totals.

**Changes:**
- `lib/utils.ts` — `formatCompact` now keeps up to 2 decimals for K/M (was `.toFixed(1)`), trimming trailing zeros via `parseFloat(n.toFixed(2)).toString()` ($1.23K, $5M, $1.2K). Values < $1,000 still use `formatCurrency` (2 decimals). Used by the Transactions income/spending/net summary cards.
- `lib/calculations.ts` — made the transfer "from" side debt-aware. `applyTransferFromBalance(balance, amount, isDebt)` now returns `balance + amount` for debt accounts (a charge/cash-advance INCREASES owed) and `balance - amount` for assets; `reverseTransferFromBalance(balance, amount, isDebt)` is its exact inverse. `nextBalanceForAccount` passes `isDebt` to both. Loans stay `type: 'transfer'`, so they never count toward income/expense totals — only the account balance moves. Fixes lending charged to a credit card (was treated like a payoff). NOTE: pre-existing credit-card loans created under the old formula will reverse with 2×amount drift if later edited/deleted (acceptable per the personal-use migration; no data migration written).
- `app/(app)/planning/page.tsx` — budget card `momDiff` changed from `spent - prevSpent` to `usage - prevSpent` (usage = spent + rolledOverDeficit), so "+$X vs last mo" reflects the effective bar including rollover.
- `components/ui/Modal.tsx` — ROOT CAUSE of the top-clipping (confirmed from the user's screenshot): the page renders inside `app/(app)/layout.tsx`'s `<main class="relative z-10">`, which creates a stacking context; the sticky `MobileHeader` is a SIBLING at `z-40`. So the modal's `z-[200]` only competed INSIDE main's z-10 layer — at the page level the whole modal sat below the z-40 header, which painted over the modal's title (and the backdrop never dimmed the header). Fix: render the modal through `createPortal(content, document.body)` (mount-gated via a `mounted` state to avoid SSR/hydration mismatch) so it escapes main's context and `z-[200]` wins over header (z-40) and nav (z-50). Also (belt-and-suspenders for the notch) added container `paddingTop: env(safe-area-inset-top)` and changed the mobile sheet `max-h` from `88dvh` to `calc(100dvh - 4.5rem - env(safe-area-inset-top) - env(safe-area-inset-bottom) - 1rem)`. Desktop unchanged (`sm:max-h-[90vh]`, centered). Fixes every page using the shared Modal (loans, bills, transactions, planning, …).
- `components/Sidebar.tsx` — removed the Sign Out button from the desktop sidebar footer, the `MobileHeader` (now logo-only), and the mobile "More" sheet (Customize button now full-width). Dropped the now-unused `signOut` + `LogOut` imports; `MobileHeader` no longer needs `useTranslation`.
- `app/(app)/settings/page.tsx` — added an "Account" card in the General section with a Sign Out button; `handleSignOut()` confirms via `t('settings.signOutConfirm')` before `signOut({ callbackUrl: '/' })`. Imported `signOut` from next-auth/react and `LogOut` icon.
- `locales/en.json` + `vi.json` — added `settings.account`, `settings.signOutDesc`, `settings.signOutConfirm`.
- `lib/__tests__/calculations.test.ts` — updated `applyTransferFromBalance`/`reverseTransferFromBalance` suites for the new `isDebt` arg, added debt-account cases + apply/reverse inverse check.
- `lib/__tests__/ledger.test.ts` — added two `nextBalanceForAccount` cases: lending charged to a credit card increases owed (200→300), and reverse is its exact inverse.

**Verification:** `tsc --noEmit` clean; eslint 0 errors (25 pre-existing warnings); 288 tests pass. Image in the request (.heic) couldn't be read (OS sandbox); confirmed with user that the top-frame issue was the modal top being cut off by the header, and that sign-out should be moved into Settings (not duplicated).

---

## 2026-06-02 — PR3: Balance-sync safety — writes never auto-retry on ambiguous failures (branch claude/pr3-balance-sync-safety)

**Request (PR3 of 6):** "Accounts/Savings synced with related transactions (reverse correctly if a transaction is removed); safe/optimized so it won't mess up if a transaction failed."

**Audit findings (verified, no change needed):** every balance-mutating route already writes the ledger row first (source of truth) then applies/reverses balances via the shared `applyTransactionToBalances` + `persistChanged`, and **reverses correctly on delete** — confirmed `'reverse'` paths in transactions, loans, splits, and paychecks routes (loans/splits/paychecks also cascade-reverse their linked cash transfers server-side, from earlier hardening). Balances are stored (not recomputed on read) and `openingBalance` is preserved on edit; switching to recompute-on-write was rejected as unsafe (it would silently overwrite manually-adjusted balances — the reason the manual reconcile tool was removed).

**The one residual hole → fixed (`lib/retry.ts`):** the retry proxy retried **non-idempotent writes** (`append`/`update`/`batchUpdate`) on **network-layer errors** (ECONNRESET/ETIMEDOUT, no HTTP status). Such a drop can occur *after* the server already processed the write (lost response), so retrying could **duplicate a transaction** and permanently distort a balance — the exact "messed up" failure mode. Fixed by gating both 5xx **and** network-error retries behind the `idempotent` flag (renamed from `allow5xx`): idempotent reads (`get`/`batchGet`) still retry on 429/5xx/network; writes now retry **only on 429** (the quota gate rejects before processing, so it's provably safe). A dropped write now surfaces a visible error the caller can safely re-issue, instead of silently double-applying money. Updated the file's header policy comment and the proxy's per-call comment.

- `lib/__tests__/retry.test.ts`: rewrote the network-retry case to assert reads retry / writes don't; added a `withRetryProxy` test that a network error retries on `get` but not on `append`.

**Verification:** `tsc --noEmit` clean; eslint 0 errors (25 pre-existing warnings); 303 tests pass. Branch off master (which already has PR1/PR2/PR4/PR5 merged).

---

## 2026-06-02 — Bills: "Owed to You" moved into a Loans-style modal w/ expandable history (branch claude/laughing-aryabhata-caeb92)

**Request:** On the Bills page, replace the inline shared-payments ("Owed to You") list with a clickable container that opens a modal (styled like the Loans/IOUs modal on the transactions page). Reuse the existing `Split` data (auto-created when a shared bill is paid — no new store, no manual add). Modal shows all *unchecked* (pending/unsettled) shares; the settled history is hidden behind an expandable button and shows only the **10 most recent**.

**Decisions (from clarifying Qs):** data source = reuse existing splits / `/api/splits`; entry = auto from bill payments (unchanged); "10 recent transactions" = show all unchecked shares, hide history behind an expandable toggle, history capped at 10.

**Changes (all in `app/(app)/bills/page.tsx` + locales):**
- Imported `ChevronDown` from lucide-react.
- New state: `sharingOpen` (modal), `showSharingHistory` (history expand toggle).
- Replaced the inline `{splits.length > 0 && (...big list...)}` block (pending + settled rendered together) with a single clickable summary `<button>` (HandCoins icon, `bills.owedToYou` label, `bills.sharedOpenCount` subtitle, total owed + pending-count badge) that calls `setSharingOpen(true)`. Mirrors the loans summary button pattern on the transactions page.
- Added a new `<Modal open={sharingOpen}>` after the bill add/edit modal: total-owed card, per-person breakdown chips (`owedByContact`), the full pending list (`pendingSplits`) each with the unchecked settle toggle (`handleSplitToggle`) + delete (`handleDeleteSplit`), and a collapsible History section gated on `settledSplits.length > 0` — toggled by `showSharingHistory`, rendering `settledSplits.slice(0, 10)` (checked box can un-settle, delete available). Empty state = `bills.sharedEmpty`. Closing the modal also resets `showSharingHistory`.
- Reused existing derived values (`pendingSplits`, `settledSplits`, `totalOwed`, `owedByContact`) and handlers — no new API/data-model changes.
- `locales/en.json` + `vi.json` — added `bills.sharedTitle`, `bills.sharedOpenCount` ({n}), `bills.sharedEmpty`, `bills.sharedHistory` ({n}).

**Verification:** `tsc --noEmit` clean; both locale JSONs valid; eslint on the page = 0 new issues (only the 2 pre-existing warnings at lines 412 & 661).

---

## 2026-06-02 — Split-an-expense (one-time, multi-person) + Contacts management in Settings (branch claude/hopeful-lichterman-5a4819)

**Request:** Building on the loan + shared-bill model, add a way to split a *one-time* expense across **multiple** people at once (e.g. "I paid for dinner for the group") and log it like the shared-bill calculation. Also add a Contacts section in Settings to add/remove contacts, while keeping the inline "add new contact" option in the split flows.

**Decision — contacts are persistent (not localStorage):** the app already has a Google-Sheets-backed `Contact` entity with a full `/api/contacts` (GET/POST/DELETE) + `getContacts/upsertContact/deleteContact` in `lib/sheets.ts`. Since the user also wants a managed Contacts UI in Settings, reusing the existing persistent contacts is the clean/safe choice (available on every device, survives reinstalls). No new data model added — one-time splits reuse the existing `Split` receivable + cash-fronting machinery (each participant = one `Split`, tied together by a generated `billId` groupId; `billName` = the expense description).

**Changes:**
- `lib/calculations.ts` — exported `roundCents` (was module-private) so the bills page can reuse it for share math.
- `app/(app)/bills/page.tsx` — added a one-time "Split an Expense" feature:
  - Imports: added `X`, `Split as SplitIcon` from lucide-react; added `roundCents` from calculations.
  - New constants/types: `EMPTY_SPLIT_EXPENSE` (description/total/date/account/category/includeMe), `SplitParticipant` type `{key, contactId, amount, newName}`, `emptyParticipant()`.
  - New state: `splitExpenseOpen`, `splitExpenseForm`, `splitParticipants` (array, starts with one empty row), `savingSplitExpense`.
  - Handlers: `openSplitExpense`, `updateParticipant`/`addParticipantRow`/`removeParticipantRow`, `handleAddParticipantContact` (per-row inline create via `/api/contacts`, reuses `addingContact` state), `splitEqually` (divides total across rows + you when `includeMe`; remainder absorbed by your derived share, or the last person when you're excluded), and `handleSaveSplitExpense`.
  - `handleSaveSplitExpense` logic: your share (`total − sum(participant shares)`, ≥0) is the only real **expense** transaction (POST `/api/transactions`); each participant's share is posted **sequentially** to `/api/splits` (sequential, NOT parallel — every fronted `cashOut` transfer mutates the same account balance server-side, so parallel writes would race) as `{split, tx: frontedTx}` when an account is chosen (note-only `Split` otherwise). Reuses `buildSplitTx('cashOut', …)` + `t('bills.txFronted')`. Validates ≥1 participant with share>0 and that shares don't exceed the total; optimistically prepends the new splits and falls back to `load()` on failure. These splits then appear/settle/delete in the existing "Owed to You" modal with zero extra code.
  - Header: wrapped the action buttons; added a secondary "Split Expense" button (`SplitIcon`) beside "Add Bill".
  - New `<Modal>` (after the shared-payments modal): description, total, date, category, optional account, an "Include my share" toggle + "Split equally" button, repeatable participant rows (contact `<Select>` with the `NEW_CONTACT` sentinel → inline name input + Add button; per-row share `<Input>`; remove `X`), an "Add person" dashed button, and a live your-share / they-owe summary with an over-total warning (`seOver` disables Save).
- `app/(app)/settings/page.tsx` — added a "Contacts" section:
  - Imports: added `Users`, `UserPlus`, `Trash2` icons; `Contact` type; `generateId` from utils; `useToast`. New `SectionId` member `'contacts'`.
  - State: `contacts`, `newContactName`, `addingContact`, `toast`. New `useEffect` fetches `/api/contacts` on mount (sorted by name; swallows the missing-tab case). Handlers `addContact` (dedupes case-insensitively, optimistic add, rollback on failure) and `removeContact` (confirm + optimistic delete, rollback on failure).
  - Added `{ id: 'contacts', label: …, icon: Users }` to `SECTIONS` (between Categories and About) and a new render block: add-by-name input (Enter to submit) + avatar-initial list with per-row delete, empty state, and a note that contacts are saved to the Sheet and removal keeps past records intact.
- `locales/en.json` + `vi.json` — added bills keys: `splitExpense`, `splitExpenseTitle`, `splitExpenseHelp`, `splitExpensePlaceholder`, `totalAmount`, `whoShared`, `splitEqually`, `includeMe`, `person`, `addPerson`, `theyOwe`, `recordSplit`, `splitExpenseNeedPeople`, `splitExpenseOverTotal`, `toastSplitExpense` ({n},{amount}); and settings keys: `sectionContacts`, `contactsTitle`, `contactsDesc`, `contactNamePlaceholder`, `addContactBtn`, `contactsEmpty`, `contactsNote`, `contactAdded`, `contactSaveFailed`, `contactDeleteConfirm` ({name}). NOTE: `t()` only does flat `{key}` substitution (no ICU plurals), so the toast uses a plain "{n} people" form.

**Verification:** `tsc --noEmit` clean; both locale JSONs valid; eslint on both pages = 0 new errors (only the pre-existing set-state-in-effect / impure-Date warnings).

### Follow-up — group "Owed to You" splits by bill/expense (same branch)

**Request:** In the "Owed to You" tracker, group splits that belong to the **same bill/expense** so a one-time multi-person split (e.g. a dinner with 3 people) shows as **one card** with a per-person breakdown, instead of 3 separate lines — easier to track.

**Where it saves (clarified for the user, no change):** one-time splits persist to the **Splits** sheet tab (one row per participant, tied by a generated `billId` groupId) + the **Transactions** tab (your expense + per-person fronted transfers). The **Loans** tab is untouched. Confirmed `billId` is only ever a stored field — never used to look up a `Bill` — so a synthetic groupId is safe.

**Changes (all in `app/(app)/bills/page.tsx` + locales):**
- Added module-scope `SplitGroup` type + `groupSplits(list)` helper: groups by key `` `${billId || id}|${date}` `` (falls back to the split's own id when `billId` is blank so legacy rows never merge), preserving first-seen order (callers pre-sort by date). One-time multi-person events collapse (same billId + date); each recurring-bill monthly payment stays its own group; the `|date` keeps different occurrences of the same recurring bill separate.
- Added `pendingGroups`/`settledGroups` memos (= `groupSplits(pendingSplits)` / `groupSplits(settledSplits)`).
- Rewrote the tracker modal's pending + history lists to iterate **groups**: a group of 1 renders the **existing flat row** (so normal shared bills look unchanged); a group of >1 renders a **card** — header with `Users` icon, bill name, `{n} people · since {date}` (pending) / `{n} people · settled {date}` (history), and the group total — followed by one compact sub-row per person (settle checkbox + name + amount + delete). Per-person settle/delete is unchanged; history still capped at 10 groups.
- `locales/en.json` + `vi.json` — added `bills.groupOwedSince` ({n},{date}) and `bills.groupTransferredOn` ({n},{date}).

**Verification:** `tsc --noEmit` clean; both locale JSONs valid; eslint 0 new errors (only the 2 pre-existing warnings, now at lines 447 & 803); 289 tests pass.

### Follow-up — move one-time Split Bills to Transactions; accordion groups; shared lib (same branch)

**Request + clarifications:** Move the one-time "Split Expense" feature off the Bills page onto the **Transactions** page (it's a one-time expense, unrelated to recurring Bills). Group view = **inline accordion** (collapsed group row: description + date + total → click expands down to reveal each person + amount + settle/delete). Entry point = **separate button**, and **rename both buttons shorter** ("Split Bills"→ button "Splits"; "Loans/IOUs"→ "Loans").

**Interpretation (stated to user):** since the one-time split is unrelated to Bills, the WHOLE one-time feature moved — creator **and** its tracking. Bills keeps only recurring shared-bill splits. The two kinds share the same `Split` sheet/API; they're told apart by a `oneoff:` prefix on the one-time split's `billId`.

**New shared module `lib/splits.ts`** (extracted so both pages stay DRY):
- `ONEOFF_PREFIX = 'oneoff:'`, `newOneOffGroupId()`, `isOneOffSplit(s)` — the discriminator. Robust: never loads bills, survives bill deletion.
- `buildSplitTx(kind,…)` — moved out of bills page (the `transfer` builder for fronted/settle cash).
- `SplitGroup` type + `groupSplits(list)` — moved out of bills page (groups by `billId|date`, falls back to split id when billId blank).
- `lib/calculations.ts` `roundCents` is now exported (used by both pages); transactions page already had its own local `roundCents` (kept).

**`app/(app)/bills/page.tsx` — removed the one-time feature:**
- Dropped the "Split Expense" header button (back to a single "Add Bill" button), the whole Split-Expense modal, its state (`splitExpenseOpen/Form`, `splitParticipants`, `savingSplitExpense`), all its handlers (`openSplitExpense`, participant CRUD, `handleAddParticipantContact`, `splitEqually`, `handleSaveSplitExpense`), the `EMPTY_SPLIT_EXPENSE`/`SplitParticipant`/`emptyParticipant` consts, the local `buildSplitTx`/`groupSplits`/`SplitGroup` (now imported from `lib/splits`), and the `seTotal/seOthersSum/seMyShare/seOver` preview vars.
- Imports `buildSplitTx, groupSplits, isOneOffSplit` from `lib/splits`; dropped now-unused `roundCents`, `X`, `Split as SplitIcon` imports.
- The "Owed to You" tracker now filters to `!isOneOffSplit` (new `billSplits` memo feeds `pendingSplits`/`settledSplits`); the summary button is gated on `billSplits.length > 0`. The grouped-card rendering I added earlier stays (recurring splits are single-person → render as flat rows).

**`app/(app)/transactions/page.tsx` — added the feature (mirrors the existing Loans/IOUs pattern):**
- Imports `Check`, `Split as SplitIcon`; `Split` type; `buildSplitTx, groupSplits, isOneOffSplit, newOneOffGroupId` from `lib/splits`. Added `EMPTY_SPLIT_EXPENSE`/`SplitParticipant`/`emptyParticipant` consts.
- State: `splits`, `splitsOpen`, `showSplitExpense` (inner add view), `splitExpenseForm`, `splitParticipants`, `savingSplitExpense`, `settlingSplitId`, `expandedSplitGroups` (Set<string> for the accordion), `showSplitHistory`. `load()` now also fetches `/api/splits`.
- Derived: `oneOffSplits = splits.filter(isOneOffSplit)` → `pendingSplits`/`settledSplits` → `pendingSplitGroups`/`settledSplitGroups` (`groupSplits`), `totalOwedSplits`. Plus `seTotal/seOthersSum/seMyShare/seOver` form preview.
- Handlers ported: `openSplitExpense`, participant CRUD, `handleAddParticipantContact` (reuses `addingContact`/`NEW_CONTACT`), `splitEqually`, `handleSaveSplitExpense` (billId = `newOneOffGroupId()`; sequential split POSTs; calls `load()` when an account was involved so balances/ledger refresh), `handleSplitToggle`, `handleDeleteSplit`, `toggleSplitGroup`. Reuses `t('bills.*')` strings for the create form + per-person labels.
- UI: a "Splits" header button (with pending-count badge) next to "Loans"; a Split-Bills summary card (shown when pending>0); and the **Split Bills modal** — inner "Split an expense" add view (toggled like loans' `showAddLoan`), total-owed card, then **collapsed group rows** (chevron + description + `{contactName|N people} · since {date}` + group total) that expand in-place to per-person settle/delete rows; settled **History** is collapsible (last 10 groups). For 1-person groups the subtitle shows the contact name instead of "1 people".
- Renames: `loans.title` "Loans & IOUs"→"Loans" (en) / "Vay & Nợ"→"Khoản vay" (vi); new `splits` namespace (`tab`="Splits"/"Chia", `title`="Split Bills"/"Chia hóa đơn"). Removed the now-dead `bills.splitExpense` key from both locales.

**Verification:** `tsc --noEmit` clean; both locale JSONs valid; eslint 0 errors (only pre-existing setState-in-effect / impure-Date warnings); 289 tests pass.

### Follow-up — Split Bills: blank amount = auto-divide remainder (same branch)

**Request:** In the split form, allow typing individual amounts AND leaving a person's amount box blank → blank boxes auto-split the remaining balance (total − typed amounts) equally. Examples ($200): typed 50/70/35 + 1 blank → blank=45; typed 50/70 + 2 blank → each=40. Plus a button to auto-divide (clear all → even split).

**New pure helper `computeSplitShares(total, amounts, includeMe)` in `lib/splits.ts`** (`amounts[i] = number | null`, null = blank/auto): returns `{ shares[], myShare, over }`. Blank entries evenly divide `total − explicitSum`; `includeMe` adds you as one extra auto share; rounding leftover lands on the last auto party (you when included, else the last blank person) so shares sum exactly to total. `myShare` = what you actually pay (the real expense); `over` = typed amounts already exceed total. Imports `roundCents` from `lib/calculations` (no cycle). Fully unit-tested in new `lib/__tests__/splits.test.ts` (10 cases incl. the user's 45 / 40 / rounding examples + isOneOffSplit + groupSplits).

**`app/(app)/transactions/page.tsx`:**
- `EMPTY_SPLIT_EXPENSE.includeMe` default flipped to **false** — matches the user's examples where the listed people fully cover the bill (your share 0). Toggle still lets you join the even split.
- Live preview + save both compute via `computeSplitShares` over only rows that name a contact (`seNamedRows` / `namedRows`); blank rows resolve to their auto share. `seShareByKey` maps each row → its computed share for the input placeholder.
- Each participant amount box: when its row has a contact and the box is blank, the label switches to `bills.shareAuto` ("Their share (auto)") and the placeholder shows the live auto amount. Added a `bills.splitAutoHint` line under the list.
- `splitEqually()` now just clears every amount (→ all auto → even split incl. you when toggled) instead of filling numbers.
- New locale keys `bills.shareAuto`, `bills.splitAutoHint` (en + vi).

**Verification:** `tsc` clean; eslint 0 errors; 299 tests pass (was 289).

**PENDING (asked user to clarify):** request to add multi-person GROUP loans in the Loans/IOUs form using the same auto-divide calc — awaiting answers on per-person-records vs combined, and total-vs-per-person amount.

### Follow-up — Group loans (multi-person) with auto-divide (same branch)

**Request + clarifications:** In Loans/IOUs, allow selecting multiple people in one go. Answers: (1) create **separate per-person loan records** (each paid back/settled independently), (2) entered amount is the **TOTAL, divided with the same auto-divide** (type a person's amount or leave blank to split the remainder), (3) **single-person loans unchanged** — the group UI only appears once a 2nd person is added.

**`app/(app)/transactions/page.tsx`:**
- New state `loanParticipants: SplitParticipant[]` (reuses the split `SplitParticipant`/`emptyParticipant`). Used only for NEW loans; **editing stays single-contact** via `loanForm`.
- Handlers: `updateLoanParticipant`/`addLoanParticipantRow`/`removeLoanParticipantRow`, `loanSplitEqually` (clears all amounts → even split), `handleAddLoanParticipantContact` (inline new contact per row).
- `handleAddLoan` rewritten: total = `loanForm.amount`; per-person principal = `computeSplitShares(total, amounts, /*includeMe*/ false).shares[i]` (blank rows auto-divide the remainder). Creates one `Loan` per resolved participant, posted **sequentially** to `/api/loans` (balance races), each with its own `buildLoanTx` principal transfer when an account is set. Shares the direction/date/note/account. Partial-failure path calls `load()` to reconcile. Toasts `loans.toastAddedGroup` ({n}) for >1, else `loans.toastAdded`.
- Derived preview: `loanTotal`, `loanNamedRows`, `loanComputed`, `loanShareByKey` (per-row auto placeholder), `loanOver`, `loanUnassigned` (= `myShare`, the leftover when typed amounts underfill the total), `loanIsGroup` (≥2 rows), `loanCanSave` (edit → contact+amount; add → amount + ≥1 named row + !over).
- Form JSX: `editingLoanId ? <single contact Select (unchanged)> : <participants list>`. In add mode, each row is a contact Select; the per-person **amount box, remove (X), "Split equally", auto-hint, and per-row remove only render when `loanIsGroup`** (≥2 people) — so 1 person looks exactly like before. The amount field label switches to `bills.totalAmount` when group. Shows `loans.unassigned` (amber) when leftover >0 and `bills.splitExpenseOverTotal` (rose) when typed > total. Save button label → `loans.addLoans` when group. Open/cancel reset `loanParticipants` to one empty row.
- Reuses split i18n (`bills.splitEqually/shareAuto/theirShareShort/splitAutoHint/totalAmount/splitExpenseOverTotal/newContactName/addContact/selectContact/addNewContact`). New `loans.*` keys: `addLoans`, `people`, `addPerson`, `unassigned` ({amount}), `toastAddedGroup` ({n}) — en + vi.

**Verification:** `tsc` clean; both locale JSONs valid; eslint 0 errors (2 pre-existing warnings); 299 tests pass.

### NovaFi enhancement batch — reports fixes, loan categories, category archive (branch `claude/novafi-enhancement-discussion-C6KKf`)

User raised a multi-part enhancement discussion (split bills/loans, reports, custom categories, notifications). After a Q&A round the decisions were: splits/loans → self-sentinel + `participants[]` (already largely built for one-off splits & group loans); **best savings month → keep net (income − expense)** (no change); **category delete → Archive/Delete/Cancel**; **notifications → skipped**. This batch implements the contained, high-confidence pieces.

**1. Spending pace ignored budget rollover (Reports bug).**
- `lib/calculations.ts` `calcSpendingPace` now takes an optional 5th arg `rolloverDeficit: Record<string, number> = {}`. The deficit is added as a FLAT carryover to both the effective `spent` (via `calcEffectiveSpent`) and the `projected` total, but NOT to the daily `pace`/rate-projection (which stay derived from the actual month spend). Previously a rolled-over category already over budget reported `onTrack` because the carried deficit was dropped entirely.
- `app/(app)/reports/page.tsx`: `load()` now also fetches `/api/settings` → new `budgetRollover` state. The pace `useMemo` computes prev-month category spend and, when `budgetRollover` is on, builds a `rolloverDeficit` map per budget via `calcRolloverDeficit(normalizeMonthlyBudget(...), prevSpend)` and passes it to `calcSpendingPace`. Imports `calcRolloverDeficit, normalizeMonthlyBudget`.
- Tests: new `describe('calcSpendingPace')` block in `lib/__tests__/calculations.test.ts` (4 cases: over via actual spend; onTrack w/o rollover; carryover flips to over; carryover is flat not part of pace).

**2. Monthly cash-flow chart dropped month labels (Jan/Mar/May/Sep…).**
- Not a data bug — Recharts auto-thinned the X axis. `app/(app)/reports/page.tsx` cash-flow `<XAxis>` now has `interval={0} minTickGap={0}` and `fontSize: 10` so all 12 labels render.

**3. Categories on Loans (history lookup).**
- `types/index.ts` `Loan` gains `category: string` ('' = uncategorized; stays out of spending since loans are `transfer`s).
- `lib/sheets.ts`: `LOANS_HEADER` appends `category` (col N); `getLoans` range `A2:M1000`→`A2:N1000` and reads `r[13]` (legacy rows → ''); `upsertLoan` writes `loan.category ?? ''`. `deleteRowById`'s `_lastCol` is unused so no other change. Backward compatible (additive column).
- `app/(app)/transactions/page.tsx`: `EMPTY_LOAN_FORM.category=''`; group-loan create (`handleAddLoan`), `openEditLoan`, and `handleEditLoan` all carry `category`; payback handler already spreads `...loan`. New category `<Select>` (options = `common.none` + `expenseCategories`) added to the loan form after the account select. (Splits already stored a category.)
- `app/api/loans/route.ts` passes the `Loan` through verbatim — no change needed.

**4. Custom-category Archive vs Delete (Archive/Delete/Cancel).**
- Model: the existing `hidden{Expense,Income}Categories` set is reused as the **archive** set for BOTH built-in and custom categories. Archived = excluded from entry dropdowns but still returned for history filters.
- `app/api/categories/route.ts` GET: builds `allExp/allInc = [...builtins, ...custom]`, returns `expense/incomeCategories` = not-hidden and new `archived{Expense,Income}Categories` = hidden. (Previously customs were never filtered by hidden.)
- `hooks/useCategories.ts`: bumped cache key to `nf_categories_v2`; now also returns `archived{Expense,Income}Categories`. Shared `apply()` sets all four.
- `app/(app)/transactions/page.tsx`: destructures the archived lists; the history category **filter** renders archived chips after active ones (muted, dashed border, `Archive` icon, `categories.archivedHint` tooltip) so past transactions stay filterable. Imported `Archive` from lucide.
- `app/(app)/settings/page.tsx`: new state `catToRemove` ({cat, kind:'exp'|'inc'}) and `catUsage` (per-category transaction counts fetched from `/api/transactions` on mount). Custom-category chips now filter out archived ones and their X opens a **dialog** (`Archive` / `Delete` / `Cancel`). Archive → `hide{Exp,Inc}Cat`; Delete → `remove{Exp,Inc}Cat` but **disabled when `catUsage[cat] > 0`** (shows `categories.deleteBlocked` with the count, steering to Archive). The former "Hidden — click to restore" sections are re-themed amber and relabelled `categories.archivedSection` + `restoreHint`. Built-in chip X still archives directly (can't delete a built-in). Imported `Archive`.
- i18n: new `categories.*` keys (en + vi): `archivedHint, archiveTitle, archivePrompt {name}, archiveAction, archiveDesc, deleteAction, deleteDesc, deleteBlocked {count}, archivedSection, restoreHint`.

**Not done this batch (discussed):** recurring-Bills multi-person + "me" participants (one-off splits & group loans already support it; recurring `Bill` is still single `splitContactId`/`splitAmount` — flagged as the larger, schema-touching follow-up). Best-savings-month left as net income−expense per user's choice. Notifications/Vercel Cron skipped per user.

**Verification:** `tsc --noEmit` clean; eslint 0 errors (only pre-existing setState-in-effect / `_lastCol` warnings); 309 tests pass (was 299).

### Follow-up — multi-person bills, loan grouping, per-person split mode (same branch)

User feedback after the first batch led to three more changes (decisions captured via AskUserQuestion).

**Multi-person recurring bills (participants model).** Bills can now be split across many people, not just one.
- `types`: `BillSplitParticipant {contactId, amount}`; `Bill.splitParticipants?` (legacy `splitContactId`/`splitAmount` kept for back-compat read).
- `lib/calculations.ts`: `billParticipants(bill)` normalizer (multi → legacy single → []), `billOthersShare(bill)` (clamped sum), `myBillShare` rewritten = amount − billOthersShare (works for unsplit / legacy / multi).
- `lib/sheets.ts`: additive Bills column **K** (`split_participants` JSON via `parseBillParticipants`), all four `Bills!A2:J200` ranges widened to `:K200`; `upsertBill` writes the JSON, deleteRowById col J→K.
- `app/(app)/bills/page.tsx`: split form replaced single contact+share with a participant-row list (`billParticipantRows` state, `SplitParticipant`/`emptyParticipant`/`roundCents` locals). Add/remove rows, per-row inline new-contact (`handleAddParticipantContact`), `billSplitEqually`. Badge + pay-note handle 1 vs N (`splitBadgeGroup`/`splitPayNoteGroup`/`peopleCount`). Pay flow loops `billParticipants(payBill)` → one fronted transfer + Split per person (sequential). Removed dead `newContactName`/`handleAddContact`/`formShares`/`calcSplitShares` usage.

**Group loans expandable (point 2).** Loans created together now collapse into one expandable card.
- `types`: `Loan.groupId?`. `lib/sheets.ts`: additive Loans column **O** (`group_id`), range `:N`→`:O`, read `r[14]`/write `loan.groupId`.
- `app/(app)/transactions/page.tsx`: `handleAddLoan` assigns a shared `groupId` when >1 person. `openLoanGroups` memo groups open loans by groupId; `renderOpenLoanCard(loan, nested?)` extracted; `renderOpenLoanGroup` = collapsed header (people count + total remaining + names) expanding to per-person cards (settle/edit/delete each). `expandedLoanGroups` Set state. New `loans.peopleCount`.

**Per-person split mode (point 1) — toggle on all three split forms.** Inverse of the divide model: type each person's amount, total auto-sums.
- `lib/splits.ts`: new pure `sumPerPersonShares(amounts, myAmount, includeMe)` → `{shares,total,myShare,over:false}` (blanks=0, no auto-divide; your typed share adds to total when included). 3 unit tests in `splits.test.ts`.
- Each form got a `'divide' | 'perPerson'` segmented toggle; in perPerson the total field is read-only/computed (`bills.computedTotal`) and a "Your share" input (`bills.yourShareInput`) appears where a self-share applies:
  - **One-off split** (`splitExpenseForm.myShare` + `seSplitMode`): your-share input shows only when `includeMe`.
  - **Group loans** (`loanSplitMode`): no self share; total = sum of people.
  - **Recurring bills** (`billSplitMode` + `billMyShare`): your-share always applies; `billPerPerson` gated on `splitEnabled`.
- Save handlers + live previews branch between `computeSplitShares` (divide) and `sumPerPersonShares` (perPerson); "Split equally" + auto placeholders hidden in perPerson; over-total can't happen in perPerson. New i18n: `bills.splitModeDivide/splitModePerPerson/splitModePerPersonHint/computedTotal/yourShareInput` (en + vi).

**Verification:** `tsc` clean; both locales valid; eslint 0 errors (pre-existing purity/setState-in-effect warnings only); **312 tests pass** (was 309; +3 sumPerPersonShares). Committed in stages: multi-person bills, loan grouping, then per-person mode.

### Follow-up — settled loans group like Bills/Splits (same branch)

User: "Make sure to have the group just changed from Loan same with Bills and Splits." Bills and one-off/recurring Splits already collapse multi-person occurrences into expandable cards for BOTH pending and settled (via `groupSplits` + a settled History). Open loans got that grouping in the prior step, but **settled loans were still a flat list** — the one inconsistency.

`app/(app)/transactions/page.tsx`:
- Extracted the open-loan grouping into reusable `groupLoansByGroupId(list, keyPrefix?)` (adds `principal` sum; `keyPrefix` namespaces settled keys so expand state can't collide with the open group of the same `groupId`).
- `openLoanGroups` now uses it; new `settledLoanGroups` (prefix `settled:`).
- New `renderSettledLoanCard(loan, nested?)` (extracted from the old flat row) and `renderSettledLoanGroup(group)` — same collapsed/expandable shape as the open group + the Splits history (chevron, people count, direction · names, total principal line-through, delete per person).
- Replaced the flat `settledLoans.map(...)` with `settledLoanGroups.map(g => g.isGroup ? renderSettledLoanGroup : renderSettledLoanCard)`. Partial settlements render cleanly (the open and settled sides each show only their members; a 1-member settled "group" falls back to a solo card).

**Verification:** `tsc` clean; 312 tests pass; eslint 0 errors.

### Follow-up — settled loans behind a collapsible History (same branch)

User: "Let's add it" (the settled-loans History toggle for full parity with Splits). `app/(app)/transactions/page.tsx`: new `showLoanHistory` state (default collapsed); the settled-loans section is now a toggle button (`loans.settledHistory` {n} + chevron) that reveals `settledLoanGroups.slice(0, 10)` — same shape as the Splits settled History. New i18n `loans.settledHistory` (en + vi). tsc clean; locales valid; 312 tests pass.

---

## 2026-06-01 — Restart Transactions income/spending/net totals monthly

**Goal:** The INCOME / SPENDING / NET summary cards on the Transactions (Spending) page summed *every* transaction ever, so the numbers grew without bound and "this month vs last month" was impossible to read. Scope the totals (and the ledger below) to one month at a time, defaulting to the current month, with a month switcher so prior months stay reachable.

**Changes:**
- `app/(app)/transactions/page.tsx`:
  - Added month-scoping helpers near the other module-level helpers: `currentMonth()` (returns `today().slice(0,7)`), `shiftMonth(ym, delta)` (adds/subtracts months on a `YYYY-MM` string), and `formatMonthLabel(ym)` (→ e.g. "June 2026", `en-US` to match `formatDate`).
  - Added `selectedMonth` state (`string | null`), defaulting to `currentMonth()`. `null` = all-time view.
  - Extended the `filtered` memo with `matchMonth` (`tx.date.slice(0,7) === selectedMonth`, bypassed when `null`); added `selectedMonth` to its deps. Both the summary totals and the rendered list derive from `filtered`, so both now respect the selected month.
  - Added `selectedMonth` to `filterKey` so the paging counter resets when the month changes.
  - Added a month navigator above the summary cards: a pill with ◀ / month label / ▶ chevrons (`ChevronLeft` newly imported), plus an "All time" toggle button. Next-month chevron is disabled at the current month (no future data); chevrons are disabled/dimmed in all-time mode.
- `locales/en.json` & `locales/vi.json` — Added `transactions.allTime`, `transactions.prevMonth`, `transactions.nextMonth`.

**Notes:**
- Scoped *both* the cards and the ledger to the selected month (rather than cards-only) so the view is internally consistent — picking a month shows that month's numbers and that month's transactions. Search/type/category filters now operate within the selected month.
- Export CSV exports `filtered`, so it now exports the visible month's rows (consistent with what's on screen). All-time export is still available via the "All time" toggle.
- On the 1st of a month the current month may be near-empty — this is the intended "restart" behavior; tap ◀ to view the prior month.

**Verification:** `npm run typecheck` clean, `npm run lint` 0 errors (only pre-existing warnings elsewhere), `npm test` 290/290 passing.

---

## 2026-05-29 — Keep dashboard card action buttons on one line

**Goal:** The "View All" button in the Bill Forecast card was wrapping onto two lines in narrow layouts. Make all dashboard card header action buttons render their text cleanly on a single row.

**Changes:**
- `app/(app)/dashboard/page.tsx` — Added `whitespace-nowrap` to the four `CardHeader` action links so their labels never wrap:
  - Budget card "Manage" (indigo) link → `/planning`.
  - Savings Goals card "Manage" (purple) link → `/planning`.
  - Bill Forecast card "View All" (amber) link → `/bills` (the one that was wrapping; kept existing `inline-block mt-1`).
  - Recent Transactions card "View All" (emerald) link → `/transactions`.

**Notes:**
- Pure styling change; no logic, copy, or i18n keys touched.

---

## 2026-05-29 — Add display name preference in Settings

**Goal:** Let users choose the name shown in the dashboard greeting, defaulting to their Google account name when left blank.

**Changes:**
- `types/index.ts` — Added `displayName: string` to the `TaxSettings` interface (empty string = fall back to Google account name).
- `lib/utils.ts` — Added `displayName: ''` to `DEFAULT_TAX_SETTINGS`.
- `lib/sheets.ts` — Persist the new field in the user's Google Sheets `Settings` tab:
  - `getSettings` now reads the `display_name` key (defaults to `''`).
  - `saveSettings` now writes the `display_name` row.
- `app/(app)/settings/page.tsx` — New "Name Preference" card at the top of the settings list:
  - Uses `useSession()` (next-auth) to read the Google account name, shown as the input placeholder.
  - Text input bound to `settings.displayName`, saved via the existing Save Settings flow.
  - "Use Google name" link clears the custom value (reverts to default) when a custom name is set.
  - Loader now backfills `displayName: s.displayName ?? ''`.
- `app/(app)/dashboard/page.tsx` — Greeting now uses `settings.displayName` (trimmed) when set, otherwise falls back to the first word of the Google account name.
- `locales/en.json` & `locales/vi.json` — Added settings keys: `namePreference`, `displayName`, `displayNameDesc`, `displayNamePlaceholder`, `useGoogleName`.
- `lib/__tests__/tax.test.ts` — Added `displayName: ''` to the `BASE_SETTINGS` fixture to satisfy the updated type.

**Notes:**
- Settings live in the user's Google Sheets (no DB), so the new field is just another key-value row.
- Custom names are shown as-is in the greeting; Google names are still trimmed to first name only (existing behavior preserved).

**Verification:** `npm run typecheck` clean, `npm run lint` 0 errors, `npm test` 290/290 passing.

---

## 2026-05-29 — Removed arrow from "View All" links (branch claude/remove-view-all-arrow-OYAm6)

The `common.viewAll` translation string included a trailing `→` arrow (`"View All →"` in `locales/en.json:60`, `"Xem tất cả →"` in `locales/vi.json:60`). On the dashboard the two "View All" pill links (`app/(app)/dashboard/page.tsx` lines ~535 and ~589) render this string, so the arrow appeared inside the tinted pill and wrapped to a second line on narrow widths (visible in the Bills card). Removed the `→` (and trailing space) from both locale strings so the pills now read just "View All" / "Xem tất cả". No component/markup changes needed since the arrow lived entirely in the locale text.

---

## 2026-05-29 — Health banner "over income" subtitle truncation fix (branch claude/over-income-display-text-nG2Ay)

The `HealthBanner` subtitle in `app/(app)/dashboard/DashboardCharts.tsx` (line ~231) read `${over income amount} over income — check your budgets`. The `<p>` rendering it uses Tailwind `truncate` (single line, `overflow:hidden` + ellipsis, line ~257), so on narrow/phone widths the actionable tail `— check your budgets` was the part cut off, leaving the unhelpful `$2,255.46 over income — …`.

**Fix:** dropped the `— check your budgets` tail; subtitle is now just `${formatCurrency(monthSpending - monthIncome)} over income`. The clause was redundant — the banner **title** already says "Time to regroup" (the call to action) and the **"N over budget" badge** already points to where to look. The number-only string fits one line at normal widths so nothing important gets ellipsis'd. Kept the `truncate` class as a safety net. No change to the income=0 or on-track subtitle variants.

---

## 2026-05-29 — Dashboard "View All" links wrapped in themed pill containers (branch claude/view-all-button-container-CHWDT)

The two "View All" links on the dashboard (`app/(app)/dashboard/page.tsx`) were rendered as bare gray text links (`text-slate-500 dark:text-slate-400 hover:text-slate-900 …`), unlike the "Manage" links which sit inside a tinted, rounded pill matching their card's accent color (e.g. `text-indigo-600 … bg-indigo-50 dark:bg-indigo-900/30 px-3 py-1.5 rounded-lg`).

Reworked both "View All" links to use the same pill pattern as "Manage", colored to match their mother card's theme:
- **Bills This Month card** (amber theme, line ~535): now `inline-block mt-1 text-xs font-bold text-amber-600 dark:text-amber-400 hover:text-amber-500 dark:hover:text-amber-400 transition-colors bg-amber-50 dark:bg-amber-900/30 px-3 py-1.5 rounded-lg`. Added `inline-block mt-1` because this link stacks under the `upcomingBillsTotal` amount in a `text-right` column.
- **Recent Transactions card** (emerald theme, line ~589): now `text-xs font-bold text-emerald-600 dark:text-emerald-400 hover:text-emerald-500 dark:hover:text-emerald-400 transition-colors bg-emerald-50 dark:bg-emerald-900/30 px-3 py-1.5 rounded-lg`.

Color choice follows each card's existing icon-tint convention (Bills = amber, Recent = emerald). The `common.viewAll` translation string (which includes the `→` arrow) is unchanged. These were the only two `common.viewAll` usages in the app.

---

## 2026-05-29 — Dark mode UI completion (branch claude/dark-mode-ui-fixes-HEUJT)

Dark mode (class-based `.dark` on `<html>`, toggled in Settings, persisted to `localStorage` `nf_theme`, applied pre-paint via inline script in `app/layout.tsx`) had only been partially implemented: `transactions` list rows, `Sidebar`, `Card`, `Modal` carried `dark:` variants, but most pages/components rendered with hardcoded light-only Tailwind classes, so large blocks stayed white/black in dark mode. This pass made every section theme-complete.

### Color mapping conventions (mirrors the original `transactions` reference)
- Surfaces: `bg-white→dark:bg-slate-800`, `bg-slate-50→dark:bg-slate-700/50`, `bg-slate-100→dark:bg-slate-700`, `bg-slate-200→dark:bg-slate-600`.
- Text: `text-slate-900→100`, `800→200`, `700→300`, `600→300`, `500→400`, `400→500`, `300→600`.
- Borders/dividers: `border/divide-slate-50,100→dark:…-slate-700/60`, `…-200→…-700`, `…-300→…-600`.
- Colored tints: `bg-{c}-50→dark:bg-{c}-900/30`, `bg-{c}-100→/40`, `border-{c}-100/200→dark:border-{c}-800/50`, `text-{c}-500/600→dark:text-{c}-400`, `text-{c}-700/800→dark:text-{c}-300` (c = indigo/emerald/green/rose/red/amber/yellow/orange/sky/blue/purple/violet/teal/cyan/pink/fuchsia/lime). Solid vibrant buttons (`bg-indigo-600 text-white`) left unchanged.
- Primary/dark buttons invert: `bg-slate-900 text-white → +dark:bg-slate-100 dark:text-slate-900` (so they don't vanish against the dark `slate-900` page bg). Applied to `Button` primary variant, savings account-filter buttons, and the layout API-error sign-out button.

### Pages/components updated with `dark:` variants
- Pages: `dashboard/page.tsx`, `dashboard/DashboardCharts.tsx`, `dashboard/QuickAddTransaction.tsx`, `savings`, `planning`, `bills`, `paychecks`, `reports`, `accounts`, `settings`, `transactions` (modal/merchant/header/templates/empty states — the parts the original pass missed), landing `app/page.tsx`. Applied via a boundary-safe, idempotent regex transformer (skips already-paired classes; won't double-add when a `dark:` sibling is adjacent).
- Shared components (hand-edited): `Button` (all 4 variants), `Input`/`Select` (border/bg/text/placeholder/focus + label + error text), `Skeleton` (base + Accounts/Transactions wrappers), `CategoryIcon` (all category `bg/border/color` config strings + income/transfer/expense fallbacks), `HelpHint` (trigger + tooltip), `Sidebar` "customize navigation order" panel (the only Sidebar section previously missed).
- `app/(app)/layout.tsx` API-error screen: full-screen bg, card, rose tint, body text, sign-out button.

### globals.css
- `.dark body` now sets `color:#e2e8f0` (was inheriting dark `#0f172a`).
- Added dark `::-webkit-scrollbar-thumb` (light translucent) and dark `.glass`/`.glass-hover` (slate-tinted translucent panel for the landing login card).

### Charts (recharts colors are JS props, not Tailwind — can't use `dark:`)
- New `hooks/useIsDark.ts`: tracks the `.dark` class on `<html>` via `MutationObserver`, so charts re-color live when the theme toggles.
- `DashboardCharts.tsx`: added a `CHART.{light,dark}` palette (grid/axis/cursor/track/cursorStroke). Wired `useIsDark()` into `SavingsRateGauge` (ring track), `SpendingPieChart` (empty-state fill), `MonthlyBarChart` + `NetWorthTrendChart` (CartesianGrid, axis ticks, Tooltip cursor, ReferenceLine), and `FinancialHealthScore` (conic-gradient track). Custom tooltips were already className-based (got `dark:` variants). Alert cards (`bg-rose-50/60`, `bg-amber-50/60`) and their `bg-white/80` progress track got explicit dark variants (opacity-suffixed classes are skipped by the transformer).
- `reports/page.tsx`: `useIsDark()` drives a theme-aware `contentStyle`/`itemStyle`/`labelStyle` for the default recharts Tooltip (otherwise a white box on dark) plus grid/axis/cursor.

### Verification
- `npm run typecheck` clean, `npm run lint` 0 errors (25 pre-existing warnings unchanged), `npm run build` succeeds, `npm test` 290/290 pass.

---

## 2026-05-29 — Ledger consolidation, balance reconciliation, cache hardening, pagination, undo, aggregation (branch claude/xenodochial-lalande-9ce7eb)

Hardened the money-math and scaled the read path. All new functions are pure and unit-tested. Decisions confirmed with user: tests in `lib/__tests__`; Vercel hosting → cache fix with **no new dependency** (bounded staleness); **CSV import skipped** (export kept); recurring transactions skipped; reconcile basis = new `openingBalance` column.

### `lib/calculations.ts` (new pure functions — single source of truth for balance math)
- `nextBalanceForAccount(account, tx, mode)` — resulting balance for ONE account after a tx is applied/reversed; unrelated accounts unchanged. Wraps the existing `apply*/reverse*Balance` fns (incl. the `applyTransferToBalance` debt clamp `Math.max(0, …)`).
- `applyTransactionToBalances(accounts, tx, mode)` — maps `nextBalanceForAccount` across all accounts, returning a NEW array; untouched accounts keep the same reference (identity check drives `persistChanged`). Replaces the 8 duplicated balance-mutation blocks formerly inline in the transactions route's POST/PUT/DELETE.
- `reconcileAccountBalance(account, transactions)` — replays the account's ledger chronologically (`date`, then `createdAt`) from `openingBalance`; returns the balance it SHOULD have. Returns stored balance untouched when `openingBalance == null` (not yet baselined → avoids double-count).
- `deriveOpeningBalance(account, transactions)` — reverse-replays from current balance to backfill `openingBalance` for legacy rows; round-trips with reconcile. Unclamped (accurate unless a historical debt-overpayment clamp fired — rare/ambiguous, documented).
- `detectBalanceDrift(accounts, transactions, tolerance=0.01)` → `BalanceDrift[]` ({accountId,name,stored,expected,diff}); skips accounts without `openingBalance`.
- `filterTransactions(txns, TxFilter)` — pure search/type/category/account/monthKey/date-range filter. `paginate(items, page, pageSize)` — generic, clamps out-of-range/non-positive pages. `aggregateMonthlyTotals(txns)` (ignores transfers) and `aggregateCategoryTotals(txns, monthKey?)` — pre-aggregation so dashboards/reports skip full rescans.

### `types/index.ts`
- `Account.openingBalance?: number` — balance before any transactions; reconciliation basis. Optional/backward-compatible; backfilled for legacy rows.

### `lib/sheets.ts`
- `getAccounts` range `A2:H200` → `A2:I200`; parses column I as `openingBalance` (blank/undefined → `undefined`, NOT 0).
- `upsertAccount` writes `account.openingBalance ?? ''` to column I; `deleteRowById` last-col `'H'` → `'I'` (arg is unused `_lastCol`, cosmetic).

### `app/api/transactions/route.ts` (rewritten)
- POST/PUT/DELETE now go through `applyTransactionToBalances` + `persistChanged` helper (writes only accounts whose balance changed, via reference identity). Ledger row is written FIRST, balances second, so a partial balance-write failure self-heals on reconcile (transactions are source of truth). Centralized `invalidateTxCaches`. Transactions GET TTL `60_000` → `CACHE_TTL.SHORT`.

### `app/api/accounts/route.ts`
- POST self-maintains `openingBalance`: when client omits it, new accounts get `openingBalance = balance`; edits preserve the stored value (reads accounts once to distinguish). Accounts GET TTL → `CACHE_TTL.SHORT`.

### `app/api/accounts/reconcile/route.ts` (NEW endpoint, POST)
- Backfills missing `openingBalance` via `deriveOpeningBalance`, then repairs drift (writes reconciled balance when `|diff| > 0.01`). Never touches history. Returns `{backfilledCount, repairedCount, repaired[]}`. Invalidates accounts/dashboard/badges caches when anything changed.

### `lib/cache.ts`
- Added `CACHE_TTL = { SHORT: 15_000, MEDIUM: 30_000, LONG: 60_000 }` (default for `setCache` now MEDIUM) + `clearCache()` (test isolation). Documented Vercel per-instance behavior: cache is a short-lived read throttle; balance-critical data uses SHORT to bound the cross-instance stale window after a mutation.

### `lib/csv.ts` (NEW)
- `transactionsToCsv(transactions, accountName?)` — pure RFC-4180 serializer (extracted from the inline `exportCSV` in the transactions page); adds a "To Account" column for transfers. Page's `exportCSV` now calls it for the Blob download.

### `lib/toast.tsx`
- Toasts now accept an optional `action: {label, onClick}` (3rd arg, backward-compatible). Action toasts stay up 6s (vs 3.5s) and render a `<Toast.Action>` button that fires then dismisses.

### `app/(app)/transactions/page.tsx`
- **Undo on delete:** `handleDelete` captures the removed tx and shows an "Undo" toast → `restoreTransaction` re-POSTs (re-creating the row also re-applies balance effects).
- **Pagination:** `PAGE_SIZE = 50`; list view renders `filtered.slice(0, visibleCount)` with a "Show more (N)" button. Paging resets when filters change via the render-time "adjust state" pattern (`prevFilterKey`) — no effect, avoids the `set-state-in-effect` lint warning.

### i18n
- `locales/en.json` + `vi.json`: added `common.undo`, `transactions.toastRestored`, `transactions.toastFailedRestore`, `transactions.showMore` (`{count}` param).

### Tests (all in `lib/__tests__`, run by CI)
- `ledger.test.ts` — nextBalanceForAccount (incl. debt clamp + reverse inverse), applyTransactionToBalances (reference preservation), reconcile/derive round-trip, drift detection, filter/paginate, monthly/category aggregation.
- `csv.test.ts` — header, name mapping, transfer destination, quote escaping, 2-decimal amounts.
- `cache.test.ts` — TTL hit/expiry (fake timers), prefix invalidation, clearCache, TTL tier ordering.
- Suite: **270 passing**, typecheck clean, lint 0 errors (26 pre-existing warnings, none new).

### Reconcile UI — Settings "Balance Check" (safe dry-run flow)
- `lib/calculations.ts`: added pure `planReconcile(accounts, transactions, tolerance=0.01)` → `{ toBackfill: ReconcileBackfill[], toRepair: BalanceDrift[] }`. Single source of truth so the dry-run PREVIEW and the APPLY can never diverge.
- `app/api/accounts/reconcile/route.ts`: rewritten to use `planReconcile`. Body `{ dryRun: true }` returns the plan WITHOUT writing (powers preview). Apply path writes only touched accounts (backfill openingBalance and/or repair balance to `expected`). Still never touches transaction history.
- `app/(app)/settings/page.tsx`: new Card at the very bottom ("Balance Check"). Flow: **Check balances** (dry-run) → shows `stored → expected` per drifted account (or "all balances match", or "establishing baseline for N accounts") → **Fix balances** applies, **Cancel** dismisses. Nothing is written until the user confirms after seeing before/after. State: `reconcilePlan/reconcileBusy/reconcileError/reconcileDone`. Icons: `Scale/CheckCircle2/AlertTriangle`. Uses `formatCurrency`.
- i18n: `settings.reconcile*` keys (Title, Desc, Check, Checking, AllGood, BaselineOnly `{count}`, Apply, Applying, Applied, Error) in en + vi.
- Tests: `planReconcile` block added to `ledger.test.ts` (backfill-only consistent legacy acct; repair on drifted baselined acct; no-op when matching). Suite now **273 passing**.
- Build verified: `npm run build` registers `ƒ /api/accounts/reconcile` and compiles clean.

### Scaling readiness — Sheets retry/backoff + sheet-ID caching (resilience + cheap wins)
Confirmed architecture insight: **each user has their OWN spreadsheet** in their OWN Drive (`auth.ts findOrCreateSpreadsheet`), accessed with their OWN OAuth token. Google Sheets quotas are ~60 read + 60 write per minute **per user**, so the app already scales by user count (no shared contention). Real risks were (1) no retry on transient errors, (2) call-heavy writes. Chosen scope: "resilience + cheap wins" (no values.update refactor).

- `lib/retry.ts` (NEW): `isRetryableError(err, allow5xx=false)`, `backoffDelay(attempt, base=300, max=8000)`, `withRetry(fn, opts)`, `withRetryProxy(client)`.
  - **Finance-safe policy:** retry 429 + pre-response network errors (ECONNRESET/ETIMEDOUT/etc.) ALWAYS (request never processed → safe); retry 5xx ONLY for idempotent reads (`get`/`batchGet`) — NOT for `append` (avoids duplicate transactions on a retried write that may have succeeded).
  - `withRetryProxy` recursively wraps a googleapis client (preserves `this`), so every call auto-retries with zero call-site edits. 5xx allowed only when method name ∈ {get, batchGet}.
  - Exponential backoff + 25% jitter; `sleep` injectable for tests.
- `lib/sheets.ts`: `getSheetsClient` now returns `withRetryProxy(google.sheets(...))`. Added module-level `sheetIdCache` + `getSheetId(sheets, spreadsheetId, title)` (one metadata fetch populates all tab ids) + `invalidateSheetIdCache`. Replaced 3 `spreadsheets.get` metadata lookups (`deleteRowById`, `ensureNetWorthHistorySheet`, net-worth pruning) with cached `getSheetId` → row-delete writes drop ~3 calls → ~2 after warmup. `ensureNetWorthHistorySheet` invalidates the cache after adding the tab.
- `lib/auth.ts`: wrapped sign-in `drive`/`sheets` clients with `withRetryProxy` (resilient first-login provisioning). Added `opening_balance` header to new Accounts sheet seeding (col I, self-documenting).
- Tests: `retry.test.ts` (13 cases) — retryable classification (429/5xx/4xx/network/shapes), exponential+cap backoff, withRetry success/retry/exhaust/non-retryable/custom-predicate. Suite now **286 passing**; typecheck clean; build OK.
- Deferred (not needed at 10-20 users): values.update in-place write refactor, shared cross-instance cache (Upstash), server-side month-scoped transaction reads.

### Sheets scale note (answer to "will it overwhelm after a year?")
Google caps at 10M cells (~1.1M tx rows) — not the bottleneck. The real cost is the full-`A2:I` fetch + full-ledger recompute per navigation. Chosen mitigation (no spreadsheet structure change): UI pagination + pure aggregation/filter helpers, history fully preserved. Rollup/archive tabs deferred as future options if row counts get very large.

---

## 2026-05-28 — Fix budget "doubling" + redefine rollover as deficit-only on usage (branch claude/budget-amount-doubling-6Q4Dy)

**Bug:** With rollover enabled, a $100 monthly budget displayed as $200 with a "+$100 rollover" badge. Root cause was the rollover math: `carryover = baseBudget − prevMonthSpend` and `effectiveBudget = baseBudget + carryover` (= `2*baseBudget − prevMonthSpend`). When last month's spend was 0 — including a brand-new budget or any category with no prior-month transactions (`prevSpentForCategory` returns 0 in all those cases) — carryover equalled the full base, so the cap doubled.

**New model (per user spec):** the budget cap stays **fixed**; only last month's **overspend** rolls forward, and it adds to this month's **usage** (not the cap). Surplus/underspending does NOT roll over. New budgets carry nothing (since `prevSpend ≤ base ⇒ deficit 0`), which removes the phantom doubling.

### `lib/calculations.ts`
- Removed `calcRolloverCarryover` and `calcEffectiveBudget`.
- Added `calcRolloverDeficit(baseBudget, prevMonthSpend) = Math.max(0, prevMonthSpend − baseBudget)` (≥ 0, the carried-over overage).
- Added `calcEffectiveSpent(spent, rolledOverDeficit) = spent + rolledOverDeficit` (cap unchanged; only the "used" side grows).

### `app/(app)/planning/page.tsx`
- Import updated to the two new fns.
- Replaced `effectiveMonthlyAmount`/`carryoverAmount` helpers with a single `rolledOverDeficit(budget)` (returns 0 when rollover disabled).
- Derived stats: `totalBudgeted` now sums fixed `monthlyAmount(b)`; `overBudgetCount` compares `calcEffectiveSpent(spent, rolledOver)` against the fixed `monthlyAmount(b)`.
- Per-budget map now computes `monthly` (fixed cap), `rolledOver`, actual `spent`, and `usage = calcEffectiveSpent(spent, rolledOver)`. `pct`/`over`/`remaining` use `usage`; `projected` = pace-of-actual-spend + `rolledOver`. `momDiff`/`categoryPct` still use actual `spent`.
- `BudgetItem` props: `carryover` → `rolledOver`, added `usage`. Header numerator now shows `usage` / `monthly`. Meta badge: when `rolledOver > 0`, renders rose `+{amount} {t('planning.rolledOver')}` note (no more green/red two-way "rollover" badge). 3mo-avg comparison still uses actual `spent`.

### Locales — added `planning.rolledOver`
- `en.json`: "from last month"; `vi.json`: "từ tháng trước".

### Tests — `lib/__tests__/calculations.test.ts`
- Replaced the `calcRolloverCarryover`/`calcEffectiveBudget` suites with `calcRolloverDeficit` (surplus→0, overspend→overage, new budget→0) and `calcEffectiveSpent` (usage = spend + rolled deficit) suites, covering the $100/$20 deficit and $70 surplus scenarios.

Verified: `tsc --noEmit` clean, eslint 0 errors (pre-existing line-88 setState-in-effect warning only), 213 tests pass.

---

## 2026-05-28 — UI enhancements: flexible banner, savings gauge, multi-category filter, shared swipe-to-delete, budget card alignment (branch claude/dashboard-transactions-ui-updates-cOJAZ)

Five enhancement requests; current functions/formulas preserved (only optimized/enhanced). tsc clean, eslint 0 errors (pre-existing warnings only), 234 tests pass, `next build` clean.

### 1 — Flexible dashboard health prompt (`app/(app)/dashboard/DashboardCharts.tsx` `HealthBanner` + `locales/en.json`,`vi.json`)
- The danger title was always the fixed "already over". Now a situation-aware `title` is computed from `overByPct = (monthSpending - monthIncome) / monthIncome`:
  - `< 0.10` → `charts.overSlight` ("A bit over this month")
  - `< 0.30` → `charts.overModerate` ("Past your income")
  - else → `charts.overHeavy` ("Time to regroup")
- `great` status also varies: `savingsRate >= 30` → `charts.thriving` ("Thriving"), else existing "Great shape".
- Renders `{title}` instead of `{cfg.title}`. Old `charts.overBudget` key kept (unused by banner now, still referenced elsewhere). Added 4 keys to both en/vi locale files under `charts`.

### 2 — Savings Rate visualization (`DashboardCharts.tsx` new `SavingsRateGauge` + `app/(app)/dashboard/page.tsx`)
- New exported client component `SavingsRateGauge`: a compact SVG radial ring (animated `strokeDashoffset` via framer-motion, reuses `useChartReady`) with the % in the center and the note beside it. Tier color: ≥20 emerald, ≥10 indigo, ≥1 amber, else rose.
- Dashboard `stats` array: added a `viz: number | null` field to every stat (only the Savings Rate stat sets `viz: savingsRate`). In the stats grid map, when `viz !== null` the card renders `<SavingsRateGauge value note={annotation} />` instead of the `FitText` number/delta/annotation block. `calcSavingsRate` formula untouched.

### 3 — Multi-select transaction category filter (`app/(app)/transactions/page.tsx`)
- `categoryFilter: string` → `categoryFilters: string[]`. Filter match: `categoryFilters.length === 0 || categoryFilters.includes(tx.category)`. Added `toggleCategory(c)` (add/remove). `activeFilterCount = (filter!=='all'?1:0) + categoryFilters.length`.
- Filter sheet: category buttons (kept the separate **Expenses** / **Income** labeled groups so duplicate names across income/expense are still surfaced) now toggle membership; "All" clears the array; added a header **Clear (n)** button to clear all category choices. Active-filter chip row renders one removable chip per selected category + a combined "Clear filters" chip when >1 filter active. Empty-state + bottom reset use `setCategoryFilters([])`.

### 4 — Shared swipe-to-delete (`components/ui/SwipeToDelete.tsx` NEW) applied to transactions, bills, planning budget cards
- New reusable `SwipeToDelete` wrapper: reveal width reduced 76px→64px (smaller padding); animated reveal (gradient `from-rose-600 via-rose-500 to-rose-400`, trash icon scales+fades in with drag via `useTransform`). Mouse drag works too. Child must paint its own opaque bg.
- **Transactions** `SwipeableRow`: refactored to use the shared component; removed the inline trash `Button` (delete is now swipe-only); kept edit. Dropped now-unused `Trash2`, `useMotionValue`, `animate` imports.
- **Bills** active + inactive cards: wrapped in `SwipeToDelete`, removed the trash `<button>` (kept edit / mark-paid / pause / resume). Action buttons got `e.stopPropagation()`. Dropped unused `Trash2` import.
- **Planning** `BudgetItem`: wrapped the `Card` in `SwipeToDelete` (inside `Reorder.Item`), removed the trash `Button`. Grip `onPointerDown` now calls `e.stopPropagation()` before `controls.start(e)` so vertical reorder-drag and horizontal swipe-drag don't both fire. `Trash2` import kept (still used by `GoalItem`).

### 5 — Budget card font alignment (`app/(app)/planning/page.tsx` `BudgetItem`)
- Header restructured: row 1 = `[grip] [category truncate flex-1] [spent / limit tabular-nums] [edit]`; the budget-per-period + rollover info moved to a dedicated full-width meta line (`pl-6`, flex-wrap) below so it no longer collides with the title/amount.
- The rollover formula (loved) is now a highlighted pill: `+$X rollover` on `bg-emerald-50 text-emerald-700` (positive) / `bg-rose-50 text-rose-600` (negative), `tabular-nums`. `calcRolloverCarryover` value unchanged. Progress bar + footer rows untouched.

---

## 2026-05-28 — Bills: remove month comparison; Health Score UI: color-coded factor bars

### Bills page (`app/(app)/bills/page.tsx`)
- Removed the per-bill "Paid this month: $X (±$Y vs expected)" line on active bill cards.
- Deleted the now-unused `thisMonthKey` and `thisMonthCategorySpend` memos, plus the `paidThisMonth`/`paidDiff` locals in the bill map.

### Financial Health Score — 6-factor verification
- Verified the composite is correct: Savings Rate (25) + Emergency Fund (20) + Budget Adherence (15) + Debt-to-Income (20) + Net Worth Trend (10) + Spending Volatility (10) = 100 max. 55 score-related Vitest tests pass.
- Computation lives in `app/(app)/dashboard/page.tsx` (lines ~254-260); pure scoring fns in `lib/calculations.ts`.

### Health Score UI fix (`app/(app)/dashboard/DashboardCharts.tsx`, `FinancialHealthScore`)
- Factor progress bars previously always indigo with no points shown — bar width didn't visually convey the assessment.
- Now: bar width = `round(score/max * 100)%`; bar color reflects ratio (≥0.8 emerald, ≥0.6 indigo, ≥0.4 amber, ≥0.2 orange, else rose).
- Added a `score/max` points label (tabular-nums) next to each factor's metric detail so the bar matches the assessment score.

---

## 2026-05-28 — UI sprint: 4 changes (branch claude/flamboyant-meninsky-5522b8, 4 commits)

Four independent UI requests, one commit each on the same branch. tsc clean, eslint clean (pre-existing warnings only), 234 tests pass.

### PR1 — Dashboard stat card orphan blank space
- **`app/(app)/dashboard/page.tsx`**: stats grid is `grid-cols-2 sm:grid-cols-3 lg:grid-cols-5` with 5 cards, so on a 2-col mobile layout the last card (Savings Rate) sat alone with blank to its right. Added `idx` to the `stats.map` and, when count is odd, the final card gets `col-span-2 sm:col-span-1` so it stretches full-width on mobile only. Decision: user chose "stretch full-width" over adding a 6th KPI.

### PR2 — Move Spending Pace to Reports, remove Cash Flow from dashboard
- **`app/(app)/dashboard/page.tsx`**: removed the "Cash Flow" `MonthlyBarChart` card (already in Reports) and made the spending pie a full-width card (was a 2-col `grid` with the bar chart). Removed the Spending Pace section. Deleted now-unused `monthlyData` computation, `spendingPaceData`, and imports `MonthlyBarChart`, `SpendingPaceWidget`, `calcSpendingPace`. `monthlyTotals` kept (still feeds emergency fund / health arrays).
- **`app/(app)/reports/page.tsx`**: now also fetches `/api/budgets` (parallel with transactions). Added a `useMemo` computing current-month `categorySpend` + `calcSpendingPace(budgets, …)` — always current month regardless of `selectedYear`. Renders a "Spending Pace" card (imports `SpendingPaceWidget` from `../dashboard/DashboardCharts`, `calcSpendingPace` from `@/lib/calculations`, `Budget` type). Uses client `t('dashboard.spendingPace')` keys.

### PR3 — Planning budget card title/number overlap
- **`app/(app)/planning/page.tsx`** `BudgetItem`: long category names (e.g. "Transportation") overflowed and collided with the right-side spent/limit amount. Added `truncate` to the category `<p>` (parent already `flex-1 min-w-0`).

### PR4 — Transaction filter missing income categories
- **`app/(app)/transactions/page.tsx`** filter sheet: previously only `expenseCategories` were listed. Now renders two labeled groups — "Expenses" (rose label) and "Income" (emerald label) — each mapping its own list; the "All" reset button sits above both. `incomeCategories` already came from `useCategories()`. Keys prefixed `exp-`/`inc-` to avoid collisions when a name exists in both groups. No new functions added (so no new test file needed).

---

## 2026-05-12 — Fix: billing & transaction dates show 1 day early (PR #11: claude/fix-billing-date-offset)

Root cause: `new Date("YYYY-MM-DD")` treats date-only strings as UTC midnight. In UTC-negative timezones, `.toLocaleDateString()` and `.getDate()` return the previous calendar day. Server components (dashboard) were unaffected because Node.js server runs in UTC. Client components (bills page, transactions) showed 1 day early.

### Files
- **`lib/utils.ts`**
  - `formatDate(dateStr)`: changed from `new Date(dateStr).toLocaleDateString(...)` to `new Date(y, m-1, d).toLocaleDateString(...)` (local midnight, no UTC shift)
  - `today()`: changed from `new Date().toISOString().split('T')[0]` (UTC date) to `getFullYear/getMonth/getDate` (local calendar date)
- **`app/(app)/bills/page.tsx`**
  - Added `parseLocalDate(dateStr)` helper: `new Date(y, m-1, d)` — used everywhere a YYYY-MM-DD string was previously passed to `new Date()`
  - `nextDueAfter()`: uses `parseLocalDate()` + local date parts for output (no more `toISOString()` return)
  - `CashflowCalendar`: bill/paycheck day mapping uses `parseLocalDate()`
  - `BillsTimeline`: same
  - `overdueBills` filter: `parseLocalDate(nextDue) < todayMidnight` (local midnight comparison)
  - `upcomingCount` filter: same local-midnight comparison
  - `daysUntil` per bill: `parseLocalDate(nextDue) - todayMidnight`
  - `todayMidnight` memoized via `useMemo`

---

## 2026-05-12 — Feat: same-day transaction sort by creation time (PR #12: claude/fix-transaction-time-sort)

Added `createdAt?: string` (ISO timestamp) as a secondary sort key so transactions added on the same calendar date appear newest-first (stacking). Time is internal only — never displayed.

### Schema change
- Google Sheets Transactions column I: `createdAt` (ISO string, optional). Existing rows without this column fall back to id-based ordering (`id` is `${Date.now()}_${random}`, so it also sorts by creation time).

### Files
- **`types/index.ts`**: added `createdAt?: string` to `Transaction`
- **`lib/sheets.ts`**:
  - `getTransactions` range: `A2:H1000` → `A2:I1000`
  - `rowToTransaction`: reads `r[8]` as `createdAt`
  - `addTransaction`, `updateTransaction`: write `createdAt` to col I
  - `deleteTransaction`, `updateTransaction` (delete step): last col changed `H` → `I`
  - `batchGetBadgesData`: range `H1000` → `I1000`; mapper adds `createdAt: r[8]`
  - `batchGetDashboardData`: same range + mapper update
- **`app/(app)/transactions/page.tsx`**: sort uses `(date desc, createdAt desc)`; new transactions include `createdAt: new Date().toISOString()`; edits preserve original `createdAt`
- **`app/(app)/dashboard/QuickAddTransaction.tsx`**: includes `createdAt` on submit
- **`app/(app)/bills/page.tsx`**: payment transactions include `createdAt`
- **`app/(app)/dashboard/page.tsx`**: `recentTx` sort uses same two-key sort

---

## 2026-05-12 — Perf: server-side optimizations (PR: claude/perf-optimizations)

- `app/(app)/dashboard/page.tsx` — single-pass `monthlyTotals` map (eliminated 18+ array scans); `budgetData` O(1) lookups; `last3MonthsExpenses`/`income` from precomputed map
- `app/(app)/reports/page.tsx` — single `useMemo` with one `for` loop (replaced 36+ passes per render)
- `app/(app)/dashboard/DashboardCharts.tsx` — `categoryTotal` computed once before `.map()` in `SpendingPieChart` (was O(n²))
- `app/(app)/planning/page.tsx` — `useMemo` for `monthExpenses`/`prevMonthExpenses`; precomputed spend maps; O(1) `spentForCategory`; Set-based `unbudgetedWithSpending`
- `app/api/transactions/route.ts` — eliminated second `getAccounts()` Sheets call in PUT handler using in-memory `accountMap`

---

## 2026-05-12 — Perf: client-page redundant array passes and O(n) lookups (branch: claude/fix-transactions-billing-Tbt4h)

Eliminated repeated array scans and linear account lookups across five client pages.

### Changes

**`app/(app)/transactions/page.tsx`**
- Added `useMemo` import
- `filtered` list is now memoized (deps: `transactions`, `search`, `filter`, `categoryFilter`) — was recomputed on every render
- `totalIncome`/`totalExpense` now computed in single `useMemo` pass over `filtered` (was 2× `filter().reduce()`)
- `accountMap` `useMemo` (O(1) `Record<id, name>`) replaces `accounts.find()` inline function — called on every row and in CSV export
- `merchantRows` now `useMemo(() => buildMerchantRows(filtered), [filtered])` — skips rebuild when filtered hasn't changed

**`app/(app)/accounts/page.tsx`**
- `netWorth`, `totalAssets`, `totalDebt` computed in one `useMemo` pass (was 3 separate `reduce`/`filter` chains = 3× full array scan)
- `grouped` object built in one `useMemo` pass with a single `for` loop (was 5× `accounts.filter()` = 5× full array scan)

**`app/(app)/paychecks/page.tsx`**
- Added `useMemo` import
- `ytdPaychecks` memoized (deps: `paychecks`, `currentYear`)
- `ytdNet`, `ytdGross`, `ytdGratuity` computed in single `useMemo` pass (was 3× `reduce`)
- `accountMap` O(1) map replaces `accounts.find()` per rendered paycheck row
- `checkingAccounts` memoized (was `accounts.filter()` on every render)

**`app/(app)/savings/page.tsx`**
- Added `useMemo` import
- `savingsAccountIds` memoized
- `accountMap` O(1) map replaces 2× `accounts.find()` per transaction in the history list

**`app/(app)/bills/page.tsx` — `CashflowCalendar`**
- `totalBillsAmt` and `totalPaychecksAmt` now accumulated inside existing `forEach` loops (eliminated `Object.values().flat().filter().reduce()` chain)
- Deduplicated `Object.entries().sort()` comparator and `toLocaleString` month label (both called twice in legend)

---

## 2026-05-12 — Fix: first checking account balance saved as $0.00

User report: on a brand-new spreadsheet, the very first account added (checking, by default) showed $0.00 after save even when a balance was typed. Later savings/credit accounts saved correctly.

Root-cause analysis (no single smoking gun, so the fix hardens three layers that could each produce the symptom):

1. **Input was `<input type="number" step="0.01">`** — strict browser validation. On some mobile keyboards and non-US locales, typing "1000" or "1,000" can leave `e.target.value === ''`, which then runs through `parseFloat('') || 0 = 0`. Switched to `type="text" inputMode="decimal"` so the numeric keypad still appears on mobile but the value is never silently rejected. Input still strips non-numeric chars via `e.target.value.replace(/[^0-9.,\-]/g, '')`.

2. **`parseFloat` is locale-fragile** — `parseFloat('1,000')` returns `1`, `parseFloat('1.000,50')` returns `1`. Replaced the inline `parseFloat(form.balance) || 0` with a `parseBalance(input)` helper at the top of `app/(app)/accounts/page.tsx` that:
   - strips currency symbols / letters / spaces,
   - treats the last `.` or `,` as the decimal separator (rest are thousands),
   - preserves a leading minus,
   - returns `0` on `NaN`/`Infinity`.

3. **Sheets reads used `FORMATTED_VALUE` (the default)** — if Google Sheets auto-formats a column as currency, `r[4]` comes back as `"$100.00"`, and `Number("$100.00") === NaN`. Added `valueRenderOption: 'UNFORMATTED_VALUE'` to both `getAccounts()` and the two `batchGet*` helpers so numbers stay numeric. Also switched the parse from `Number(r[4] ?? 0)` to `Number(r[4]) || 0` so NaN falls back to 0 instead of propagating into the UI. Sibling string fields wrapped in `String(...)` for the same robustness.

### Files
- `app/(app)/accounts/page.tsx` — new `parseBalance()` helper above `EMPTY_FORM`; balance Input switched from `type="number"` to `type="text" inputMode="decimal"` with input sanitization; `handleSave` now calls `parseBalance(form.balance)` instead of inline `parseFloat`.
- `lib/sheets.ts` — `getAccounts()`, `batchGetBillsBudgetsTransactions()`, and `batchGetDashboardData()` now request `valueRenderOption: 'UNFORMATTED_VALUE'`; account row parsing uses `Number(r[4]) || 0` and wraps string fields with `String(...)`.

### Why not just one of these
We can't deterministically prove which layer was failing from the report alone, but each is an independently-known footgun in this stack. Hardening all three eliminates the symptom regardless of which one triggered it in the user's environment. None of the changes alter persisted data or affect other entities adversely.

---

## 2026-05-12 — Vietnamese language support (PR: claude/add-vietnamese-language-b0FQq)

Full i18n implementation with no new npm dependencies. Lightweight React Context + JSON dictionaries approach.

### Architecture
- **`/locales/en.json`** + **`/locales/vi.json`** — all UI strings as nested JSON (namespaces: nav, common, login, apiError, dashboard, charts, quickAdd, transactions, paychecks, bills, accounts, savings, planning, reports, settings, categories)
- **`/lib/i18n/index.ts`** — server-side `t(key, lang, params?)` function with `{placeholder}` interpolation; used in server components
- **`/lib/i18n/context.tsx`** — `LanguageProvider` + `useTranslation()` hook; client components use `const { t, lang, setLang } = useTranslation()`
- **Persistence**: cookie `nf_lang` (server-readable, 1-year max-age) + localStorage `nf_lang` (instant client paint) + `TaxSettings.language` in Google Sheets (cross-device sync)
- **SSR**: `app/layout.tsx` reads `nf_lang` cookie → sets `<html lang="...">` + passes `initialLang` to `SessionProvider`
- **Category display**: stored values stay English; display uses `t(\`categories.${category}\`)`
- **Number/date formatting**: kept as en-US throughout

### Files changed
- **`types/index.ts`** — Added `Language = 'en' | 'vi'` type; added `language: Language` to `TaxSettings`
- **`lib/utils.ts`** — Added `language: 'en' as const` to `DEFAULT_TAX_SETTINGS`
- **`lib/sheets.ts`** — `getSettings()` reads `language` key (fallback `'en'`); `saveSettings()` writes `['language', settings.language]`
- **`lib/i18n/index.ts`** — NEW: server-side translation helper
- **`lib/i18n/context.tsx`** — NEW: LanguageProvider + useTranslation hook with cookie/localStorage sync
- **`locales/en.json`** — NEW: all English strings
- **`locales/vi.json`** — NEW: all Vietnamese strings with proper diacritics; finance terms translated literally; untranslatable terms (401k, HSA, IRA, FICA, SS) kept in English
- **`app/layout.tsx`** — async, reads `nf_lang` cookie, sets `html lang`, passes `initialLang` to SessionProvider
- **`components/SessionProvider.tsx`** — wraps with `LanguageProvider` accepting `initialLang`
- **`app/page.tsx`** — login page translated (server component, reads cookie)
- **`app/(app)/layout.tsx`** — API error screen translated (server component)
- **`components/Sidebar.tsx`** — desktop + mobile nav + customize sheet translated
- **`app/(app)/dashboard/QuickAddTransaction.tsx`** — translated
- **`app/(app)/settings/page.tsx`** — added "Language & Region" card at top with EN/VI switcher; all settings strings translated; `setLang()` called on switch (immediate cookie+localStorage update); language synced from server settings on load
- **`app/(app)/dashboard/page.tsx`** — translated (server component)
- **`app/(app)/dashboard/DashboardCharts.tsx`** — translated (client component)
- **`app/(app)/transactions/page.tsx`** — translated
- **`app/(app)/paychecks/page.tsx`** — translated
- **`app/(app)/bills/page.tsx`** — translated
- **`app/(app)/accounts/page.tsx`** — translated
- **`app/(app)/savings/page.tsx`** — translated
- **`app/(app)/planning/page.tsx`** — translated
- **`app/(app)/reports/page.tsx`** — translated

### Language switching flow
1. User picks EN/VI in Settings → `setLang()` sets cookie + localStorage immediately
2. Settings save → `language` written to Google Sheets
3. Next visit → `app/layout.tsx` reads cookie → correct `html lang` + `initialLang` for LanguageProvider
4. On settings load → if `s.language !== lang`, reconcile (cross-device sync)

---

## 2026-05-11 — Financial Health Score rebuild (PR: claude/health-score-rebuild)

Replaced 4-factor (savings 25 / emergency 25 / budget 25 / debt-to-asset 25) composite with **6-factor weighted** model so a single distorted ratio (e.g. debt/asset 2672% when assets ≈ 0) can no longer sink the entire score.

New weights (total 100):

| Factor | Max | Replaces |
|---|---|---|
| Savings Rate | 25 | re-bucketed (8 tiers: 0/4/9/14/18/22/25) |
| Emergency Fund | 20 | re-bucketed (7 tiers: 0/3/6/9/13/16/20) |
| Budget Adherence | 15 | now adherence-ratio based, neutral 7 when no budgets |
| **Debt-to-Income** | 20 | replaces debt-to-asset (totalDebt ÷ avgMonthlyIncome×12) |
| **Net Worth Trend** | 10 | NEW — avg MoM % across up-to-4 latest snapshots |
| **Spending Stability** | 10 | NEW — coefficient of variation of last 3-mo expenses |

### Files
- `lib/calculations.ts`:
  - Re-bucketed `calcSavingsRateScore`, `calcEmergencyScore`, `calcBudgetScore`
  - **Added** `calcDebtToIncomeScore`, `calcDebtToIncomeRatio`
  - **Added** `calcNetWorthTrendScore`, `calcAvgMomPct` (null when <2 snapshots; skips zero-base points)
  - **Added** `calcSpendingVolatilityScore`, `calcCoefficientOfVariation` (population stddev / mean; null when mean ≤ 0)
  - Kept legacy `calcDebtScore` (debt-to-asset) marked legacy for back-compat
  - `calcHealthGrade` thresholds unchanged (85/70/55/40)
- `app/(app)/dashboard/page.tsx`:
  - Compute `avgMonthlyIncome` (3-mo mean), `dti`, `netWorthTrendPct` (slices last 4 of `netWorthPoints`), `spendingCv`
  - Sum 6 component scores into `healthScore`
  - Pass `dti`, `netWorthTrendPct`, `spendingCv`, `breakdown {...}` to `FinancialHealthScore`
- `app/(app)/dashboard/DashboardCharts.tsx`:
  - `HealthScoreData` — removed `debtRatio`; added `dti`, `netWorthTrendPct`, `spendingCv`, `breakdown`
  - `FinancialHealthScore` — 6 rows; new formatters: `fmtDti` (None/%/×), `fmtTrend` (+/-X%/mo), `fmtCv` (±X%)
  - Subtitle: "4-factor" → "6-factor composite score"
- `lib/__tests__/calculations.test.ts` — updated existing score tests for new tier values; added 60+ new tests for the 6 new helpers
- All 182 tests pass; tsc clean.

---

## 2026-05-11 — Budget overshoot help tooltip (PR: claude/budget-overshoot-help)

Adds a reusable inline help tooltip (`HelpHint`) explaining what each budget badge means. The overshoot math itself was already correct — users were just confused by the terminology.

### Files
- **NEW** `components/ui/HelpHint.tsx` — click-toggle popover with outside-click and Escape dismissal; framer-motion fade; right/left align; accessible (`aria-label`, `aria-expanded`, role="tooltip")
- `app/(app)/dashboard/page.tsx` — `<HelpHint>` next to "Budget Progress" CardTitle (align="left")
- `app/(app)/planning/page.tsx` — same `<HelpHint>` next to "Budgets" section header

### Tooltip contents
Explains the four badge variants (`~$X overshoot`, `On pace`, `$X over`, `+$X vs last mo`) plus the projection formula: `projection = (spent ÷ days elapsed) × days in month`.

---

## 2026-05-11 — Paid-off credit card celebration (PR: claude/credit-card-paid-off)

Replaces the unflattering `-$0.00` red display on credit/loan cards with a celebratory paid-off badge.

### Behavior
- `balance < 0` — still shows green `+$X (credit)` (unchanged)
- `balance === 0` — **NEW** `<PaidOffBadge>`: emerald `$0.00` in `font-black` with checkmark, brief one-shot confetti burst (14 particles, deterministic trajectories), session-storage gated per-account so it doesn't replay on every list refresh
- `balance > 0` — still shows red `-$X owed` (unchanged)

### Files
- `app/(app)/accounts/page.tsx`
  - new branch in display logic (line ~226): `balance === 0` → `<PaidOffBadge accountId={...} />`
  - imports: `useRef`, `useMemo`, `motion`, `AnimatePresence`
  - **new local component `PaidOffBadge`** at bottom of file:
    - spring-scale entry on the `$0.00` text
    - confetti particles use deterministic `(i*7)%14` jitter + `(i%4)*0.08` duration variance (pure during render — passes `react-hooks/purity` lint)
    - `sessionStorage` key `paidoff-confetti:${accountId}` ensures one burst per account per browser session

---

## 2026-05-11 — Negative sign wrapping fix (PR: claude/negative-sign-flex)

The `-` of a `-$X.XX` amount was wrapping onto its own line when summary cards / table cells became too narrow (the user's screenshots show this on the transactions Net card and on the reports monthly Saved column). Fix uses **`FitText`** + `min-w-0` + `whitespace-nowrap` so the amount stays on one line and auto-shrinks within the container.

### Strategy
- **Cards (transactions, reports, bills summary)** — swap fixed `text-xl`/`text-2xl` `<p>` for `<FitText>` which sets `whitespace-nowrap` + `overflow-hidden` and binary-shrinks font down to `minSize` to fit. Adds `min-w-0` on parent so flex/grid items can shrink below content width.
- **Tables (reports monthly breakdown)** — add `whitespace-nowrap` to each numeric `<td>`; the outer `overflow-x-auto` already provides horizontal scroll fallback.

### Files
- `app/(app)/transactions/page.tsx` — Income/Spending/Net summary cards now use `FitText`; imported `FitText`
- `app/(app)/reports/page.tsx` — 4-card year summary uses `FitText`; monthly breakdown table cells get `whitespace-nowrap`; imported `FitText`
- `app/(app)/bills/page.tsx` — 3-card Monthly/Active/Overdue summary uses `FitText`; imported `FitText`

---

## 2026-05-11 — Inverted red fill for negative savings goal bars (PR: claude/savings-negative-bar)

Savings goals linked to an overdrawn account previously showed a fully-empty (or zero-width) bar — visually identical to a 0% goal — even though the underlying balance was deeply negative. Fix: when `current < 0`, render an **inverted right-anchored rose-500 bar** with width proportional to the deficit (`min(100, |current/target|*100)%`).

### Visual logic
- `current >= target` (achieved) — full emerald bar, left-to-right (unchanged)
- `0 ≤ current < target` — partial indigo bar, left-to-right (unchanged)
- `current < 0` — **NEW** rose bar anchored to RIGHT, width `min(100, |pct|)`, deficit label
- Percentage badge becomes `bg-rose-50 text-rose-700` when negative
- Current-amount text becomes `text-rose-600` when negative

### Files
- `app/(app)/planning/page.tsx`
  - `goal.map(...)` block: replaced `Math.min(100, ...)` with `Math.max(-100, Math.min(100, ...))` so `pct` keeps its sign
  - `GoalItem` bar: conditional render, absolute right-anchored rose div for the negative branch
- `app/(app)/dashboard/DashboardCharts.tsx` — same treatment in `GoalsSummary`; uses framer-motion `motion.div` for animated entry
- `app/(app)/savings/page.tsx` — same treatment in inline goals grid

---

## 2026-05-11 — Paycheck tips: total-first input flow (PR: claude/paycheck-tips-flow)

Flips the paycheck input semantics so users enter the **total amount they received** (which includes tips), then list the tips separately. Tips are subtracted to derive the taxable wage base — the underlying tax math is unchanged.

### Old flow (deprecated)
1. User enters `grossAmount` (taxable only)
2. User enters `gratuityAmount` (non-taxable, added on top)
3. Display: Net = `(gross - taxes) + tips`

### New flow
1. User enters `totalAmount` (full check, including tips)
2. User enters `gratuityAmount` (optional)
3. `taxableGross = max(0, total - tips)` — fed into `calcPaycheckTax`
4. Display: Net = `(taxableGross - taxes) + tips` = `total - taxes`

### Data model
- **No schema changes.** `PaycheckEntry.grossAmount` still stores the taxable portion. Existing YTD wage-base lookups (`paychecks[].grossAmount`) keep working identically.
- The income transaction amount remains `preview.netPaycheck + gratuity` (mathematically equivalent to `total - taxes`).

### Files
- `app/(app)/paychecks/page.tsx`
  - Form field renamed: `grossAmount` → `totalAmount`
  - `useEffect` preview now computes `taxableGross = max(0, total - tips)` and passes to `calcPaycheckTax`
  - Input labels: "Gross Amount (taxable)" → "Total Amount (incl. tips)"; "Gratuity" → "Tips / Gratuity"
  - Added helper text under the tips field
  - Preview header now shows: Total → less Tips → Taxable Wages → deductions → Net of wages → add Tips → Total Take-Home
  - List row column "Gross" → "Wages", "Gratuity" → "Tips"
  - YTD summary card labels: "YTD Gross" → "YTD Taxable Wages", "YTD Gratuity" → "YTD Tips"; "YTD Net (take-home)" now includes tips so the user sees actual cash received

---

## 2026-05-11 — Menu Order: mobile-only customization (PR: claude/menu-order-mobile)

The desktop version doesn't need menu reordering. The Settings page "Menu Order" card was specifically wired to the desktop sidebar (via `novafi_nav_order` localStorage key); mobile already had its own separate customize sheet inside `MobileNav` (via `novafi_mobile_nav_order`). This PR removes the now-unused desktop machinery so customization is **mobile-only**, accessed via the existing `Customize` sheet at the bottom of the mobile nav.

### Changes
- **`components/Sidebar.tsx` (desktop `Sidebar`)**
  - Reads from fixed `NAV` array instead of `getSortedNav()`
  - Removed `getSortedNav()`, `NAV_ORDER_KEY`, `useState`/`useEffect` for sortedNav
- **`app/(app)/settings/page.tsx`**
  - Removed the entire "Menu Order" Card from the rendered settings page
  - Removed `NAV_ITEMS`, `NAV_ORDER_KEY`, `getStoredNavOrder()`, `NavReorderItem`, `NavReorderRow` helpers
  - Removed `navOrder` state and its persistence on save
  - Dropped now-unused imports: `GripVertical`, `LayoutDashboard`, `Landmark`, `DollarSign`, `ArrowLeftRight`, `PiggyBank`, `Calendar`, `BarChart3`, `FileText`, `Settings as SettingsIcon`, `Reorder`, `useDragControls`

### What's preserved
- **`MobileNav`** in `components/Sidebar.tsx` keeps its `MOBILE_NAV_ORDER_KEY = 'novafi_mobile_nav_order'`, customize sheet, up/down move arrows, and reset button — fully intact.

---

# Legacy build log (May 2026, original single-page notes — historical)

### Original build — May 6, 2026

### Stack
| Package | Purpose |
|---------|---------|
| `next@16` | Web framework with App Router |
| `next-auth@5 beta` | Google OAuth (requests Sheets + Drive scopes) |
| `googleapis` | Google Sheets API v4 + Drive API v3 |
| `tailwindcss@4` | Styling |
| `lucide-react` | Icons |
| `recharts` | Charts (pie, bar) |
| `@radix-ui/*` | UI primitives (tabs, dialog, select, etc.) |

### How to run
```bash
cp .env.local.example .env.local   # fill in Google OAuth credentials
npm run dev                         # → http://localhost:3000
```

### Routes & Pages

| Route | Type | Description |
|-------|------|-------------|
| `/` | page | Login/landing with Google sign-in |
| `/dashboard` | page | Net worth, charts, spending alerts, budget+goal progress, upcoming bills |
| `/accounts` | page | Add/edit/delete checking, savings, credit cards, investments |
| `/paychecks` | page | Log paychecks with auto tax calc → deposits to checking account |
| `/transactions` | page | All transactions with search, type filter, category filter, account dropdown |
| `/savings` | page | Savings accounts with deposit/withdraw + full history + goal progress |
| `/bills` | page | Recurring bills: add, mark paid (auto-advance date), pause |
| `/planning` | page | Combined Budgets + Goals tabs with shared summary |
| `/budgets` | redirect | Redirects to /planning |
| `/settings` | page | Tax rates (flat %), 401k%, HSA, pay periods |
| `/api/settings` | GET/PUT | Read/write settings sheet |
| `/api/paychecks` | GET/POST/DELETE | Paycheck CRUD |
| `/api/transactions` | GET/POST/DELETE | Transaction CRUD |
| `/api/accounts` | GET/POST/DELETE | Account CRUD |
| `/api/bills` | GET/POST/DELETE | Bills CRUD |
| `/api/budgets` | GET/POST/DELETE | Budgets CRUD |
| `/api/goals` | GET/POST/DELETE | Goals CRUD |

### Google Sheets Structure (8 tabs)

`Settings`, `Accounts`, `Transactions`, `Paychecks`, `Budgets`, `Bills`, `Goals`, `NetWorthHistory`

### Data Models

### TaxSettings
- **Simplified flat-rate** (no bracket tables)
- `federalRate`, `stateRate`, `cityRate` (all flat %)
- `k401Pct`, `hsaAnnual`, `iraAnnual`
- `ficaSsRate`, `ficaSsWageBase`, `ficaMedicareRate`
- `filingStatus`, `payPeriodsPerYear`

### Transaction
- `id`, `date`, `description`, `amount`, `type` (income|expense|transfer), `category`, `account`, `toAccount`
- **No `notes` field** (removed for simplicity — use description)

### Account types: `checking | savings | credit | investment | loan`

### Expense Categories (simplified)
`Food`, `Grocery`, `Entertainment`, `Bills`, `Shopping`, `Transportation`, `Health`, `Transfer`, `Other`

### Income Categories
`Paycheck`, `Freelance`, `Investment`, `Transfer`, `Other Income`

### Key Features & Rules

### Paycheck Flow
1. Log paycheck → auto tax breakdown (federal, state, city, FICA, 401k, HSA)
2. Net pay auto-creates income transaction in selected checking account
3. Checking account balance auto-updates

### Tax Calculation (simplified)
- Flat % rates: federal, state, city — no bracket tables
- FICA: SS (6.2%, wage base capped) + Medicare (1.45%)
- Settings page has 3 rate inputs + FICA section

### Accounts
- Multiple accounts: checking (primary), savings, credit cards, investments
- Net worth = assets − credit/loan balances
- Credit card "balance" = amount owed (shown as negative)

### Savings
- Dedicated savings page shows all savings accounts
- Deposit/Withdraw buttons → creates transaction + updates account balance
- Full transaction history filtered to savings accounts
- Goal progress bars (from Goals sheet)

### Bills
- Recurring bills with frequency: weekly/biweekly/monthly/quarterly/yearly
- Mark as paid → auto-advances nextDue date
- Pause/resume toggle
- Dashboard shows bills due in next 14 days

### Budgets
- Per-category monthly budgets
- Progress bars with color coding (green/yellow/red)
- Dashboard shows all budgets inline
- Unbudgeted categories with spending are surfaced

### Dashboard Charts
- Spending by category (donut pie chart, recharts)
- Income vs Spending past 6 months (bar chart, recharts)
- Budget progress bars
- Savings rate % shown in welcome line

### Removed Features
- **Tax calculator page** (`/tax`) — removed; paychecks auto-calculate
- **Ohio state tax brackets** — replaced with single flat state rate %
- **Notes field on transactions** — removed; description is sufficient
- **Free-text account input** — replaced with account dropdown (from added accounts)

### Finance Advisor Additions (May 6, 2026 update)
- Savings rate percentage shown on dashboard
- Budget vs actual tracking with visual bars
- Transfer transaction type (between accounts)
- Credit card balance tracking (owed amount)
- Bill mark-as-paid auto-advances due date
- Unbudgeted category spending alerts in budget page

### Planning Page (Goals + Budgets combined)
- Two columns side by side (stacked on mobile): Budgets on the left, Goals on the right
- Each section has its own inline Add button in the section header
- No tab navigation — both sections are always visible simultaneously
- Goals have optional `linkedAccountId` — if linked, balance from account is used as progress
- Goals show monthly savings needed to hit target by deadline
- Budgets show unbudgeted categories that have spending (with quick "Set limit" link)

### Transactions — Smart Transfer
- Account field is always a dropdown bound to your actual accounts (shows balance)
- Transfer type: auto-updates both fromAccount and toAccount balances on save
- Credit card payoff: paying to a credit/loan account reduces what you owe
- Transfer preview shows balance-after in modal

### Dashboard Alerts
- Red banner: any category over 100% budget
- Yellow banner: any category 80–99% budget
- Goals summary widget (top 3 goals with progress bars) — always visible; shows empty state with link to /planning when no goals exist

### Dashboard Quick Add
- "Quick Add" button (⚡ icon) in the dashboard header
- Client component: `app/(app)/dashboard/QuickAddTransaction.tsx`
- Modal with type toggle (Expense/Income), amount + date, description, category, account
- POSTs to `/api/transactions` then reloads the page

### UI Overhaul (May 6, 2026 update)
- **Soft Light Theme:** Replaced the dark navy background with a soft, premium light gray (`bg-slate-50`) across all pages.
- **High-Contrast Typography:** Updated text colors to `text-slate-900` for primary text and `text-slate-500` for secondary text to ensure readability and an eye-safe experience.
- **Premium Components:** All cards, inputs, and modals now use clean white backgrounds (`bg-white`), soft borders (`border-slate-100`), and subtle shadows (`shadow-sm`) for a high-end "$10000 web page" feel.
- **"Zero State" Data Handling:** All pages correctly display `$0.00` or `0` when no data is present, utilizing clean empty states with helpful prompts to add data.
- **Mobile-First Design:** Implemented a Floating Action Button (FAB) for `QuickAddTransaction` on mobile, bottom-sheet style modals, and increased touch target sizes for inputs and buttons.
- **Animations:** Integrated `framer-motion` for smooth active state indicators in the sidebar, modal transitions, and chart entry animations.

---

### Net Worth Trend Chart (May 6, 2026)

### New files / changes
- `types/index.ts` — added `NetWorthSnapshot` interface (`id`, `date` YYYY-MM-DD, `month` YYYY-MM, `netWorth`)
- `lib/sheets.ts` — added `getNetWorthHistory`, `appendNetWorthSnapshot`, `ensureNetWorthHistorySheet` (lazy-creates the sheet if missing)
- `app/api/net-worth-history/route.ts` — GET (list history) + POST (append snapshot)
- `app/(app)/dashboard/DashboardCharts.tsx` — added `NetWorthTrendChart` (recharts `AreaChart`); exports `NetWorthPoint` type; imports `AreaChart`, `Area`, `ReferenceLine`
- `app/(app)/dashboard/page.tsx` — fetches history in parallel with other data, fire-and-forgets a snapshot write once per calendar month (deduped by `YYYY-MM` key), passes `netWorthPoints` to `NetWorthTrendChart`
- `lib/auth.ts` — new spreadsheet creation now includes `NetWorthHistory` tab with header row

### Behavior
- First dashboard visit each month → one new row appended to `NetWorthHistory` sheet (no duplicate writes)
- Existing users: `ensureNetWorthHistorySheet` auto-creates the tab on first access (lazy init)
- Chart shows `AreaChart` line with green fill (trend up) or red fill (trend down)
- Delta badge shows change since oldest snapshot
- Shows "not enough data" empty state until 2+ months of data exist

### Credit Card Negative Balance / Credit (May 6, 2026)
- Credit/loan accounts can now have negative balances (bank owes you — refund, reward redemption after payoff)
- Input `min="0"` removed for credit/loan; label updated to "Balance Owed ($) — enter negative if bank owes you"
- Display: negative credit balance shows green `+$X` with "credit (bank owes you)" label instead of red "-$X owed"
- Total Debt on accounts page only counts positive balances (actual debt); negative credit balances are excluded
- Net worth math already correct: `-(-50) = +50` so credit balance naturally boosts net worth

### Savings Negative Balance (May 6, 2026)
- Savings accounts can go negative (no withdrawal guard by design)
- Net worth calculation already correctly handles negative savings: `sum + balance` means -$100 savings reduces net worth by $100
- Dashboard "Total Savings" stat card: color switches to rose/red when negative
- Savings page "Total Saved" card: color switches to rose/red when negative
- Savings page per-account balance: switches to `text-rose-600` when negative

### Documentation (May 6, 2026)
- `README.md` — rewritten with full feature list, tech stack table, quick start, Vercel deploy section, and Google Sheets structure overview
- `SETUP.md` — rewritten as a complete step-by-step guide covering:
  - Google Cloud Console setup (APIs, OAuth consent screen, credentials)
  - Local dev environment variables
  - Vercel deployment (GitHub push → Vercel import → 4 env vars → redirect URI update)
  - Troubleshooting section
  - Summary table of what needs manual setup vs. what is auto-created
- Key note: Google Sheet and all 8 tabs are auto-created on first login — no manual column creation needed
- 4 env vars required for Vercel: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `AUTH_SECRET`, `AUTH_URL`

### Icon Fix (May 6, 2026)
- Root cause: `<img src="/icon.svg">` doesn't render SVG filters/gradients reliably; metadata `icons` override doesn't work with App Router file convention
- Fix 1: Copied `public/icon.svg` → `app/icon.svg` — Next.js App Router automatically serves any `icon.svg` in app/ as the browser tab favicon (no metadata needed)
- Fix 2: Created `components/LogoMark.tsx` — inline SVG component with camelCase React props (`stopColor`, `strokeOpacity`, etc.) so gradients + glow filters render correctly in all browsers
- Fix 3: Replaced both `<img>` usages in `Sidebar.tsx` with `<LogoMark>` component
- Removed manual `metadata.icons` from `app/layout.tsx` (redundant with file convention)

### NovaFi Icon Design (May 6, 2026)
- Designed a custom premium SVG icon: `/public/icon.svg`
- Mark: upward chevron (two thick white arms with rounded caps) + 4-pointed star sparkle (✦) at the peak with a layered radial glow
- Background: deep indigo-to-violet gradient (#3730A3 → #4F46E5 → #6D28D9) with a celestial radial highlight behind the star
- Wired into `app/layout.tsx` metadata (`icons.icon`, `icons.apple`, `icons.shortcut`) for favicon + PWA
- `Sidebar.tsx`: replaced `<Sparkles>` icon with `<img src="/icon.svg">` in both desktop sidebar and mobile header; removed unused `Sparkles` import

### QuickAdd + Modal — Mobile Fix (May 6, 2026)
- Root cause: bottom sheet was flush with screen bottom, hidden behind the fixed mobile nav bar; Cancel/Save were unreachable
- `Modal.tsx`:
  - z-index raised to `z-[200]` (above nav's `z-50`)
  - Container uses `pb-[4.5rem] sm:pb-0` — lifts the sheet above the ~4rem mobile nav bar
  - Body scroll lock (`document.body.style.overflow`) prevents background scroll while open
  - `max-h-[80dvh]` on mobile keeps the panel compact
  - Header is a fixed `shrink-0` strip; body is `overflow-y-auto flex-1`
- `QuickAddTransaction.tsx`:
  - Action buttons moved into a **sticky footer** (`sticky bottom-0 bg-white border-t`) pinned to the visible bottom of the sheet regardless of content length
  - Form always uses `grid-cols-2` for Date+Description and Category+Account — keeps the form compact and avoids needing to scroll
  - Amount stays as the prominent `$` hero field with `inputMode="decimal"`

### QuickAdd Transaction — Mobile Modal (May 6, 2026)
- `Modal.tsx`: split into sticky header + scrollable body (`overflow-y-auto`, `max-h-[92dvh]`) so form is never clipped behind the soft keyboard
- `QuickAddTransaction.tsx`:
  - Amount input is now a full-width hero field with `$` prefix, `text-2xl` weight, and `inputMode="decimal"` for the numeric keypad
  - Removed `autoFocus` — prevents keyboard firing before the bottom sheet finishes sliding up
  - All two-column grids changed to `grid-cols-1 sm:grid-cols-2` — single column on phones, two columns on tablet/desktop
  - Date + Description now share a row on sm+; Category + Account share a row on sm+

### Bills Edit (May 6, 2026)
- Added edit (pencil) button to each bill row (both active and paused sections)
- Clicking pencil opens the Add/Edit modal pre-filled with that bill's data
- `editingId` state distinguishes add vs edit mode
- Modal title changes to "Edit Bill"; save button reads "Save Changes"
- `handleSave` reuses existing POST `/api/bills` (upsert by ID) — no API changes needed
- `isActive` is preserved when editing; new bills default to `isActive: true`

### Account Balance Auto-Sync (May 6, 2026)
- `app/api/transactions/route.ts` POST now reads accounts after saving the transaction and updates the relevant account balance(s):
  - **Expense** → subtracts amount from `account`
  - **Income** → adds amount to `account`
  - **Transfer** → subtracts from `account`, adds to `toAccount`; credit/loan payoff reduces balance owed (`Math.max(0, balance - amount)`)
- Removed duplicate client-side balance updates from `app/(app)/transactions/page.tsx` (was only doing transfers) and `app/(app)/savings/page.tsx` and `app/(app)/paychecks/page.tsx` — all now rely on the single server-side handler

### RocketMoney UX Overhaul (May 6, 2026)

### New Files
- `components/CategoryIcon.tsx` — `CATEGORY_ICONS` map (category → Lucide icon + color tokens) + `CategoryIconBadge` client component; used on transactions page and dashboard recent feed
- `app/api/badges/route.ts` — GET returns `{ overdueBills: number, overBudget: number }` for sidebar badge dots; fetches bills + budgets + transactions server-side, non-blocking

### Modified Files

**`lib/sheets.ts`**
- Added `updateTransaction(accessToken, spreadsheetId, tx)` — deletes old row by ID, re-appends with new data (used by PUT endpoint)

**`app/api/transactions/route.ts`**
- Added `PUT` handler: receives `{ original: Transaction, updated: Transaction }`, reverses original balance effects, applies new balance effects, then calls `updateTransaction`. Preserves the core formula: every balance change is calculated server-side

**`components/Sidebar.tsx`**
- Added `useBadges()` hook — fetches `/api/badges` once on mount, returns `{ overdueBills, overBudget }`
- `NavBadge` component renders a small red/amber count pill next to Bills and Planning nav items
- Both desktop sidebar and mobile bottom nav show badges with matching color coding (red = overdue, amber = over-budget)

**`app/(app)/dashboard/DashboardCharts.tsx`**
- Added `HealthBanner` component — full-width status card showing: on-track/warning/danger status, savings rate pill, over-budget count, net cash flow + safe-to-spend subtitle, days-left progress bar
- Updated `BudgetBars` — added `daysLeft` and `daysElapsed` props; shows "X left · Yd" per category and "~$X overshoot" projection when daily spend pace will exceed budget
- Updated `GoalsSummary` — shows monthly amount needed to hit deadline target

**`app/(app)/dashboard/page.tsx`**
- Added previous month calculations (`prevMonthIncome`, `prevMonthSpending`, `prevNetWorth`)
- Added `daysInMonth`, `daysElapsed`, `daysLeft`, `totalAssets`, `totalDebt`, `billsThisMonth`, `safeToSpend`, `overBudgetCount`
- MoM delta percentages computed (`spendingDelta`, `incomeDelta`, `netWorthDelta`)
- Stats grid now shows delta badge per card (up/down arrow + %) with direction-aware coloring
- Replaced "Total Savings" stat card with "Safe to Spend" (income − spent − bills due this month)
- Replaced "Last Paycheck" stat card with "Month Income"
- Added Assets / Liabilities / Savings 3-col strip below stats
- `HealthBanner` renders above stats; `SpendingAlerts` removed from dashboard (integrated into HealthBanner)
- Recent transactions now use `CategoryIconBadge` instead of generic arrow icons
- Passes `daysLeft` / `daysElapsed` to `BudgetBars`

**`app/(app)/bills/page.tsx`**
- Added `BillsTimeline` component — horizontal scrollable strip of all days in the current month; days with bills show rose dots + bill name legend below; auto-scrolls to today on mount
- Added overdue banner at top when any active bill is past due
- Summary card color-codes based on overdue count vs upcoming count

**`app/(app)/planning/page.tsx`**
- Added `daysInMonth`, `daysElapsed`, `daysLeft` calculations
- Per budget: shows "X left · Yd" below progress bar; projected end-of-month overshoot warning; "On pace" green indicator when within budget
- Per goal: shows on-track/behind/done status badge (compared to progress % vs time elapsed); monthly amount needed displayed

**`app/(app)/transactions/page.tsx`**
- Uses `CategoryIconBadge` in place of generic income/expense arrows — each transaction shows a category-specific colored icon
- Added `editTarget` state and `openEdit(tx)` function
- Edit button (pencil icon) appears on hover per transaction row
- Modal now has dual add/edit mode: title + save button text change; on save calls PUT (edit) or POST (add)
- Edit correctly reverses and re-applies balance effects via the PUT endpoint

**`app/globals.css`**
- Added `pt-safe` utility for top safe area
- Added `overscroll-behavior: none` on `html` to prevent iOS bounce layout jank
- Added `tap-highlight-none` and `scroll-smooth-ios` utilities

### Google Sheets Quota Fix — May 6, 2026

**Problem:** Google Sheets API returning 429 "Quota exceeded" on `getAccounts` because the app was firing 7+ individual read requests per page load plus 3 more from the `/api/badges` sidebar hook on every navigation, hitting the 300 reads/minute/user quota.

**Solution — batchGet (primary fix):**
- Added `batchGetDashboardData()` to `lib/sheets.ts`: reads Paychecks, Transactions, Accounts, Bills, Budgets, Goals in **1** batchGet API call instead of 6 separate ones. NetWorthHistory fetched separately (may not exist, needs creation fallback).
- Added `batchGetBadgesData()` to `lib/sheets.ts`: reads Bills, Budgets, Transactions in **1** batchGet instead of 3 separate calls.
- `app/(app)/dashboard/page.tsx`: replaced 7-call `Promise.all` with `batchGetDashboardData` + `getNetWorthHistory` — **7 reads → 2 reads** per dashboard load.
- `app/api/badges/route.ts`: replaced 3-call `Promise.all` with `batchGetBadgesData` — **3 reads → 1 read** per badge fetch.

**Solution — session-storage cache (secondary fix):**
- `components/Sidebar.tsx` `useBadges` hook: added 2-minute TTL cache in `sessionStorage`. Badge data is now served from cache for all page navigations within the same session; only fetches Sheets once every 2 minutes — eliminates the repeated Sheets hit on every route change.

**Net result:** Dashboard page: 7 → 2 Sheets reads. Badge fetches: 3 → 1 and only once per 2 min per session. Overall quota usage reduced ~80% under normal navigation patterns.

### UX Polish + Features — May 6, 2026 (second pass)

### New files
- `lib/toast.tsx` — `ToastProvider` (context) + `useToast()` hook; uses `@radix-ui/react-toast`; shows success/error/info toasts above mobile nav (`bottom-[5.5rem]`); TTL 3.5 s; close button
- `lib/cache.ts` — In-process TTL Map cache for API routes; `getCache / setCache / invalidateCache(prefix)` — prevents repeated Sheets reads on client navigations
- `components/ui/Skeleton.tsx` — `Skeleton`, `AccountsSkeleton`, `TransactionsSkeleton`, `BillsSkeleton`, `PlanningSkeleton` — animated gray placeholder layouts matching each page's real layout
- `hooks/usePullToRefresh.ts` — Touch-based pull-to-refresh; 72 px threshold; returns `{ pullY, refreshing }`; fires async `onRefresh` callback; noop on desktop
- `public/manifest.json` — PWA manifest (standalone display, portrait, indigo theme, svg icon)

### Modified files

**`components/SessionProvider.tsx`** — wraps children with `<ToastProvider>` so `useToast()` is available everywhere

**`app/layout.tsx`** — added `manifest`, `appleWebApp`, `mobile-web-app-capable` to metadata; added `<meta name="theme-color">` and `<link rel="apple-touch-icon">` for PWA install prompt

**API routes (all 5)** — `GET` handlers now check/set in-process cache (30 s TTL, key = `"entity:spreadsheetId"`); mutations (`POST`/`PUT`/`DELETE`) call `invalidateCache` so next GET is always fresh:
- `app/api/accounts/route.ts`
- `app/api/transactions/route.ts` — also invalidates `accounts` cache (balance sync)
- `app/api/bills/route.ts`
- `app/api/budgets/route.ts`
- `app/api/goals/route.ts`

**`app/(app)/accounts/page.tsx`** — optimistic updates (add/edit/delete reflect instantly); skeleton loader; error state with retry button; pull-to-refresh indicator; `useToast` toasts on all mutations

**`app/(app)/transactions/page.tsx`** — same as above; background `load()` after save to sync account balances without blocking UI; no more `await load()` in happy path

**`app/(app)/bills/page.tsx`** — same as above; now also fetches `/api/paychecks`; added `CashflowCalendar` component (full monthly grid showing paycheck days in green + bill due days in rose with dot indicators, running totals, quick legend)

**`app/(app)/planning/page.tsx`** — optimistic budget/goal saves/deletes; skeleton + error state; pull-to-refresh; toasts

### Behaviour summary
- **Optimistic UI**: save/delete reflects immediately in state; API call runs in background; on failure state rolls back and error toast fires
- **Toasts**: green for success, red for error, dark for info; auto-dismiss at 3.5 s; positioned above mobile nav
- **Skeleton loaders**: replace spinner across all 4 data pages — perceived load time drops significantly
- **Pull-to-refresh**: 72 px swipe-down on mobile triggers `load()`; visual indicator shows pull progress and "Release to refresh" / "Refreshing…" state
- **PWA**: users can now "Add to Home Screen" on iOS/Android for native-like app experience
- **Cashflow Calendar**: bills page now shows a month-grid calendar with paycheck income days (green dots) and bill due days (rose dots); net cashflow summary ("+$X in / -$Y out") shown in header
- **Server cache**: 6 API routes serve from a 30 s in-process Map cache (paychecks added); mutations invalidate immediately — eliminates ~80% of Sheets reads during typical navigation

### Code cleanup & chart fix — May 6, 2026
- **Recharts width(-1) warning fixed**: added `useChartReady()` hook in `DashboardCharts.tsx` that uses `useEffect` to defer all `ResponsiveContainer` renders until after first browser paint; each chart shows an `animate-pulse` skeleton while waiting
- **Dead code removed**: `SpendingAlerts` export deleted from `DashboardCharts.tsx` (functionality already merged into `HealthBanner`); `TrendingDown` unused icon import removed
- **Unused imports cleaned**: `CardHeader`/`CardTitle` removed from `planning/page.tsx` import
- **Dead API route deleted**: `app/api/net-worth-history/route.ts` — never called from client code (dashboard uses server-side `appendNetWorthSnapshot` directly)
- **Paychecks cache added**: `app/api/paychecks/route.ts` now uses `lib/cache.ts` with 30 s TTL; POST/DELETE invalidate `paychecks:` and `accounts:` keys

### Budget Edit (May 6, 2026)
- Added edit (pencil) button to each budget card in the planning page, matching the same pattern as goals
- Clicking pencil opens the "Edit Budget" modal pre-filled with the budget's existing category, amount, and period
- `editBudget` state (`Budget | null`) distinguishes add vs edit mode
- Modal title changes to "Edit Budget"; save button reads "Save Changes"
- Category select is disabled when editing (category is the identity key, not meant to change)
- `saveBudget` uses `editBudget?.id` when in edit mode to preserve the existing row's ID
- The "This replaces existing budget" warning is suppressed in edit mode
- `openAddBudget` function resets `editBudget` to `null` and opens a fresh form
- Toast shows "Budget updated" vs "Budget saved" based on mode
- No API changes needed — existing POST `/api/budgets` (upsert by ID) handles both add and edit

### Modal Mobile Enhancements (May 6, 2026)

### `components/ui/Modal.tsx`
- **Swipe-to-dismiss**: Added `useDragControls` from framer-motion; drag handle strip (`sm:hidden`) is the only trigger — `dragListener={false}` on the panel prevents accidental drags from the scrollable body; close fires when `offset.y > 100` or `velocity.y > 500`
- **Safe-area insets**: Bottom padding uses `calc(4.5rem + env(safe-area-inset-bottom, 0px))` via inline style — lifts the sheet above both the mobile nav bar AND the iPhone home indicator on notched devices
- **Expanded max-height**: `max-h-[80dvh]` → `max-h-[88dvh]` on mobile so taller forms (Goals, Paychecks) don't cut off content
- **Drag handle**: Slightly taller touch target (`pb-2`) and `touch-none select-none` to prevent text selection during drag

### All modal forms — sticky action footers
- Moved Cancel + Save/primary action buttons out of the scrollable form body and into a `sticky bottom-0` footer strip (`bg-white border-t border-slate-100`) so they're always reachable without scrolling
- Affected pages: `accounts/page.tsx`, `bills/page.tsx`, `planning/page.tsx` (both budget and goal modals), `paychecks/page.tsx`, `savings/page.tsx`
- Form content divs gained `pb-4` so the last field isn't flush against the sticky footer

### Single-column grids on mobile
- All `grid-cols-2` inside modal forms changed to `grid-cols-1 sm:grid-cols-2` so fields stack vertically on phones and sit side-by-side on tablets/desktop
- Affected: `QuickAddTransaction.tsx` (Date+Desc, Category+Account rows), `transactions/page.tsx` (same rows), `bills/page.tsx` (Amount+Frequency row), `planning/page.tsx` (Period+Limit row)

---

### UI/Performance Optimization Pass — May 6, 2026

### Performance fixes
- `globals.css`: Removed `background-attachment: fixed` from body — it forces constant GPU repaints on mobile WebKit during scroll. Background gradient still applies normally.
- `globals.css`: Added `touch-action: manipulation` to `body` — eliminates the browser's 300 ms tap-delay on mobile touch devices.
- `app/layout.tsx`: Added `display: 'swap'` to `Inter` font config — shows fallback font immediately while Inter loads instead of invisible text (FOIT).
- `QuickAddTransaction.tsx`: Replaced `window.location.reload()` with `router.refresh()` from `next/navigation` — avoids a full page/JS reload after adding a transaction; only re-fetches RSC data.
- `components/ui/Modal.tsx`: Added `style={{ willChange: 'transform' }}` to the animated sheet panel — promotes it to its own compositor layer for GPU-accelerated slide animation.
- Framer Motion spring animations in `Sidebar.tsx` and `Modal.tsx`: Reduced spring `duration` from `0.6` → `0.35` and stiffness/bounce tuned for snappier feel.

### CSS transition specificity
Replaced `transition-all duration-300` (watches every CSS property, expensive) with property-specific transitions throughout:
- `Button.tsx`: `transition-[color,background-color,border-color,box-shadow,transform] duration-150`
- `Card.tsx`: `transition-[box-shadow,border-color] duration-200`
- `Input.tsx`, `Select.tsx`: `transition-[border-color,background-color,box-shadow] duration-150`
- `Sidebar.tsx` nav links: `transition-colors duration-150`

### DOM simplification
- `Card.tsx`: Removed the `<div className="absolute inset-0 … opacity-0 group-hover:opacity-100">` gradient overlay — it was invisible/unnoticeable and added an extra DOM node + style recalc on every hover. Also removed the unnecessary `<div className="relative z-10">` wrapper; children render directly.

### Mobile tap UX
- Added `tap-highlight-none` (`-webkit-tap-highlight-color: transparent`) to all sidebar nav links, mobile nav links, modal drag handle, and sign-out buttons — removes the grey flash on tap that feels laggy.
- Added `select-none` to nav and button elements to prevent text selection on long-press.
- Mobile nav items now have `min-h-[52px]` and `justify-center` ensuring a ≥44 px touch target (Apple HIG minimum).
- Mobile header sign-out button padding increased to `p-2.5` and gets `hover:bg-rose-50` for visible feedback.

### Login page
- Replaced emoji feature bullets (📊 🔒 ⚡ 🎯) with properly styled Lucide icon badges (`TrendingUp`, `Shield`, `Zap`, `Target`) — consistent rendering across all platforms.

### RocketMoney Feature Expansion (May 6, 2026)

### New Files
- `hooks/useCategories.ts` — `useCategories()` hook; fetches `/api/categories` once, caches in sessionStorage (5 min TTL); returns `expenseCategories` + `incomeCategories` including custom ones
- `app/api/categories/route.ts` — GET returns combined EXPENSE_CATEGORIES + custom; PUT saves custom categories to Settings sheet; 30 s in-process cache
- `app/(app)/reports/page.tsx` — New annual report page at `/reports`

### Modified Files

**`types/index.ts`** — Added `customExpenseCategories: string[]` + `customIncomeCategories: string[]` to `TaxSettings`

**`lib/sheets.ts`** — `getSettings`/`saveSettings` read/write `custom_expense_categories` + `custom_income_categories` (pipe-separated)

**`lib/utils.ts`** — `DEFAULT_TAX_SETTINGS` includes empty custom category arrays

**`app/(app)/dashboard/DashboardCharts.tsx`**
- `BudgetData` type: added `prevMonthSpent?: number`
- `BudgetBars`: added `showMoM` prop for per-category MoM delta display
- Added `HealthScoreData` type, `EmergencyFundWidget` component, `FinancialHealthScore` component (conic-gradient circular gauge, letter grade, 4-factor breakdown)

**`app/(app)/dashboard/page.tsx`**
- Computes emergency fund (liquid savings / avg 3-month expenses), health score (0-100 composite), prevMonthCategorySpend map
- Assets strip: 4-col grid, added "Emergency" cell
- Added EmergencyFundWidget + FinancialHealthScore row
- BudgetBars now receives showMoM + prevMonthSpent per category

**`app/(app)/planning/page.tsx`** — useCategories hook; MoM delta per budget card; custom categories in dropdown

**`app/(app)/transactions/page.tsx`** — CSV export button, merchant grouping toggle (list vs by-merchant view), recurring templates (localStorage)

**`app/(app)/bills/page.tsx`** — Subscription auto-detection (detectSubscriptions), SubscriptionTracker component; useCategories for bill category dropdown

**`app/(app)/settings/page.tsx`** — Custom Categories card: add/remove custom expense and income categories, saved to Settings sheet

**`app/(app)/dashboard/QuickAddTransaction.tsx`** — useCategories hook replaces hardcoded lists

**`components/Sidebar.tsx`** — Added Reports nav item (FileText icon, `/reports`)

### Reports Page (`/reports`)
- Year selector, 4 summary stat cards, highlights (best/worst month)
- Monthly cash flow BarChart, category spending bars, top merchants list, monthly breakdown table

### Category Delete / Hide (May 6, 2026)

### Problem
Default categories (EXPENSE_CATEGORIES / INCOME_CATEGORIES) had no delete option — only custom ones did.

### Solution
- `types/index.ts` — Added `hiddenExpenseCategories: string[]` and `hiddenIncomeCategories: string[]` to `TaxSettings`
- `lib/utils.ts` — DEFAULT_TAX_SETTINGS includes empty arrays for both hidden fields
- `lib/sheets.ts` — `getSettings` reads `hidden_expense_categories` / `hidden_income_categories` (pipe-separated); `saveSettings` writes them
- `app/api/categories/route.ts` — filters hidden categories out of both expense and income lists before returning to client
- `app/(app)/settings/page.tsx`:
  - Default category pills now show an X button on hover (opacity-0 → group-hover:opacity-100)
  - Clicking X calls `hideExpCat`/`hideIncCat` → adds to `hiddenExpenseCategories`/`hiddenIncomeCategories`
  - Hidden categories shown in a rose "Hidden — click to restore" strip; clicking restores them
  - Custom categories still have always-visible X to fully delete them

### UX
- Default categories: X appears on hover; removing hides from dropdowns but can be restored
- Custom categories: X always visible; removing deletes permanently (from the custom list)
- Changes only take effect after clicking Save (like all other settings)

### Performance — Dashboard & API Cache Fix (May 6, 2026)

### Root Cause
Dashboard server component called `batchGetDashboardData` + `getNetWorthHistory` directly, **bypassing the in-process cache entirely**. Every navigation to `/dashboard` fired 2 cold Google Sheets API calls (~2–3 s each). Also: `badges` API route had no cache at all (fired a batchGet on every sidebar render).

### Fixes
- **`app/(app)/dashboard/page.tsx`**: Wraps both `batchGetDashboardData` and `getNetWorthHistory` calls with `getCache`/`setCache` from `lib/cache.ts` (45 s TTL). Dashboard now returns instantly on repeat visits within 45 s.
- **`app/api/badges/route.ts`**: Added in-process cache (60 s TTL) for badge counts — no more batchGet on every navigation.
- **All API route mutations** (`transactions`, `accounts`, `bills`, `budgets`, `goals`, `paychecks`) now call `invalidateCache('dashboard:${spreadsheetId}')` and `invalidateCache('badges:${spreadsheetId}')` so the dashboard cache is busted immediately after any write.
- **API route cache TTL** bumped 30 s → 60 s across all GET routes.

### Net Effect
| Scenario | Before | After |
|----------|--------|-------|
| First dashboard load | 4–6 s (2 Sheets calls) | 4–6 s (cold, unavoidable) |
| Return to dashboard within 45 s | 4–6 s (no cache) | <100 ms (cache hit) |
| Client page (transactions, bills…) | 1–3 s per load | <100 ms if within 60 s |
| Sidebar badge fetch | 1–2 s every navigation | <100 ms (cache hit, 60 s TTL) |

### Loading Skeletons for All Routes (May 6, 2026)

### Problem
Clicking sidebar nav links caused a 5-second freeze with no feedback — Next.js App Router shows old page while new page fetches.

### Solution — `loading.tsx` convention
Added `loading.tsx` in every route directory under `app/(app)/`. Next.js shows these instantly on navigation while the page component loads/renders:
- `app/(app)/dashboard/loading.tsx` → `DashboardSkeleton`
- `app/(app)/transactions/loading.tsx` → `TransactionsSkeleton`
- `app/(app)/bills/loading.tsx` → `BillsSkeleton`
- `app/(app)/planning/loading.tsx` → `PlanningSkeleton`
- `app/(app)/accounts/loading.tsx` → `AccountsSkeleton`
- `app/(app)/settings/loading.tsx` → `SettingsSkeleton`
- `app/(app)/reports/loading.tsx` → `ReportsSkeleton`
- `app/(app)/paychecks/loading.tsx` → `PaychecksSkeleton`
- `app/(app)/savings/loading.tsx` → `SavingsSkeleton`

### New skeleton components added to `components/ui/Skeleton.tsx`
- `DashboardSkeleton` — header, health banner, stats grid, assets strip, charts row, budget+goals row
- `SettingsSkeleton` — header with buttons, 4 card placeholders
- `ReportsSkeleton` — header, stats, bar chart, two chart cards
- `PaychecksSkeleton` — header, 3 stat cards, 5 row skeletons
- `SavingsSkeleton` — header, 3 stat cards, 4 account card skeletons

### Mobile Nav — "More" Sheet (May 6, 2026)

### Problem
Mobile bottom nav only showed 5 items (Dashboard, Accounts, Transactions, Bills, Planning). Reports and Settings were unreachable from mobile.

### Solution
Redesigned `MobileNav` in `components/Sidebar.tsx`:
- **4 primary tabs**: Home, Spending, Bills, Planning (always visible in bottom bar)
- **"More" button** (5th slot): toggles a spring-animated slide-up sheet
- **Sheet contents** (5 icons in a row): Accounts, Savings, Paychecks, Reports, Settings
- **Sheet footer**: Sign Out button
- Sheet closes automatically on navigation (`useEffect` on `path`) or outside tap
- Backdrop (`bg-black/30 + backdrop-blur-sm`) dims the page while sheet is open
- "More" button icon flips to ✕ when sheet is open
- "More" button shows indigo active state when current route is any of the sheet items

### Transaction Fixes — May 7, 2026

### Hover effects removed from edit/delete buttons
- **Files:** `app/(app)/transactions/page.tsx`
- List view: removed `group`, `opacity-0 group-hover:opacity-100` from button container — buttons always visible
- Both views: removed `hover:text-indigo-600 hover:bg-indigo-50` / `hover:text-rose-600 hover:bg-rose-50` from buttons
- Merchant view edit button also stripped of hover color classes
- **Why:** Mobile devices cannot hover; buttons were invisible/inaccessible on touch screens

### DELETE transaction now reverses account balances
- **File:** `app/api/transactions/route.ts`
- DELETE handler now fetches the transaction + accounts before deleting
- Reverses balance: expense → refunds account, income → deducts from account, transfer → unwinds both sides (debt payoff reversal included)
- Also added missing `invalidateCache('accounts:...')` to DELETE (was missing before)
- **Why:** Previously, deleting a transaction permanently left account balances wrong

### FitText + Drag Reorder — May 7, 2026

### FitText auto-shrinking numbers
- Created `components/ui/FitText.tsx` — `ResizeObserver`-based `<span>` that shrinks `font-size` in 0.5px steps until `scrollWidth <= clientWidth`; prevents number wrap on mobile
- Props: `children` (string), `maxSize` (default 28px), `minSize` (default 12px), `className` (color/weight only)
- Applied to: dashboard main stats (line ~292) and summary row (lines ~309–321), accounts summary (lines ~162–170), savings account cards (lines ~147, 152)

### Drag-to-reorder budgets & goals (planning page) — May 7, 2026
- Added `position?: number` to `Budget` and `Goal` types in `types/index.ts`
- `lib/sheets.ts`: `getBudgets` reads col E (position), sorts by position, falls back to row index for legacy rows; `upsertBudget` writes position = max+1 to col E; added `reorderBudgets()` batchUpdate col E
- Same pattern for goals: col H; `reorderGoals()` added
- `deleteBudget` updated to use `'E'` (was `'D'`); `deleteGoal` updated to use `'H'` (was `'G'`)
- Added `PATCH` handler to `/api/budgets` and `/api/goals` — accepts `[{id, position}]` array
- `planning/page.tsx`: extracted `BudgetItem` and `GoalItem` as `Reorder.Item` sub-components with `GripVertical` drag handle (`dragListener={false}` + `useDragControls`); 600ms debounce before PATCH call
- Animation: replaced `motion.div` wrappers + `motion.div` progress bars with static CSS `transition-all` (simpler inside Reorder.Item)

### Nav order in Settings — May 7, 2026
- `settings/page.tsx`: added `NAV_ITEMS` array + `NavReorderRow` component using `Reorder.Group/Item`; `navOrder` state loaded from `localStorage` on mount; saved to `localStorage` key `novafi_nav_order` on Save click
- `components/Sidebar.tsx`: added `getSortedNav()` reads `novafi_nav_order` from localStorage, sorts `NAV` accordingly; `useEffect` in `Sidebar` component applies the sort on mount (avoids SSR mismatch)

### Mobile nav reorder + removeChild fix — May 7, 2026
- Fixed `Uncaught NotFoundError: removeChild` crash: wrapped every conditional `<motion.div layoutId="mobile-nav-active">` in `<AnimatePresence>` so Framer Motion handles DOM lifecycle properly
- Replaced hardcoded `MOBILE_NAV_PRIMARY` / `MOBILE_NAV_MORE` with `ALL_MOBILE_NAV` (all 9 items) and dynamic `primaryNav = navOrder.slice(0,4)` / `moreNav = navOrder.slice(4)`
- Order stored in localStorage key `novafi_mobile_nav_order`; `getMobileNavOrder()` loads + merges on mount
- "Customize" button in More sheet opens a new slide-up sheet with numbered list of all 9 items, ↑/↓ buttons per item, a visual divider at position 4 ("More" section separator), and a "Reset to Default" button
- Backdrop shows during both sheets (sheetOpen || customizeOpen); outside-tap logic handles both refs

### Savings Page Fixes — May 7, 2026

### Savings goals now sync linked account balance
- **File:** `app/(app)/savings/page.tsx`
- Goal cards now check `g.linkedAccountId` first; if set, uses that account's live `balance` as the "saved" amount and for the progress % — falls back to `g.currentAmount` if no linked account
- Matches the existing pattern in `planning/page.tsx` and `dashboard/page.tsx` (those were already correct)
- **Why:** Savings page always read `g.currentAmount` (which stays 0 by default), so linked-account goals always showed 0% progress

### Transfer transactions in savings history
- **File:** `app/(app)/savings/page.tsx`
- Added `ArrowRightLeft` (indigo) icon for transfer-type transactions; deposit (green) and withdrawal (red) icons unchanged
- Direction detection: if savings account is the `toAccount` → treated as incoming (+green); if it's the `account` → outgoing (-red)
- Subtitle for transfers shows `FromAccount → ToAccount · Date`
- Description falls back to `"Transfer"` when `tx.description` is empty (fixes rows where the transaction ID was stored as the description)
- **Why:** Transfers always rendered as red withdrawals regardless of direction; some old rows had the generated ID stored as description

### Auto-refresh hook — `hooks/useAutoRefresh.ts`
- **New file:** `hooks/useAutoRefresh.ts` — shared hook; calls `load()` on `visibilitychange` (tab becomes active) and every 30 s via `setInterval`
- **Applied to:** `savings/page.tsx`, `accounts/page.tsx`, `transactions/page.tsx`
- Dashboard is a server component — not applicable
- **Why:** Changes made on one page (e.g. transactions) were not reflected on other pages until a manual refresh; stale data could show for up to 60 s

### Credit Card Expense Formula Fix — May 8, 2026

### Problem
Expense transactions on credit/loan accounts were reducing the owed balance instead of increasing it. The code applied `balance - amount` for all account types, which is correct for checking/savings (draw down funds) but wrong for credit/loan (spending increases what you owe).

### Root cause
`app/api/transactions/route.ts` — three handlers (POST, PUT, DELETE) treated all account types identically for expense transactions.

### Fix
Added `isDebt = account.type === 'credit' || account.type === 'loan'` check in all four expense-related balance mutations:
- **POST create expense**: `isDebt ? balance + amount : balance - amount`
- **PUT reverse original expense**: `isDebt ? balance - amount : balance + amount`
- **PUT apply new expense**: `isDebt ? balance + amount : balance - amount`
- **DELETE reverse expense**: `isDebt ? balance - amount : balance + amount`

Transfer (payoff) logic was already correct — only expense handling was wrong.

### Liquid Net Worth Toggle — May 7, 2026

### Problem
Two large loan accounts made the dashboard net worth headline permanently negative, which was psychologically misleading. Safe to spend was already loan-independent (no change needed there).

### Solution
- `types/index.ts` — Added `excludeLoansFromNetWorth: boolean` to `TaxSettings`
- `lib/utils.ts` — Added `excludeLoansFromNetWorth: false` to `DEFAULT_TAX_SETTINGS`
- `lib/sheets.ts` — `getSettings` parses `exclude_loans_from_networth` key; `saveSettings` serializes it
- `app/(app)/settings/page.tsx` — Added "Dashboard Preferences" card (first card) with a toggle: "Show Liquid Net Worth"
- `app/(app)/dashboard/page.tsx` — Fetches settings via `getSettings` (cached 45s); computes both `traditionalNetWorth` (assets − credit − loans) and `liquidNetWorth` (assets − credit only); uses the appropriate one based on `excludeLoansFromNetWorth`; card title becomes "Liquid Net Worth" when on; annotation "Loans excl. · see Liabilities" shown when toggle is on and loan debt > 0

### Key formulas
- Traditional: `sum + (credit|loan ? -balance : balance)`
- Liquid: `sum + (credit ? -balance : loan ? 0 : balance)`

### Gratuity (Non-Taxable Income) in Paycheck Flow — May 7, 2026

### Problem
No way to log tips/gratuity income that is non-taxable. User wanted it integrated into the paycheck form, not as a separate flow.

### Solution
- `types/index.ts` — Added `gratuityAmount: number` to `PaycheckEntry`
- `lib/sheets.ts`:
  - `getPaychecks` range updated `J1000` → `K1000`
  - `rowToPaycheck` parses `r[10]` as `gratuityAmount` (defaults 0 for old rows)
  - `addPaycheck` writes `gratuityAmount` to column K
  - `deletePaycheck` last column updated `'J'` → `'K'`
  - `batchGetDashboardData` range updated `J1000` → `K1000`; inline mapper adds `gratuityAmount: Number(r[10] ?? 0)`
- `app/api/paychecks/route.ts` — No changes needed; body passes through as `PaycheckEntry`
- `app/(app)/paychecks/page.tsx`:
  - `EMPTY_FORM` — added `gratuityAmount: ''`
  - `handleSave` — reads gratuity, includes in `PaycheckEntry`, adds it to income transaction amount (`netPaycheck + gratuity`)
  - YTD summary changed from 3-card (`grid-cols-1 md:grid-cols-3`) to 4-card (`grid-cols-2 md:grid-cols-4`); added YTD Gratuity (sky-600)
  - Modal form — added "Gratuity (optional, non-taxable)" input below gross amount; label on gross updated to "Gross Amount (taxable)"
  - Preview breakdown — when gratuity > 0: shows "Net Paycheck", "+ Gratuity (non-taxable)", "= Total Take-Home"; without gratuity: unchanged "Net Take-Home" line
  - Paycheck list rows — shows "Gratuity" column when `gratuityAmount > 0`; label changes from "Net" → "Total"; value shows `netAmount + gratuityAmount`

### Formula
`incomeTransaction.amount = netPaycheck + gratuityAmount`
Tax calculated only on `grossAmount` (taxable); gratuity bypasses `calcPaycheckTax` entirely.

### Fix: Vercel prod crash — "'get' on proxy: property 'spreadsheets' is read-only" (May 29, 2026)

### Symptom
After deploying to Vercel, every Sheets-backed request threw:
```
TypeError: 'get' on proxy: property 'spreadsheets' is a read-only and
non-configurable data property on the proxy target but the proxy did not
return its actual value (expected '#<b>' but got '#<b>')
```
Never reproduced in local dev — only in the minified production build.

### Root cause
`withRetryProxy` in `lib/retry.ts` wrapped the googleapis Sheets client with
`new Proxy(client, …)`. The `get` trap returns a *new* wrapper proxy for each
nested resource (e.g. `spreadsheets`). JS enforces a Proxy invariant: when a
property on the target is **non-configurable + non-writable**, the `get` trap
MUST return the exact original value. In the minified prod build, googleapis
exposes `spreadsheets` as a frozen data prop, so returning the wrapper violated
the invariant and threw. Local dev builds don't freeze the prop, so it passed.

### Solution
- `lib/retry.ts` — `withRetryProxy` now proxies a **fresh empty object** (`{}`)
  instead of `client`, reading real values from `client` via closure. The
  invariant only constrains the trap relative to the *target's* own frozen
  props; an empty target has none, so wrappers can be returned freely. `this`
  binding preserved via `fn.apply(client, args)`. Added a `has` trap delegating
  to `Reflect.has(client, …)` for correctness. Retry policy (429/network always;
  5xx only for idempotent reads get/batchGet) is unchanged.
- `lib/__tests__/retry.test.ts` — Added a `withRetryProxy` suite: nested call
  forwarding, the frozen-property regression case (defines `spreadsheets` as
  non-configurable/non-writable and asserts no throw), 429 retry on nested
  methods, and the read-vs-write 5xx policy. 290 tests pass; typecheck clean.

### Potential Future Enhancements
| Priority | Task |
|----------|------|
| High | Credit card payoff calculator (months to payoff at X/month) |
| Medium | Split transactions across multiple categories |
| Done | Emergency fund tracker — shipped May 6, 2026 |
| Done | Financial Health Score (composite 0-100) — shipped May 6, 2026 |
| Done | Per-category MoM spending trends — shipped May 6, 2026 |
| Done | Subscription auto-detection — shipped May 6, 2026 |
| Done | Merchant grouping view — shipped May 6, 2026 |
| Done | Recurring transaction templates — shipped May 6, 2026 |
| Done | Custom categories — shipped May 6, 2026 |
| Done | Export data to CSV — shipped May 6, 2026 |
| Done | Annual report page — shipped May 6, 2026 |
| Done | Account balance auto-sync — shipped May 6, 2026 |
| Done | Net worth trend chart — shipped May 6, 2026 |
| Low | Annual tax summary / W-2 estimator |
