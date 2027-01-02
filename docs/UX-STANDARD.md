# NOS UX Standard (all pages, all future work)

Owner-approved rules (Nov 2026). Every new or corrected page must follow them. Related: `CHART-STANDARD.md`
(chart motion), `MOBILE-STANDARD.md` (phone + PWA). Full requirement notes: the "NOS ERP — UX & Merchandising
Requirements" document.

## One design (Dec 2026)
- Everything a page needs is in `components/ui` and `components/Shell`; a page never brings its own colours, buttons, tabs, filters or table.
  | Part | Where |
  |---|---|
  | Colours, sizes, spacing, KPI card, buttons, badges, filters | `components/ui/tokens.css` (`--nos-*`, `--side-*`, `--ctl`, `--fs-*`) |
  | Menu, top bar, page tabs, Ctrl+K search | `lib/navigation.ts` (the only list of pages) and `components/shell/` |
  | Table with column filters, groups, views, Excel | `DataGrid` |
  | Filter above a page | `FilterSelect` (`PickList` for a period or year), a drop-in for `<select>` |
  | Text box with the values of a list | `Choice`, lists in `lib/lists.ts` (Settings > Lists) |
  | Views inside a page | `Tabs` |
  | Side panel, fields, messages | `SidePanel`, `Field`, `Alert`, `useToast` |
  | Chart colours and movement | `components/fx`, `CHART-STANDARD.md` |
  | Boards, in the page and on a TV | `components/tv`, `--tv-*` in `components/trims/tv-board.css` |
- Colour means state only: blue required or plan, amber in between, green done, red balance or late. Blue is also the one action colour, unless the user chose another theme: always `--nos-accent` for what can be pressed and `--nos-required` for the state.
- No gradients, no coloured bar on one side of a box, no emoji. Icons come from `lucide-react`.
- A new page: add it to `lib/navigation.ts`; menu, tabs, title, search and start page follow from there.
- The sign-in page (`app/login`) is the one page with a look of its own: the owner's brief of 25 Dec 2026 asks for gradients, glass and movement there. The logo and the building photo are never redrawn or recoloured.
- NFL Live (`/nfl-live`) is a separate software, repository `nfl_live`. The ERP shows its published site in a frame; correct it there, never copy it here. Inside the ERP it has no menu, header, Day/Night or Logout of its own; its menu is one strip under the ERP's header.
- Every API error is `{ statusCode, error, message, details? }` with a sentence the user can read (`apps/api/src/errors.ts`).

## Header & navigation
- One compact header on every page: "Northern Fashions Ltd. › Section" on one small line, then the page name (no other descriptive line), job search, user, Day/Night. TV screens show the same line. Code: `components/PagePath.tsx`.
  The header and the module sub-menu scroll away; they are not frozen.
- One hamburger menu only (in the header). The sidebar has no menu button of its own.
- Dashboard pages: the page's section buttons stay frozen while scrolling, highlight left→right with the current
  section, and jump to a section on click (Job 360 pattern). Data-only dashboards are one long page.
- A separate tab row only where the kind of work differs or there is data entry.
- No duplicate buttons doing the same job (e.g. a sub-menu and the same buttons again inside the page).
- **One strip of pages per section, never a second row of tabs that says the same.** Screens of one page stand in `lib/navigation.ts` as `?view=…` (sample: Dyeing). The buttons of the page stand at the right end of that strip (`PageActions`). The open page is scrolled into sight; a shade at the edge says that there are more.
- Side menu: the overview and the group of the open page are unfolded, the other groups fold open with one click. The side menu and the header use the same (short) name.
- A page with a second menu on the left uses `components/shell/SubMenu.tsx`: an arrow folds it, the ☰ in the header folds the main menu, each apart from the other. While it is folded, and on a phone, the same choice is a drop-down above the page.
- No teaching text, no Bengali text and no demo / prototype text on working screens. An urgent alert is one line
  plus one button.
