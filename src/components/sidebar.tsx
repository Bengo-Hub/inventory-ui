'use client';

import {
  ArrowRightLeft,
  BarChart3,
  BookOpen,
  Boxes,
  Calendar,
  ChefHat,
  ClipboardCheck,
  ClipboardList,
  Factory,
  FileQuestion,
  FileSignature,
  FileText,
  FolderTree,
  Gauge,
  LayoutDashboard,
  Layers,
  Package,
  PackagePlus,
  Bookmark,
  RotateCcw,
  Ruler,
  Settings,
  Shield,
  ShieldCheck,
  SquareStack,
  DollarSign,
  Tag,
  Truck,
  Users,
  Warehouse,
  TrendingUp,
  CalendarRange,
} from 'lucide-react';
import Link from 'next/link';
import { useParams, usePathname } from 'next/navigation';
import { useTheme } from 'next-themes';
import { TenantAppSidebar } from '@bengo-hub/shared-ui-lib/tenant';
import type { AppSidebarGroup, AppSidebarIcon, AppSidebarItem } from '@bengo-hub/shared-ui-lib/navigation';
import { useBranding } from '@/providers/branding-provider';
import { useAuthStore } from '@/store/auth';
import { isPlatformOwner as checkPlatformOwner } from '@/lib/auth/permissions';
import { useOutletStore } from '@/store/outlet';
import { useSubscription } from '@/hooks/use-subscription';
import { usePermissions } from '@/hooks/usePermissions';
import { nomenclatureFor } from '@/lib/use-case-nomenclature';
import { hasModule } from '@/lib/use-case-modules';
import { useRecipeScope } from '@/hooks/use-recipe-scope';
import { FeatureLock } from '@bengo-hub/shared-ui-lib/subscription';
import { useRecapNavBadge, useRecapSeason } from '@bengo-hub/shared-ui-lib/recap';

/** Element id of the sidebar, for the header menu button's aria-controls. */
export const SIDEBAR_ID = 'app-sidebar';

interface SidebarProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

interface NavItem {
  label: string;
  icon: React.ElementType;
  href: string;
  /** Module key used for use_case filtering. Omit to always show. */
  moduleKey?: string;
  /** Subscription feature code for this item — overrides MODULE_FEATURE[moduleKey] so
   *  items sharing a moduleKey (e.g. the report pages) can carry distinct plan gates. */
  feature?: string;
  /** True when the tenant's plan lacks this module's feature — shown with an upgrade
   *  badge but still navigable; the page renders the upgrade blocker. */
  locked?: boolean;
  /** Small chip after the label ("New" for the Year in Review in season). */
  badge?: string;
}

interface NavGroup {
  label: string;
  defaultCollapsed?: boolean;
  items: NavItem[];
}

// ── Use-case module gating ────────────────────────────────────────────────────
// USE_CASE_MODULES / UNIVERSAL_MODULES / hasModule now live in '@/lib/use-case-modules' so the
// Settings page can share the exact same gating (see that file for the full doc comment).

// Maps a sidebar module key to the subscription feature the backend enforces for it.
// Only modules whose endpoints are feature-gated server-side are listed, so the UI and
// API stay consistent (inventory-api route gates in internal/http/handlers). Modules
// without an entry are always shown (subject to use_case).
const MODULE_FEATURE: Record<string, string> = {
  stock: 'stock_tracking',
  adjustments: 'stock_tracking',
  stock_take: 'stock_take',
  transfers: 'stock_transfers',
  lots: 'lots_batches',
  purchase_orders: 'purchase_orders',
  rfqs: 'rfqs',
  requisitions: 'requisitions',
  contracts: 'procurement_contracts',
  production_batches: 'manufacturing',
  events: 'events_module',
  assets: 'fixed_assets',
  warranties: 'warranties',
};

// ── Sidebar ───────────────────────────────────────────────────────────────────

/**
 * The shared tenant sidebar (shared-ui-lib TenantAppSidebar): tenant logo, labelled foldable
 * groups, the "Signed in as" card with dark mode and Sign out. Items are filtered by the outlet
 * use case only; plan-locked items stay visible behind the shared FeatureLock chip.
 */
