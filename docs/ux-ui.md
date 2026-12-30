# Inventory UI - UX/UI Specification

**Target users:** Warehouse managers, stock keepers, tenant admins at Urban Loft Cafe
**Device:** Desktop-first (responsive down to tablet)
**Design system:** Shadcn UI + Tailwind CSS (Codevertex theme)

---

## User Roles (MVP)

| Role | Access |
|------|--------|
| Platform Admin | All tenants, all features, system configuration |
| Tenant Admin | Own tenant: full stock visibility, adjustments, reports |
| Stock Keeper | Own tenant: view stock, make adjustments |
| Viewer | Own tenant: read-only stock visibility |

---

## Page Specifications

### 1. Dashboard (`/[tenant]/dashboard`)

**Purpose:** At-a-glance operational overview of stock health.

**Layout:**
- **Top row:** 4 summary cards
  - Total active items (count)
  - Low stock items (count, red if > 0)
  - Out of stock items (count)
  - Total stock value (KES)
- **Main area:** Stock overview table (top 20 items by lowest availability ratio)
- **Sidebar widget:** Recent stock movements (last 10)

**Data source:** `POST /availability` with all active SKUs.

**Refresh:** Auto-refresh every 60 seconds via TanStack Query.

---

### 2. Stock List (`/[tenant]/stock`)

**Purpose:** Full inventory browser with search, filter, and sort.

**Table columns:**

| Column | Source | Sortable | Filterable |
|--------|--------|----------|------------|
| SKU | `sku` | Yes | Text search |
| Name | `name` (from item metadata) | Yes | Text search |
| Category | `category` | Yes | Dropdown filter |
| On Hand | `on_hand` | Yes | Range filter |
| Available | `available` | Yes | Range filter |
| Reserved | `reserved` | Yes | -- |
| Status | Derived | Yes | Dropdown: In Stock, Low, Out of Stock |
| Unit | `unit_of_measure` | -- | -- |

**Status logic:**
- **In Stock:** `available > low_stock_threshold` (default: 10% of initial on_hand)
- **Low Stock:** `0 < available <= low_stock_threshold`
- **Out of Stock:** `available == 0`

**Actions per row:**
- Click row: navigate to item detail
- Quick adjust button (P1): opens inline adjustment form

**Pagination:** 25 items per page, server-side if item count exceeds 100.

---

### 3. Item Detail (`/[tenant]/stock/[sku]`)

**Purpose:** Deep view into a single item's stock position.

**Sections:**

1. **Header:** Item name, SKU, category, unit of measure, active status
2. **Stock summary card:** On hand / Available / Reserved with visual bar
3. **Warehouse breakdown:** Table showing per-warehouse balances (MVP: single row for MAIN)
4. **Recent activity:** Timeline of recent reservations and consumptions for this item
5. **Adjustment history** (P1): List of manual adjustments with reason codes

**Actions:**
- Adjust stock button (P1): opens adjustment form pre-filled with this item
- Back to stock list

---

### 4. Stock Adjustment Form (`/[tenant]/adjustments/new`) -- P1

**Purpose:** Record manual stock corrections.

**Form fields:**

| Field | Type | Required | Notes |
|-------|------|----------|-------|
| Item | Searchable select | Yes | Typeahead by SKU or name |
| Quantity | Number input | Yes | Positive or negative delta |
| Reason | Dropdown | Yes | Waste, Damage, Recount, Transfer, Other |
| Notes | Textarea | No | Free text for context |

**Validation:**
- Item must exist and be active
- Quantity must not result in negative on_hand
- Reason is required

**On submit:** Call `POST /adjustments` and show success/error toast.

---

## Navigation Structure

```
Sidebar:
├── Dashboard
├── Stock
│   ├── All Items
│   └── Low Stock (filtered view)
├── Adjustments (P1)
│   └── New Adjustment
└── Settings (P2)
    ├── Thresholds
    └── Users
```

---

## Visual Design Guidelines

### Color Palette

- **Primary:** Codevertex brand blue
- **Success / In Stock:** Green (`emerald-500`)
- **Warning / Low Stock:** Amber (`amber-500`)
- **Danger / Out of Stock:** Red (`red-500`)
- **Neutral:** Slate tones for text and borders