- **No explaining text** (owner, 27 Dec 2026): no paragraph, note or help line that explains a rule, a source or a formula, on a page, under a title, a chart or a table, or in a settings page. The names of the page, column and figure say what it is. Kept: column names, units, errors, a warning the user must act on, the line of an empty list, the question before something is replaced or deleted, and texts on prints. Where a figure would mislead without its meaning, `Info` (`components/ui/Info.tsx`) holds one short sentence behind a small icon.

## Tables
- **The page is the only thing that scrolls up and down.** One movement goes past the cards to the table; from there the
  header row rests under the top bar, the totals and the sideways scrollbar rest at the bottom of the screen, and only
  the rows move. Never give a table a height or a vertical scroll of its own: the wheel then sticks between two scrolls.
  `DataGrid` does this for lists, `PageSheet` for entry sheets. Nothing long stands under a long table.
- Every cell and header is **centred**, words and numbers alike. Only a heading across the whole table stands at its left. Papers keep the factory's own form.
- **The order of a page**, the same in every section: the figures (dashboard), the one-click buttons, the filters, the list. Write the filters once in `FilterRow`, above the tabs; the row goes down to the list by itself. On a board or a plan it stays above. The Trims Store keeps its own order.
- **The table comes first.** People work in the table: above it stand one row of filters and one line with at most four figures (`Figures`, given to `DataGrid` as `top`), no row of cards. Dashboards and TV boards are pages of their own.
- A table that follows a factory report has **every column of the report, in its order**. Columns with a common heading get `band` ("Dyeing" over "Send date"); "Go to" jumps to a band, the Columns menu hides a whole one. Zero is left blank. From 30 columns on only the columns in sight are drawn. Paper holds as many columns as fit: hide others in Columns before printing; Excel holds all of them.
- Every filter row with a shipment week also has the shipment **month** before it; a date column's own filter has a month list too.
- After them comes **T&A** (`components/planning/TaSelect.tsx`): T&A over, No T&A date, and the ten-day slots, each with its number of jobs. A new section page gives its own T&A step.
- Excel-style filter in every column header (values with tick boxes and counts, search, A→Z); values never overlap.
  Filters drive cards, charts and the table together; active filters show as chips.
- **Buyer once**: Buyer column first, then Job with the number alone (`displayJobNo`); without a buyer beside it `jobWithBuyer`. The grid takes a buyer off a job number by itself.
- **What stands above a list** (owner, 27 December 2026: not the same graph everywhere, and the page must not be full before the table begins).
  - On a 1366 x 768 screen at least four rows of the list are seen without scrolling. Above it: the cards, ONE row of low charts (`.sh-band`, at most about 120 px high), the buttons, the filters.
  - The form follows the figures (`components/ui/Shapes.tsx`, all fed with the bars of `lib/bars.ts`): `Columns` for something over time, `Steps` for the stages of the work, `NameTable` for a few figures of floors, buyers or departments, `Share` or `Ring` for the parts of one total, `LineMap` for all sewing lines at a glance. Never two of the same form beside each other, except two rings.
  - A chart that only repeats the list below it is left out, and so is one without data.
  - `BarList` is for one long ranking in a report, not for the top of a work page.
  - A one-click button that finds nothing is not shown; the tools of the table stand on the line of the filters where they fit.
- **Everything filters everything** (`useCross`, `components/ui/useCross.ts`). A click on a card, a bar, a one-click button or a filter in a heading narrows the cards, the charts and the table of the page; a second click takes it off.
  - A card is clickable when it counts lines of the table (`pick`: the key of a button; `card: true` for a question that needs no button of its own). A total or a rate is not clickable.
  - What was clicked keeps its other parts in sight, paler: a chart is added up without its own choice, the cards without the picked card.
  - What the filter line can choose (buyer, week, line …) is set there; anything else shows as a chip beside the table.
  - Two lists under one set of cards: the card opens the list it counts.
  - Columns are clicked through `ColumnChart`, `Chart` or `PickArea`, never through the click event of recharts: on a phone that gives the column of the tap before.
- **Figures stay fresh** (`useFresh(load)`): read again every two minutes, at once when another tab has saved something, and on coming back to the tab; never under an open side panel.
- Clicking a row opens a right-side edit panel (fields top to bottom in two columns; long values full width).
  Quantities/values change only after pressing Edit.