export function Sidebar({ open = false, onOpenChange }: SidebarProps) {
  const params = useParams();
  const pathname = usePathname();
  const orgSlug = params?.orgSlug as string;
  const { tenant } = useBranding();
  const { resolvedTheme, setTheme } = useTheme();
  const logout = useAuthStore((s) => s.logout);
  const user = useAuthStore((s) => s.user);
  const { outlet, clearOutlet } = useOutletStore();
  // Owner-only (Platform nav). Derived from the server profile, never the URL orgSlug.
  const isPlatformOwner = checkPlatformOwner(user);

  // Subscription-feature gating: hide nav items whose feature the current plan lacks.
  // Bypassed for platform/demo/service-charge tenants and while the plan is still loading,
  // so we never hide a feature the tenant actually has.
  const { hasFeature, isLoading: subLoading, isPlatformOwner: subPlatform, isDemo, isServiceCharge, info } = useSubscription();
  // Tenant admins/owners (and platform owners) get every in-scope module — they administer the
  // tenant, so subscription-feature gating must not hide navigation from them.
  const { isSuperuser } = usePermissions();
  function hasFeatureAccess(item: { moduleKey?: string; feature?: string }): boolean {
    const feature = item.feature ?? (item.moduleKey ? MODULE_FEATURE[item.moduleKey] : undefined);
    if (!feature) return true;
    if (isSuperuser) return true;
    if (subLoading || subPlatform || isDemo || isServiceCharge || !info?.planCode) return true;
    return hasFeature(feature);
  }

  async function handleLogout() {
    clearOutlet();
    await logout();
  }

  // ── Nav groups ────────────────────────────────────────────────────────────

  const useCase = outlet?.use_case;
  const recipeScope = useRecipeScope(orgSlug);
  // Year in Review: lifted into Overview with a "New" badge for the season, in Reports otherwise.
  const recapSeason = useRecapSeason();
  const recapBadge = useRecapNavBadge('inventory');
  const yearInReview: NavItem = { label: 'Year in Review', icon: CalendarRange, href: '/reports/year-in-review', badge: recapBadge };

  const allNavGroups: NavGroup[] = [
    {
      label: 'Overview',
      items: [
        { label: 'Dashboard', icon: LayoutDashboard, href: '', moduleKey: 'dashboard' },
        ...(recapSeason ? [yearInReview] : []),
      ],
    },
    {
      label: 'Catalog',
      items: [
        { label: 'Catalog', icon: Package, href: '/catalog', moduleKey: 'catalog' },
        { label: 'Categories', icon: Tag, href: '/categories', moduleKey: 'categories' },
        { label: 'Units', icon: Ruler, href: '/units', moduleKey: 'units' },
        // Manufacturing outlets get "Bill of Materials" under the Manufacturing group instead.
        // Retail's recipe/BOM access is the paid `manufacturing` feature (fractional/refill
        // pricing + in-house production, e.g. cupcakes) — same gate Production Batches already
        // uses, applied here via the item-level `feature` override so hospitality/quick_service/
        // warehouse keep their existing unconditional (no feature check) access untouched.
        // A pure retail tenant (no recipe use case, no recipes created) never sees Recipes / BOM.
        ...(useCase === 'manufacturing' || !recipeScope.usesRecipes ? [] : [{ label: 'Recipes / BOM', icon: ChefHat, href: '/recipes', moduleKey: 'recipes', ...(useCase === 'retail' ? { feature: 'manufacturing' } : {}) }]),
        // Data problems that break stock/costs (no BOM, unconvertible units, wrong cost per unit).
        // Without recipes the same page is "Stock Health": only the stock problems that apply to
        // any shop (items that keep running out).
        ...(recipeScope.usesRecipes
          ? [{ label: 'Recipe Health', icon: ShieldCheck, href: '/recipes/health', moduleKey: 'recipes' }]
          : recipeScope.stockHealth
            ? [{ label: 'Stock Health', icon: ShieldCheck, href: '/recipes/health', moduleKey: 'stock' }]
            : []),
        { label: 'Modifiers', icon: SquareStack, href: '/modifiers', moduleKey: 'modifiers' },
        { label: 'Bundles & Packages', icon: PackagePlus, href: '/bundles', moduleKey: 'bundles' },
      ],
    },
    {
      label: 'Events',
      items: [
        { label: 'Upcoming Events', icon: Calendar, href: '/events', moduleKey: 'events' },
        { label: 'Manage Events', icon: Calendar, href: '/events/manage', moduleKey: 'events' },
      ],
    },
    {
      label: 'Warehouse',
      items: [
        { label: 'Warehouses', icon: Warehouse, href: '/warehouses', moduleKey: 'warehouses' },
        { label: 'Stock Levels', icon: BookOpen, href: '/stock', moduleKey: 'stock' },
        { label: 'Reservations', icon: Bookmark, href: '/reservations', moduleKey: 'reservations' },
        { label: 'Adjustments', icon: ClipboardList, href: '/adjustments', moduleKey: 'adjustments' },
        { label: 'Stock Take', icon: ClipboardCheck, href: '/stock-take', moduleKey: 'stock_take' },
        { label: 'Transfers', icon: ArrowRightLeft, href: '/transfers', moduleKey: 'transfers' },
        { label: 'Lots & Batches', icon: Layers, href: '/lots', moduleKey: 'lots' },
      ],
    },
    {
      label: 'Procurement',
      defaultCollapsed: true,
      items: [
        { label: 'Requisitions', icon: ClipboardCheck, href: '/requisitions', moduleKey: 'requisitions' },
        { label: 'RFQs', icon: FileQuestion, href: '/rfqs', moduleKey: 'rfqs' },
        { label: 'Purchase Orders', icon: FileText, href: '/purchase-orders', moduleKey: 'purchase_orders' },
        { label: 'Goods Receipts', icon: ClipboardCheck, href: '/goods-receipts', moduleKey: 'purchase_orders' },
        { label: 'Returns', icon: RotateCcw, href: '/returns', moduleKey: 'returns' },
        { label: 'Contracts', icon: FileSignature, href: '/contracts', moduleKey: 'contracts' },
        { label: 'Suppliers', icon: Truck, href: '/suppliers', moduleKey: 'suppliers' },
        { label: 'Analytics', icon: BarChart3, href: '/purchase-orders/analytics', moduleKey: 'purchase_orders' },
      ],
    },
    {
      label: 'Reports',
      defaultCollapsed: true,
      items: [
        { label: 'Stock Valuation', icon: BarChart3, href: '/reports/stock-valuation', moduleKey: 'stock' },
        { label: 'Deadstock', icon: Boxes, href: '/reports/deadstock', moduleKey: 'stock' },
        { label: 'Fast Moving', icon: TrendingUp, href: '/reports/fast-moving', moduleKey: 'stock' },
        ...(recapSeason ? [] : [yearInReview]),
        { label: 'Reorder Suggestions', icon: PackagePlus, href: '/reports/reorder', moduleKey: 'stock' },
        // Add-on (platform-admin grant required): batch-age-driven clearance pricing, distinct
        // from Deadstock (sales-velocity based) — this is receiving-batch-age based.
        { label: 'Aging Stock', icon: Tag, href: '/aging-stock', moduleKey: 'stock', feature: 'batch_period_pricing' },
        // Renamed from "Ingredient Utilization" per the use-case PowerSuite specs (route unchanged).
        { label: 'Stock Reconciliation', icon: Gauge, href: '/reports/ingredient-utilization', moduleKey: 'stock', feature: 'report_stock_reconciliation' },
        // Recipe-cost reports: meaningless without recipes, so a pure retail tenant does not see them.
        ...(recipeScope.usesRecipes ? [
          { label: 'Food Cost Variance', icon: DollarSign, href: '/reports/food-cost', moduleKey: 'recipes', feature: 'report_food_cost_variance' },
          { label: 'Menu Engineering', icon: ChefHat, href: '/reports/menu-engineering', moduleKey: 'recipes', feature: 'report_menu_engineering' },
        ] : []),
      ],
    },
    {
      label: 'Manufacturing',
      defaultCollapsed: true,
      items: [
        // BOM lives here for manufacturing outlets (it's under Catalog elsewhere).
        ...(useCase === 'manufacturing' ? [{ label: 'Bill of Materials', icon: Factory, href: '/recipes', moduleKey: 'recipes' }] : []),
        { label: 'Production Batches', icon: Factory, href: '/production-batches', moduleKey: 'production_batches' },
      ],
    },
    {
      label: 'Assets',
      defaultCollapsed: true,
      items: [
        { label: 'Fixed Assets', icon: Boxes, href: '/assets', moduleKey: 'assets' },
        { label: 'Asset Categories', icon: FolderTree, href: '/asset-categories', moduleKey: 'assets' },
      ],
    },
    {
      label: 'After-Sales',
      defaultCollapsed: true,
      items: [
        // Warranty tracking for serialized items — retail use case only per the
        // use-case PowerSuite specs (tier 2+, `warranties` feature).
        { label: 'Warranties', icon: ShieldCheck, href: '/warranties', moduleKey: 'warranties' },
      ],
    },
    {
      label: 'Management',
      defaultCollapsed: true,
      items: [
        { label: 'Approvals', icon: ShieldCheck, href: '/approvals', moduleKey: 'approvals' },
        { label: 'Approval Rules', icon: Shield, href: '/approvals/rules', moduleKey: 'approvals' },
        { label: 'Pricing Profiles', icon: DollarSign, href: '/pricing-profiles', moduleKey: 'settings' },
        { label: 'Team & Roles', icon: Users, href: '/team', moduleKey: 'settings' },
        { label: 'Audit Log', icon: ShieldCheck, href: '/audit', moduleKey: 'settings' },
        { label: 'Settings', icon: Settings, href: '/settings', moduleKey: 'settings' },
      ],
    },
  ];

  // Filter groups/items by outlet use_case only. Subscription gating never HIDES an item —
  // items the plan doesn't include stay visible (marked `locked` with an upgrade badge) and
  // remain navigable; the destination page renders the upgrade blocker (SubscriptionGate).
  const navGroups = allNavGroups
    .map((group) => ({
      ...group,
      items: group.items
        .filter((item) => hasModule(item.moduleKey, useCase))
        .map((item) => ({ ...item, locked: !hasFeatureAccess(item) })),
    }))
    .filter((group) => group.items.length > 0);

  // ── Shared sidebar groups ─────────────────────────────────────────────────

  const toItem = (item: NavItem): AppSidebarItem => {
    const external = item.href.startsWith('http');
    // Locked (plan lacks the feature): the item stays visible with the shared tier badge and the
    // click opens the shared UpgradeDialog (see renderFeatureLock below).
    const feature = item.feature ?? (item.moduleKey ? MODULE_FEATURE[item.moduleKey] : undefined);
    return {
      key: item.href + item.label,
      href: external ? item.href : `/${orgSlug}${item.href}`,
      label: item.label,
      icon: item.icon as AppSidebarIcon,
      exact: item.href === '',
      badge: item.badge,
      feature: item.locked ? feature : undefined,
    };
  };

  const groups: AppSidebarGroup[] = navGroups.map((group) => ({
    key: group.label,
    label: group.label,
    // Collapsed-by-default groups still open when they hold the active route (AppSidebar rule).
    defaultOpen: !group.defaultCollapsed,
    items: group.items.map(toItem),
  }));
  // Platform section, platform owners only. "Devices" and "Licenses" links were removed: no
  // pages exist for them under src/app/[orgSlug]/platform/. Re-add once those are built.
  groups.push({
    key: 'platform',
    label: 'Platform',
    hidden: !isPlatformOwner,
    items: [toItem({ label: 'Platform Admin', icon: Shield, href: '/platform' })],
  });

  // ── User display ──────────────────────────────────────────────────────────

  const displayName = user?.fullName || tenant?.orgName || orgSlug;

  return (
    <TenantAppSidebar
      id={SIDEBAR_ID}
      appName="Inventory"
      serviceKey="inventory"
      brand={{ href: `/${orgSlug}`, badge: isPlatformOwner ? 'Platform' : undefined }}
      groups={groups}
      pathname={pathname}
      renderFeatureLock={(feature, node) => (
        <FeatureLock feature={feature} mode="badge" className="pr-2">
          {node}
        </FeatureLock>
      )}
      LinkComponent={Link}
      user={user ? { name: displayName, email: user.email, subtitle: outlet?.name ?? 'Inventory' } : null}
      onSignOut={() => void handleLogout()}
      theme={{ isDark: resolvedTheme === 'dark', onToggle: () => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark') }}
      mobileOpen={open}
      onMobileOpenChange={onOpenChange}
    />
  );
}