### Typography

- **Headings:** Inter, semi-bold
- **Body:** Inter, regular
- **Monospace (SKUs, numbers):** JetBrains Mono

### Component Patterns

- **Cards:** Rounded corners, subtle shadow, white background (dark mode: slate-900)
- **Tables:** Striped rows, sticky header, horizontal scroll on mobile
- **Badges:** Pill-shaped with status color, small text
- **Forms:** Stacked layout, clear labels, inline validation errors
- **Toasts:** Bottom-right position, auto-dismiss after 5 seconds

### Responsive Breakpoints

| Breakpoint | Layout |
|------------|--------|
| >= 1280px (xl) | Full sidebar + content |
| >= 768px (md) | Collapsed sidebar (icons only) + content |
| < 768px (sm) | Hidden sidebar, hamburger menu, stacked cards |

---

## Loading & Empty States

- **Loading:** Skeleton placeholders matching content shape (Shadcn Skeleton component)
- **Empty table:** Illustration + "No items found" message + action button
- **Error:** Red alert banner with retry button
- **No data for filter:** "No items match your filters" with clear-filters button

---

## Accessibility

- All interactive elements keyboard-navigable
- ARIA labels on icon-only buttons
- Color is never the sole indicator (badges include text labels)
- Focus rings on all focusable elements

---

## Batch 2 Revisions (2026-05-27)

### Pattern: Side Sheet Drawer
All detail views now open as a right-side `Sheet` (`src/components/ui/sheet.tsx`) rather than navigating to a new page. The Sheet slides in from the right with `animate-in slide-in-from-right`, closes on Escape or backdrop click, and scrolls internally.

### Stock Levels (`/[tenant]/stock`)
- Row click or `SlidersHorizontal` button opens `StockDrawer` (Sheet):
  - Stats grid: Available / Reserved / Reorder At
  - Toggleable inline adjustment form (Add/Remove type, item search, qty, warehouse, reason)
  - Recent adjustments list for this item (last 5)
- Alert banners at top for out-of-stock and low-stock counts

### Stock Adjustments (`/[tenant]/adjustments`)
- **Revamped:** Landing page is now the adjustments history table (previously on tab 2)
- `+ New Adjustment` button opens a centered modal form (previously tab 1)
- Both pages (stock and adjustments) share the same adjustment form logic

### Stock Transfers (`/[tenant]/transfers`)
- Modal expanded to `max-w-3xl`
- Item search dropdown uses `fixedDropdown` prop to escape `overflow:hidden` modal boundaries
- Available qty shown below each item row to inform transfer quantities

### Lots & Batches (`/[tenant]/lots`)
- Supplier Reference field replaced with searchable `SupplierRefCombobox` (searches `/inventory/suppliers`)
- Helper texts added to: Lot Number, Cost Per Unit, Expiry Date, Manufacture Date

### Units (`/[tenant]/units`)
- Eye icon button (per row) opens `UnitDrawer` (Sheet):
  - Abbreviation and type label (Weight/Volume/Count/Length/Area/Other)
  - List of items using this unit (fetched via `?unit_id=`)
- Type column now shows human-readable label; item count from backend `item_count` field

### Categories (`/[tenant]/categories`)
- Create/Edit modal has "Parent Category" select dropdown (prevents circular refs)
- Table shows "Parent" column (root categories show "Root")
- Categories sorted hierarchically: roots first, children nested below with `└─` prefix

### Catalog / Items (`/[tenant]/catalog`)
- Category filter pills are now dynamic (from `useCategories()`) instead of hardcoded
- Filter passes `category_id` to backend for server-side filtering
- Minimum contrast ratio: 4.5:1

### Purchase Orders and Goods Receipts under approval (2026-11-11)