- As little left-right scrolling as possible, but table text never below 12px; Job and Style columns frozen on the
  left; the horizontal scrollbar always visible at the bottom of the screen; one scrollbar style everywhere,
  wide enough for the mouse: 18px for the page and the tables, 14px in panels (`app/globals.css`).

- **One-click buttons.** Above a list stand three to six buttons for what people look for most (Late, Fabric due, Ready for input), each with its count. One click filters, a second click takes it off, and the filters on the columns stay. The count is the number of rows the click shows. Give `quick` to `DataGrid`; the rules that several sections share are in `lib/quick.ts`. A button that would never hold more or less than the whole list is left out.

## Waiting

- From page to page nothing covers the screen: the frame of the page comes at once, a thin line under the clicked menu entry shows that it is on its way.
- Only the opening of the ERP (after the sign-in, or a first page that takes longer than half a second) shows `OpeningScene`: the logo and the thread that knits a shirt. It never adds time, it goes the moment the page has its figures, and it stands still for people who ask for less motion. The logo is never changed.

## Sewing Gantt
- One thin row a line (owner, 29 December 2026): 24 px, one text line with job and quantity. Everything else is in the pop-up on the bar and in the editor.
- One floor at a time, chosen above the board and remembered. All lines of the largest floor are seen at once on a 1366 x 768 screen; `Full screen` leaves only the board.
- Two jobs on the same days never make a line higher: the days carry a red mark. Colour of a bar is the state, never the buyer.
- Jobs without a line stay folded behind their button. `Approve all` and Excel take the floor on the screen.

## Keyboard
Everything works without the mouse on every page, also on every page still to be made (their rule of 26 Dec 2026, said again 28 and 30 Dec 2026). One listener does it: `components/shell/keyboard.ts`, in the frame of the whole site (`app/layout.tsx`). **A new form needs nothing for the arrows:** they find every box, drop-down, tick box, button, link, chip and row by where it stands on the screen.
- **Arrows** go to the next box or button right, left, down or up, inside an open panel or menu, or over the page; up from the top of a page goes on to the tabs and the header. Inside a text the left and right arrow first move the cursor. They never change a quantity or a chosen value. While reading a page the arrows roll it until the next button is near.
- **Date**: the arrows go to the next box; while it is being typed, right and left go through day, month and year. F4 or Space opens the calendar.
- **Enter** presses the main button of the entry: Save, Issue, Receive, Next. A held or second Enter does nothing. In a search it takes the first line found, and never saves or imports. Where there is nothing to save, Enter goes on to the next box, and ticks a tick box. Ctrl+Enter saves from anywhere in the entry, also from a button, and also prints where the page has such a button. On a button Enter presses that button.
- **Drop-down list**: Enter (or Space) opens it and never saves from there; the arrows go through the choices, Enter takes one, Esc closes it. Closed, the arrows go on to the next box and the value stays. The filter lists do the same.
- In a list, the down arrow goes from the search into the rows, right goes to the buttons and links of the row, Enter opens the row, and closing the panel goes back to it.
- **A panel** (`role="dialog" aria-modal="true"`) gets the cursor in its first box when it opens (not on a phone), Esc closes it, and the cursor goes back.
- A form with a submit button and a panel with its main button in the `<footer>` need nothing for Enter. Elsewhere mark the button with `data-enter="save"` (or `"print"`), and a small form inside a page or panel with `data-enter-area`. Never give a button that deletes, cancels or approves this mark, except where a reason has to be typed first and the button is closed without it: there Enter in the reason does it.
- A page may handle a key itself (`preventDefault`), only for a better order of its own sheet.
- **Checked by itself**: `scripts/check-ux-standard.mjs` stops the build when something can only be clicked with the mouse. The "Keyboard" check of a pull request (`scripts/check-keyboard.mjs`) opens every page and the panels behind its buttons, presses the four arrows on the boxes and buttons, and fails when a box cannot be left or reached. Dragging a card is always a second way: the same is done from its panel.

## Look
- Cards, charts, tables and buttons look the same on every page (sizes, borders, fonts).
- Day mode: light surfaces, dark text. Night mode: dark surfaces, light text — cards and tables turn dark too.
  Use the variables of `components/ui/tokens.css`, never a fixed colour, so both modes work without extra rules.
- One date format, `26-Dec-26` unless Settings says otherwise: always `fmtDate`, `fmtDay` (no year) or `fmtTime` from `lib/format.ts`. A shipment week is `weekName` from `lib/week.ts`. Numbers always with thousands commas and a unit (t, kg, pcs).

## Print
- Every print uses `components/print`: `PrintView` (paper choice, then the printer), `PrintSheet`, `PrintHead`. White paper and black text, also in night mode; company, document name, print date and last update on top; nothing else of the screen.
- **Every table prints** (owner, 31 Dec 2026): `DataGrid` and plain tables have a Print button beside Excel, on A4, A3, Legal or Letter, upright or across. The letters get smaller until every column fits; a grouped list can start each group on its own page. A page's own report builds a `PaperTable` and shows it with `TablePrint`. The printer button in the top bar prints the whole page.
- On paper a list has the rows, columns, order and filters of the screen, and the filters stand under the title.

## TV boards
- Full screen uses `components/tv`: `useTvFull` (one design size, scaled to any screen; Back and Escape leave it; `?full=1` opens it), `TvStage` and `TvHeadline`.
- A TV is about ten times slower than a PC. In full screen the board stands outside `.main`, because the `.main [class*=…]` styles make drawing slow. No endless animation except movement (`transform`).
- `TvBoard` with `dayKey` has a Day / Night button in full screen, remembered on that TV; `onFull` tells the board when full screen starts and ends.

## Charts
- Not cards-only: pick the chart for the data (time → trend line; compare items → column/bar; 2–5 parts → donut/pie;
  vs target → progress bar; day × line → heatmap). Only the important charts, compact, no lopsided empty space.
- Per section: first a list of possible charts, then a recommendation, then the owner chooses — then build.
- Hover is calm: only the hovered mark is highlighted; the other marks never dim or flash.
- No label or number overlaps anything (checked at 1366px, 1920px and phone width).
- Minimal chart text, short labels ("NFL"); if crowded, 2–3 small charts in one box.
- Colours: blue = required/load/plan, green = delivered/done, red = balance, amber = in-between state.
- Always show number of jobs and quantity with its unit.

## Drill-down popup charts
- Clicking any value opens a square bubble directly above it (below only when there is no room at the top of the
  page), in front of everything, closed by outside click / Esc / ×; a bottom sheet on phones.
- Inner chart chosen by the data (2–5 parts → donut, many → sorted bar, over time → trend, last step → job list);
  2–3 buttons to switch the breakdown (Factory / Buyer / Job); "Show these jobs in the table"; never a popup in a popup.

## Settings
- Company settings (admin, for everyone): master lists, rules & targets, users & access, default appearance.
- My settings (each user, only for themselves): text sizes per element, card/chart size, table density, Day/Night.
- Admin can lock or limit any appearance setting; colour rules and master lists are always locked.

## How work is verified
- Nothing is called fixed until the real hosting bundle is tested under Firebase rules (hosting emulator), on desktop
  and phone, in Day and Night mode.
- Find the root cause first; change only what was asked; show screenshots and get approval before pushing.

## Words on the screens

Factory and business words only, no everyday talk. **Pending:** waits for its turn or for the section before. **Delayed:** its date has passed. **On hold:** stopped by a decision. Not used: stuck, dead (say dead stock), give (say issue or assign), do now, make again, left out.

## No page full of one kind of chart (owner, 27 December 2026)
- Each figure gets the form that suits it: a number, a small doughnut for a share, bars for days or months, a strip for steps, a table for names with several figures. The same form is not repeated card after card.
- Names with several figures (buyers, merchandisers, sub-brands) are one table, not a bar chart for each figure.
- On a page people work in, the first rows of the table are visible without scrolling on a PC of 1366 x 768 (about 650 px of page in the browser).