- The purchase order drawer reads `open_receipt` from the order detail. While a goods receipt waits for approval it shows the badge "Awaiting receipt approval · GRN" and hides Mark Received, Amend, Send and Cancel Order.
- When the open receipt is already approved but not posted, the receive button reads "Post approved receipt GRN" and posts that receipt (no new receipt is created).
- A 409 `APPROVAL_REQUIRED` / `APPROVAL_PENDING` from Mark Received is shown as an information toast ("recorded and sent for approval"), not an error, and the drawer refetches.
- Amend shows only for a draft, or a sent order with nothing received and no open receipt. When the server answers `returned_to_draft`, a warning toast explains the order must be sent again.
- The goods receipt drawer has "Cancel receipt" for drafts. Rules and API: inventory-api `docs/procurement-approvals.md`.

### Requisitions: issue and order (2026-12-28)

- An approved requisition has the buttons **Issue** (catalogue goods only, needs `purchases.change`) and **Order** (needs `purchases.add`). Both open `components/inventory/RequisitionFulfilDialog.tsx`, which lists every line with its state: issued, ordered or still open.
- **Issue** asks for the warehouse. When some lines are short the dialog stays open and says next to each line what is available, so the rest can come from another warehouse or be ordered. Lines that already left stock are never taken twice.
- **Order** asks for the supplier and the warehouse to deliver to, and orders the lines that are still open. A service requisition asks for neither and records a service delivery.
- The new requisition form picks the project from a list (`useProjectOptions`, inventory-api `GET /inventory/lookups/projects`); closed projects are left out. Without the projects app the list is empty and the form works as before.
- The wording and the rule for which buttons show are in `lib/requisition-fulfilment.ts` with a node test. Rules and API: inventory-api `docs/requisitions.md`.

### Modifiers: kinds of choices (2026-12-30)

- Every modifier group has a **kind**: cooking style, accompaniment, choice, extra or leave out. The form (`ModifierGroupFields`) shows a line of help for each kind. When none is chosen, the kind is read from the name and the page says so.
- The modifiers page and the catalog show the kind as a badge next to the group, so "Dry fry" and "Chips" are no longer mixed up.
- An option linked to an ingredient kept in g or ml asks for the amount and the unit. Without them one choice takes a whole stock unit.
- **Add Modifier Group** (`ModifierGroupDialog`) starts from a ready-made group, such as Cooking style, or from a copy of another group, and adds it to many dishes at once. Dishes that already have a group of that name are skipped.
- **Names and docket words** (`ModifierSetupDialog`) renames the kinds and the words printed in front of the options ("With: Chips"). A company that changes nothing keeps following the platform default.
- A required group always asks for at least one option.
- The form logic is in `src/lib/modifier-draft.ts`. Rules for stock: inventory-api `docs/recipes.md`. Open work: inventory-api `docs/sprints/sprint-menu-choices.md`.

### Approver signatures (2026-12-14)

Every user has one saved signature, kept by auth-api and shared by every Codevertex app. I use the shared components from `@bengo-hub/shared-ui-lib/signature` (v0.1.166) through one module, `components/approvals/approval-signature.tsx`. inventory-api keeps a fixed copy of the approver's signature on each approval and prints it on the purchase order, requisition, purchase return and stock count PDFs.

- **Approvals inbox:** the approve panel shows the signature field. With a saved signature it says that one is attached; without one the approver draws or uploads it, and it is saved to their account ("Save to my account for next time", ticked by default) just before the approval is sent. Approved steps that carry a signature show "Signed".
- **Single Approve buttons** (requisitions, purchase returns including Send out, stock count Approve and post variances, asset transfer Approve, asset disposal Complete): with a saved signature the action runs straight away and the button's tooltip says the signature is attached. Without one a small "Sign this approval" dialog asks once, then approves.
- **Never blocking:** approving without a signature is allowed and prints a blank line. A failed save shows a warning and the approval still goes ahead. If the signature lookup fails the action runs as before.
- **Asked once:** `ApproverSignaturePrompt` in the app shell asks users who hold `approvals.change`, `approvals.manage` or `stock_count.approve` for a signature when they have none. "Not now" hides it until the next session.
- **Settings > My signature:** view, replace or delete the saved signature. Deleting removes it from the account in every app; approvals already made keep the copy they were signed with.
- **PIN desks:** a terminal session holds no auth-api token, so none of this shows there.
