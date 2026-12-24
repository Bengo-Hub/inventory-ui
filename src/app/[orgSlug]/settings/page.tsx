'use client';

import { TaxCodeCombobox } from '@/components/inventory/TaxCodeCombobox';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { labelForJobType, registerPendingJob } from '@/lib/bulk-job-alert-queue';
import { IdleScreensaverCard, PlatformScreensaverCard } from '@/components/settings/screensaver-cards';
import { MySignatureCard } from '@/components/approvals/approval-signature';
import { Badge, Button, Card, CardContent, CardHeader } from '@/components/ui/base';
import { AGENT_BASE, getAgentInfo, listLocalPrinters } from '@/lib/inventory/print-agent';
import { getLabelPrintPrefs, setLabelPrintPrefs } from '@/lib/inventory/label-print-prefs';
import type { LabelFormat, LabelTemplateName } from '@/lib/api/barcode';
import { useDocumentSequences, useUpdateDocumentSequence } from '@/hooks/useDocumentSequences';
import {
  useInventorySettings,
  useUpdateInventoryModules,
  useUpdateInventorySettings,
} from '@/hooks/useInventorySettings';
import { apiClient } from '@/lib/api/client';
import { DATE_FORMATS, DOC_TYPE_LABELS, type DocumentSequence } from '@/lib/api/document-sequences';
import { apiErrorMessage } from '@/lib/api/error-message';
import { isPlatformOwner as checkPlatformOwner, userHasPermission } from '@/lib/auth/permissions';
import type { UserProfile as AuthUserProfile } from '@/lib/auth/types';
import { useAuthStore } from '@/store/auth';
import { useOutletStore } from '@/store/outlet';
import { hasModule } from '@/lib/use-case-modules';
import {
  Bell,
  BookOpen,
  Building2,
  CalendarDays,
  ChefHat,
  Download,
  ExternalLink,
  FileText,
  Globe,
  Layers,
  Link2,
  Loader2,
  Lock,
  Package,
  PenLine,
  Percent,
  Printer,
  RefreshCw,
  Save,
  Settings,
  ShieldCheck,
  Truck,
  Usb,
  Wallet,
} from 'lucide-react';
import { useSettlementAccounts } from '@/hooks/useGoodsReceipts';
import { SETTLEMENT_METHODS, autoSettleOn } from '@/lib/receipt-settlement';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { parseDecimal } from '@/lib/utils';
import { FeatureLock } from '@bengo-hub/shared-ui-lib/subscription';
import { useSubscription } from '@/hooks/use-subscription';

/** Wraps a plan-gated settings toggle row: unlocked plans render children as-is; locked
 *  plans dim the row and clicking opens the shared UpgradeDialog (show-don't-hide). */
function GatedRow({ feature, children }: { feature?: string; children: React.ReactNode }) {
  if (!feature) return <>{children}</>;
  return (
    <FeatureLock feature={feature} mode="overlay">
      {children}
    </FeatureLock>
  );
}

/** Wraps a platform-admin-grant-only ADD-ON toggle row (multi_branch_pricing,
 *  batch_period_pricing — see subscriptions-api's TenantFeatureGrant). Deliberately NOT
 *  GatedRow/FeatureLock: that component's "upgrade to a higher plan" messaging is correct for
 *  real subscription-tier features, but actively wrong here — these codes are never included in
 *  ANY plan tier at any price, so a tenant already on the top tier (confirmed live: BOI
 *  Enterprises, 2026-09-07) sees a nonsensical "upgrade" prompt for something no plan unlocks.
 *  Shows an honest "Add-on" badge instead; clicking explains the real unlock path. */
function AddonRow({ feature, children }: { feature: string; children: React.ReactNode }) {
  const { hasFeature } = useSubscription();
  if (hasFeature(feature)) return <>{children}</>;
  return (
    <div className="relative">
      <div className="opacity-60 pointer-events-none">{children}</div>
      <button
        type="button"
        onClick={() => toast.info('This is a platform add-on, not part of any subscription plan — ask your account manager to enable it for your account.')}
        className="absolute inset-0 rounded-xl cursor-pointer"
        aria-label="Add-on not yet enabled for this account"
      />
      <span className="absolute top-3 right-16 flex items-center gap-1 rounded-full bg-amber-500/10 text-amber-600 border border-amber-500/30 px-2 py-0.5 text-[10px] font-semibold pointer-events-none">
        <Lock className="h-2.5 w-2.5" /> Add-on
      </span>
    </div>
  );
}

type Tab = 'general' | 'stock' | 'modules' | 'tax' | 'documents' | 'printing' | 'integrations' | 'signature' | 'platform';

const TABS: { id: Tab; label: string; icon: React.ElementType }[] = [
  { id: 'general', label: 'General', icon: Settings },
  { id: 'stock', label: 'Stock & Thresholds', icon: BookOpen },
  { id: 'modules', label: 'Modules', icon: Layers },
  { id: 'tax', label: 'Tax & Compliance', icon: Percent },
  { id: 'documents', label: 'Documents', icon: FileText },
  { id: 'printing', label: 'Printing', icon: Printer },
  { id: 'integrations', label: 'Integrations', icon: Link2 },
  { id: 'signature', label: 'My signature', icon: PenLine },
  { id: 'platform', label: 'Platform', icon: ShieldCheck },
];

const inputClass = 'w-full bg-accent/10 border border-border rounded-lg py-2 px-3 text-sm focus:ring-1 focus:ring-primary outline-none disabled:opacity-50 disabled:cursor-not-allowed';
const labelClass = 'text-xs font-bold text-muted-foreground uppercase tracking-wider';

function Toggle({ checked, onChange, disabled }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => !disabled && onChange(!checked)}
      disabled={disabled}
      className={`relative w-11 h-6 rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none
        ${checked ? 'bg-primary' : 'bg-muted'} ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
    >
      <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${checked ? 'translate-x-5' : ''}`} />
    </button>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// General tab
// ══════════════════════════════════════════════════════════════════════════════

function GeneralTab({ orgSlug }: { orgSlug: string }) {
  const { data: settings, isLoading } = useInventorySettings(orgSlug);
  const update = useUpdateInventorySettings(orgSlug);
  const user = useAuthStore((s) => s.user);
  const canEdit = userHasPermission(user as unknown as AuthUserProfile, ['inventory.settings.change', 'inventory.settings.manage']) || checkPlatformOwner(user);

  const [form, setForm] = useState({
    notificationEmail: '',
    defaultWarehouseId: '',
    enableLowStockNotifications: true,
    enableExpiryNotifications: true,
    expiryWarningDays: 30,
  });

  // Load the form whenever fresh settings arrive (React's "adjust state when a prop changes").
  const [syncedSettings, setSyncedSettings] = useState<typeof settings>(undefined);
  if (settings && settings !== syncedSettings) {
    setSyncedSettings(settings);
    setForm({
      notificationEmail: settings.notification_email ?? '',
      defaultWarehouseId: settings.default_warehouse_id ?? '',
      enableLowStockNotifications: settings.enable_low_stock_notifications,
      enableExpiryNotifications: settings.enable_expiry_notifications,
      expiryWarningDays: settings.expiry_warning_days,
    });
  }

  const handleSave = () => {
    update.mutate({
      notification_email: form.notificationEmail || null,
      default_warehouse_id: form.defaultWarehouseId || null,
      enable_low_stock_notifications: form.enableLowStockNotifications,
      enable_expiry_notifications: form.enableExpiryNotifications,
      expiry_warning_days: form.expiryWarningDays,
    });
  };

  if (isLoading) return (
    <div className="h-40 flex items-center justify-center text-muted-foreground"><Loader2 className="h-6 w-6 animate-spin" /></div>
  );

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-primary" />
            <span className="font-bold text-sm">Notifications</span>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-2">
              <label className={labelClass}>Notification Email</label>
              <input
                type="email"
                value={form.notificationEmail}
                onChange={(e) => setForm((f) => ({ ...f, notificationEmail: e.target.value }))}
                disabled={!canEdit}
                placeholder="alerts@example.com"
                className={inputClass}
              />
            </div>
            <div className="space-y-2">
              <label className={labelClass}>Expiry Warning (days before)</label>
              <input
                type="number"
                min={1}
                max={365}
                value={form.expiryWarningDays}
                onChange={(e) => setForm((f) => ({ ...f, expiryWarningDays: parseInt(e.target.value) || 30 }))}
                disabled={!canEdit}
                className={`${inputClass} font-mono`}
              />
            </div>
          </div>

          {[
            // Alert toggles are plan-gated per the use-case PowerSuite specs (inventory-api
            // enforces the same codes on PUT /inventory/settings).
            { key: 'enableLowStockNotifications' as const, label: 'Low Stock Alerts', desc: 'Send alerts when stock drops below the threshold.', feature: 'stock_alerts' },
            { key: 'enableExpiryNotifications' as const, label: 'Expiry Alerts', desc: 'Send alerts when items are approaching their expiry date.', feature: 'expiry_alerts' },
          ].map((item) => (
            <GatedRow key={item.key} feature={item.feature}>
              <div className="flex items-center justify-between p-4 rounded-xl bg-accent/10 border border-border">
                <div>
                  <h4 className="text-sm font-bold">{item.label}</h4>
                  <p className="text-xs text-muted-foreground mt-0.5">{item.desc}</p>
                </div>
                <Toggle
                  checked={form[item.key]}
                  onChange={(v) => setForm((f) => ({ ...f, [item.key]: v }))}
                  disabled={!canEdit}
                />
              </div>
            </GatedRow>
          ))}

          <div className="flex items-center justify-end gap-3">
            {!canEdit && (
              <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                <Lock className="h-3 w-3" /> View only
              </p>
            )}
            <Button onClick={handleSave} disabled={!canEdit || update.isPending} className="gap-2 px-8 shadow-lg shadow-primary/10">
              {update.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {update.isPending ? 'Saving…' : 'Save'}
            </Button>
          </div>
        </CardContent>
      </Card>

      <IdleScreensaverCard orgSlug={orgSlug} canEditTenant={canEdit} />
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// Stock & Thresholds tab
// ══════════════════════════════════════════════════════════════════════════════

function StockTab({ orgSlug }: { orgSlug: string }) {
  const { data: settings, isLoading } = useInventorySettings(orgSlug);
  const update = useUpdateInventorySettings(orgSlug);
  const user = useAuthStore((s) => s.user);
  const canEdit = userHasPermission(user as unknown as AuthUserProfile, ['inventory.settings.change', 'inventory.settings.manage']) || checkPlatformOwner(user);
  // Same source of truth the sidebar nav uses to gate the "Recipes / BOM" nav item — the
  // outlet's use_case. Recipe-only toggles below (non-depleting menu items, theoretical usage
  // for food-cost variance) don't apply to use cases that don't have recipes at all.
  const useCase = useOutletStore((s) => s.outlet?.use_case);

  const [form, setForm] = useState({
    lowStockPct: 20,
    criticalStockPct: 5,
    defaultReorderLevel: 10,
    defaultTargetMargin: 30,
    costingMethod: 'wavg' as 'wavg' | 'fifo' | 'lifo' | 'fefo',
    enableLotTracking: false,
    enableExpiryTracking: false,
    purchaseOrderApprovalRequired: false,
    autoAdjustOnTransfer: true,
    recipeItemsNonDepletingDefault: false,
    recordTheoreticalUsage: true,
    autoHideOnStockOut: false,
    autoBreakBulk: true,
    perOutletPricingEnabled: false,
    batchPeriodPricingEnabled: false,
    stockAgingThresholdDays: 90,
  });
  const [unitDefaults, setUnitDefaults] = useState<Record<string, number>>({});
  const [newUnitAbbr, setNewUnitAbbr] = useState('');
  const [newUnitLevel, setNewUnitLevel] = useState('');

  const [syncedSettings, setSyncedSettings] = useState<typeof settings>(undefined);
  if (settings && settings !== syncedSettings) {
    setSyncedSettings(settings);
    setForm({
      lowStockPct: settings.low_stock_threshold_pct,
      criticalStockPct: settings.critical_stock_threshold_pct,
      defaultReorderLevel: settings.default_reorder_level,
      defaultTargetMargin: settings.default_target_margin_percent ?? 30,
      costingMethod: settings.costing_method ?? 'wavg',
      enableLotTracking: settings.enable_lot_tracking,
      enableExpiryTracking: settings.enable_expiry_tracking,
      purchaseOrderApprovalRequired: settings.purchase_order_approval_required,
      autoAdjustOnTransfer: settings.auto_adjust_on_transfer,
      recipeItemsNonDepletingDefault: settings.recipe_items_non_depleting_default ?? false,
      recordTheoreticalUsage: settings.record_theoretical_usage ?? true,
      autoHideOnStockOut: settings.auto_hide_on_stock_out ?? false,
      autoBreakBulk: settings.auto_break_bulk ?? true,
      perOutletPricingEnabled: settings.per_outlet_pricing_enabled ?? false,
      batchPeriodPricingEnabled: settings.batch_period_pricing_enabled ?? false,
      stockAgingThresholdDays: settings.stock_aging_threshold_days ?? 90,
    });
    setUnitDefaults(settings.unit_reorder_defaults ?? {});
  }

  const handleSave = () => {
    update.mutate({
      low_stock_threshold_pct: form.lowStockPct,
      critical_stock_threshold_pct: form.criticalStockPct,
      default_reorder_level: form.defaultReorderLevel,
      default_target_margin_percent: form.defaultTargetMargin,
      costing_method: form.costingMethod,
      unit_reorder_defaults: unitDefaults,
      enable_lot_tracking: form.enableLotTracking,
      enable_expiry_tracking: form.enableExpiryTracking,
      purchase_order_approval_required: form.purchaseOrderApprovalRequired,
      auto_adjust_on_transfer: form.autoAdjustOnTransfer,
      recipe_items_non_depleting_default: form.recipeItemsNonDepletingDefault,
      record_theoretical_usage: form.recordTheoreticalUsage,
      auto_hide_on_stock_out: form.autoHideOnStockOut,
      auto_break_bulk: form.autoBreakBulk,
      per_outlet_pricing_enabled: form.perOutletPricingEnabled,
      batch_period_pricing_enabled: form.batchPeriodPricingEnabled,
      stock_aging_threshold_days: form.stockAgingThresholdDays,
    } as Parameters<typeof update.mutate>[0]);
  };

  if (isLoading) return (
    <div className="h-40 flex items-center justify-center text-muted-foreground"><Loader2 className="h-6 w-6 animate-spin" /></div>
  );

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-primary" />
            <span className="font-bold text-sm">Stock Thresholds</span>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="space-y-2">
              <label className={labelClass}>Low Stock (%)</label>
              <input
                type="number"
                min={0}
                max={100}
                step="0.0001"
                value={form.lowStockPct}
                onChange={(e) => setForm((f) => ({ ...f, lowStockPct: parseDecimal(e.target.value, 20) }))}
                disabled={!canEdit}
                className={`${inputClass} font-mono`}
              />
              <p className="text-xs text-muted-foreground">Below this % of max capacity triggers a low-stock alert.</p>
            </div>
            <div className="space-y-2">
              <label className={labelClass}>Critical Stock (%)</label>
              <input
                type="number"
                min={0}
                max={100}
                step="0.0001"
                value={form.criticalStockPct}
                onChange={(e) => setForm((f) => ({ ...f, criticalStockPct: parseDecimal(e.target.value, 5) }))}
                disabled={!canEdit}
                className={`${inputClass} font-mono`}
              />
              <p className="text-xs text-muted-foreground">Below this % triggers a critical / urgent alert.</p>
            </div>
            <div className="space-y-2">
              <label className={labelClass}>Default Reorder Level (fallback)</label>
              <input
                type="number"
                min={0}
                value={form.defaultReorderLevel}
                onChange={(e) => setForm((f) => ({ ...f, defaultReorderLevel: parseInt(e.target.value) || 10 }))}
                disabled={!canEdit}
                className={`${inputClass} font-mono`}
              />
              <p className="text-xs text-muted-foreground">Global fallback when no unit-specific default applies.</p>
            </div>
            <div className="space-y-2">
              <label className={labelClass}>Default Target Margin %</label>
              <input
                type="number"
                min={0}
                max={99}
                step="0.0001"
                value={form.defaultTargetMargin}
                onChange={(e) => setForm((f) => ({ ...f, defaultTargetMargin: parseDecimal(e.target.value, 30) }))}
                disabled={!canEdit}
                className={`${inputClass} font-mono`}
              />
              <p className="text-xs text-muted-foreground">Used in recipe costing: suggested_price = cost ÷ (1 − margin%). Food cost target = 100% − margin%.</p>
            </div>
          </div>

          {/* Per-unit reorder defaults */}
          <div className="space-y-3">
            <div>
              <label className={labelClass}>Reorder Defaults by Unit</label>
              <p className="text-xs text-muted-foreground mt-1">
                Minimum quantity to reorder per unit type. Applied when an item has no explicit reorder level configured.
                New ingredients are auto-seeded from this table on creation.
              </p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
              {Object.entries(unitDefaults).map(([abbr, qty]) => (
                <div key={abbr} className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-muted-foreground uppercase">{abbr}</label>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => setUnitDefaults((prev) => { const n = { ...prev }; delete n[abbr]; return n; })}
                        className="text-muted-foreground hover:text-destructive text-xs"
                        title="Remove unit default"
                      >✕</button>
                    )}
                  </div>
                  <input
                    type="number"
                    min={0}
                    value={qty}
                    onChange={(e) => setUnitDefaults((prev) => ({ ...prev, [abbr]: parseInt(e.target.value) || 0 }))}
                    disabled={!canEdit}
                    className={`${inputClass} font-mono`}
                  />
                </div>
              ))}
            </div>
            {canEdit && (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  placeholder="Unit abbr (e.g. kg)"
                  value={newUnitAbbr}
                  onChange={(e) => setNewUnitAbbr(e.target.value)}
                  className={`${inputClass} w-32`}
                />
                <input
                  type="number"
                  min={0}
                  placeholder="Level"
                  value={newUnitLevel}
                  onChange={(e) => setNewUnitLevel(e.target.value)}
                  className={`${inputClass} w-24`}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    if (!newUnitAbbr.trim()) return;
                    setUnitDefaults((prev) => ({ ...prev, [newUnitAbbr.trim().toLowerCase()]: parseInt(newUnitLevel) || 0 }));
                    setNewUnitAbbr('');
                    setNewUnitLevel('');
                  }}
                >
                  + Add Unit
                </Button>
              </div>
            )}
          </div>

          {/* Costing / consumption method */}
          <div className="space-y-2">
            <label className={labelClass}>Inventory Costing Method</label>
            <select
              value={form.costingMethod}
              onChange={(e) => setForm((f) => ({ ...f, costingMethod: e.target.value as 'wavg' | 'fifo' | 'lifo' | 'fefo' }))}
              disabled={!canEdit}
              className={`${inputClass} max-w-md`}
            >
              <option value="wavg">Weighted Average (no lot ordering)</option>
              <option value="fifo">FIFO — First In, First Out (oldest stock consumed first)</option>
              <option value="lifo">LIFO — Last In, First Out (newest stock consumed first)</option>
              <option value="fefo">FEFO — First Expired, First Out (earliest expiry consumed first)</option>
            </select>
            <p className="text-xs text-muted-foreground">
              Determines which lot is drawn down first on every sale/consumption and how stock is valued.
              FIFO/LIFO/FEFO require lot tracking; FEFO additionally needs expiry tracking. Weighted average uses item-level cost with no lot ordering.
            </p>
          </div>

          {[
            // Lot/expiry tracking are plan-gated per the use-case PowerSuite specs
            // (inventory-api enforces the same codes on PUT /inventory/settings).
            { key: 'enableLotTracking' as const, label: 'Lot / Batch Tracking', desc: 'Track inventory by lot/batch numbers for traceability.', feature: 'lots_batches' },
            { key: 'enableExpiryTracking' as const, label: 'Expiry Date Tracking', desc: 'Track expiry dates and enforce FEFO (First Expired, First Out).', feature: 'batch_expiry_tracking' },
            { key: 'purchaseOrderApprovalRequired' as const, label: 'Purchase Order Approval Required', desc: 'Require manager approval before a PO can be issued.' },
            { key: 'autoAdjustOnTransfer' as const, label: 'Auto-Adjust Stock on Transfer', desc: 'Automatically deduct source and credit destination on transfer completion.' },
            // Availability policy (all use cases). Off = items are only made unavailable by staff;
            // stock-outs alert but never block a sale, and stock goes negative until restocked.
            // Break bulk: only items linked to a pack (Item > Sold loose from a pack) are affected.
            { key: 'autoBreakBulk' as const, label: 'Open Packs Automatically at Sale', desc: 'On (default): when a sale needs more loose units than are on hand, just enough sealed packs are opened at that location and their cost moves to the loose units. Only items linked to a pack are affected. Off: open packs yourself under Stock > Break Down.' },
            { key: 'autoHideOnStockOut' as const, label: 'Automatically Hide Items When Stock Runs Out', desc: 'Off (recommended): items stay on POS and the ordering app when the system shows zero stock, sales continue and stock goes negative until the next delivery or stock take; low/out-of-stock alerts still fire. Mark an item unavailable yourself when it really is finished. On: items, and recipes whose ingredient ran out, are hidden automatically.' },
            // Recipe-only: hidden for use cases that don't have a recipes/BOM module at all
            // (pharmacy, services, warehouse, logistics — see USE_CASE_MODULES), matching the
            // sidebar's own "Recipes / BOM" nav gating.
            { key: 'recipeItemsNonDepletingDefault' as const, label: 'Recipe Items Don’t Deplete Stock (Manual Counting)', desc: 'Menu/recipe items sell without deducting ingredient stock. Goods, bottles and tots keep depleting. Individual items can override via their Stock Tracking mode.', moduleKey: 'recipes' },
            { key: 'recordTheoreticalUsage' as const, label: 'Record Theoretical Usage for Non-Depleting Sales', desc: 'Still log what a sale WOULD have consumed so food-cost and actual-vs-theoretical variance reports stay meaningful (recommended).', moduleKey: 'recipes' },
            // Add-on (platform-admin grant required, see subscriptions-api's TenantFeatureGrant):
            { key: 'perOutletPricingEnabled' as const, label: 'Per-Branch / Outlet Pricing', desc: 'Set a different base price for the same item at different outlets. Once on, the Item Pricing tab shows an outlet picker.', feature: 'multi_branch_pricing', isAddon: true },
            { key: 'batchPeriodPricingEnabled' as const, label: 'Stock-Age / Batch Markdown Pricing', desc: 'Mark down old stock by receiving-batch age. Once on, the Aging Stock page and Start Clearance action become available.', feature: 'batch_period_pricing', isAddon: true },
          ].filter((item) => !('moduleKey' in item) || hasModule(item.moduleKey, useCase)).map((item) => {
            const row = (
              <div className="flex items-center justify-between p-4 rounded-xl bg-accent/10 border border-border">
                <div>
                  <h4 className="text-sm font-bold">{item.label}</h4>
                  <p className="text-xs text-muted-foreground mt-0.5">{item.desc}</p>
                </div>
                <Toggle
                  checked={form[item.key]}
                  onChange={(v) => setForm((f) => ({ ...f, [item.key]: v }))}
                  disabled={!canEdit}
                />
              </div>
            );
            if ('isAddon' in item && item.isAddon) {
              return <AddonRow key={item.key} feature={item.feature}>{row}</AddonRow>;
            }
            return (
              <GatedRow key={item.key} feature={'feature' in item ? item.feature : undefined}>
                {row}
              </GatedRow>
            );
          })}

          {form.batchPeriodPricingEnabled && (
            <div className="space-y-2 max-w-xs">
              <label className={labelClass}>Aging Stock Threshold (days)</label>
              <input
                type="number"
                min={1}
                value={form.stockAgingThresholdDays}
                onChange={(e) => setForm((f) => ({ ...f, stockAgingThresholdDays: parseInt(e.target.value, 10) || 90 }))}
                disabled={!canEdit}
                className={`${inputClass} font-mono`}
              />
              <p className="text-xs text-muted-foreground">
                An item whose oldest received stock is older than this surfaces on the Aging Stock page as a clearance candidate.
              </p>
            </div>
          )}

          <div className="flex items-center justify-end gap-3">
            {!canEdit && (
              <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                <Lock className="h-3 w-3" /> View only
              </p>
            )}
            <Button onClick={handleSave} disabled={!canEdit || update.isPending} className="gap-2 px-8 shadow-lg shadow-primary/10">
              {update.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {update.isPending ? 'Saving…' : 'Save'}
            </Button>
          </div>
        </CardContent>
      </Card>

      <ReceiptSettlementCard orgSlug={orgSlug} canEdit={canEdit} />
      <InterchangeableItemsCard orgSlug={orgSlug} canEdit={canEdit} />
    </div>
  );
}

// Interchangeable items (C37). Saved as the interchangeable_items key of the settings bag. When on,
// each item's Interchangeable section links substitutes, and the POS till offers an in-stock
// alternative when an item runs short.
function InterchangeableItemsCard({ orgSlug, canEdit }: { orgSlug: string; canEdit: boolean }) {
  const { data: settings } = useInventorySettings(orgSlug);
  const update = useUpdateInventorySettings(orgSlug);
  const enabled = !!settings?.settings?.interchangeable_items?.enabled;
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Layers className="h-4 w-4 text-primary" />
          <span className="font-bold text-sm">Interchangeable items</span>
        </div>
      </CardHeader>
      <CardContent>
        <div className="flex items-center justify-between p-4 rounded-xl bg-accent/10 border border-border">
          <div>
            <h4 className="text-sm font-bold">Offer substitutes at the till</h4>
            <p className="text-xs text-muted-foreground mt-0.5">
              Link items that are sold in place of each other. When an item runs short, the POS shows a linked item that is in stock, and the sale takes stock from the item that left the shelf.
            </p>
          </div>
          <Toggle
            checked={enabled}
            disabled={!canEdit || update.isPending}
            onChange={(v) =>
              update.mutate(
                { settings: { interchangeable_items: { enabled: v } } },
                { onSuccess: () => toast.success(v ? 'Interchangeable items on' : 'Interchangeable items off') },
              )
            }
          />
        </div>
      </CardContent>
    </Card>
  );
}

// Pay suppliers on receipt. Saved as the receipt_settlement key of the settings bag; the bag is
// merged key by key on the server, so the whole object is sent each time.
function ReceiptSettlementCard({ orgSlug, canEdit }: { orgSlug: string; canEdit: boolean }) {
  const { data: settings } = useInventorySettings(orgSlug);
  const update = useUpdateInventorySettings(orgSlug);
  const { hasFeature } = useSubscription();
  const [form, setForm] = useState({ autoSettle: false, accountId: '', method: '' });

  const [synced, setSynced] = useState<typeof settings>(undefined);
  if (settings && settings !== synced) {
    setSynced(settings);
    const rs = settings.settings?.receipt_settlement;
    setForm({
      autoSettle: autoSettleOn(rs),
      accountId: rs?.default_account_id ?? '',
      method: rs?.default_method ?? '',
    });
  }

  // Treasury accounts are only needed once the feature is on (or about to be).
  const { data: accountsResp, isLoading: accountsLoading, isError: accountsError } = useSettlementAccounts(orgSlug, form.autoSettle);
  const accounts = accountsResp?.data ?? [];
  const savedAccountMissing = !!form.accountId && !accountsLoading && !accountsError && !accounts.some((a) => a.id === form.accountId);

  const handleSave = () => {
    update.mutate({
      settings: {
        receipt_settlement: {
          ...(settings?.settings?.receipt_settlement ?? {}),
          auto_settle_on_receipt: form.autoSettle,
          default_account_id: form.accountId,
          default_method: form.method,
        },
      },
    });
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Wallet className="h-4 w-4 text-primary" />
          <span className="font-bold text-sm">Pay suppliers on receipt</span>
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        <GatedRow feature="receipt_auto_settle">
          <div className="flex items-center justify-between p-4 rounded-xl bg-accent/10 border border-border">
            <div>
              <h4 className="text-sm font-bold">Auto-settle on goods receipt</h4>
              <p className="text-xs text-muted-foreground mt-0.5">
                The goods receipt dialog offers Settle now, and the supplier bill is paid in treasury when the receipt posts.
              </p>
            </div>
            {/* Fail closed: turning it on needs the plan feature; turning it off never does. */}
            <Toggle
              checked={form.autoSettle}
              onChange={(v) => setForm((f) => ({ ...f, autoSettle: v }))}
              disabled={!canEdit || (!form.autoSettle && !hasFeature('receipt_auto_settle'))}
            />
          </div>
        </GatedRow>

        {form.autoSettle && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-2">
              <label className={labelClass}>Default account</label>
              <select
                value={form.accountId}
                onChange={(e) => setForm((f) => ({ ...f, accountId: e.target.value }))}
                disabled={!canEdit}
                className={inputClass}
              >
                <option value="">{accountsLoading ? 'Loading accounts…' : 'First cash account'}</option>
                {savedAccountMissing && <option value={form.accountId}>Saved account (no longer in treasury)</option>}
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.account_name}{a.account_type === 'cash' ? ' (cash)' : a.account_type === 'mobile_money' ? ' (mobile money)' : a.bank_name ? ` (${a.bank_name})` : ' (bank)'}
                  </option>
                ))}
              </select>
              {accountsError && <p className="text-xs text-destructive">Could not load the payment accounts from treasury.</p>}
              {!accountsLoading && !accountsError && accounts.length === 0 && (
                <p className="text-xs text-amber-600">No cash, bank or mobile money account in treasury yet. Add one under Treasury, Accounts.</p>
              )}
            </div>
            <div className="space-y-2">
              <label className={labelClass}>Default method</label>
              <select
                value={form.method}
                onChange={(e) => setForm((f) => ({ ...f, method: e.target.value }))}
                disabled={!canEdit}
                className={inputClass}
              >
                <option value="">Cash</option>
                {SETTLEMENT_METHODS.filter((m) => m.value !== 'cash').map((m) => (
                  <option key={m.value} value={m.value}>{m.label}</option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground">Payments recorded by hand only. Each receipt can still change both.</p>
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-3">
          {!canEdit && (
            <p className="text-xs text-muted-foreground flex items-center gap-1.5">
              <Lock className="h-3 w-3" /> View only
            </p>
          )}
          <Button onClick={handleSave} disabled={!canEdit || !settings || update.isPending} className="gap-2 px-8 shadow-lg shadow-primary/10">
            {update.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {update.isPending ? 'Saving…' : 'Save'}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// Modules tab
// ══════════════════════════════════════════════════════════════════════════════

interface ModuleCardProps {
  icon: React.ElementType;
  name: string;
  description: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  saving?: boolean;
}

function ModuleCard({ icon: Icon, name, description, checked, onChange, disabled, saving }: ModuleCardProps) {
  return (
    <div className={`flex items-start gap-4 p-5 rounded-2xl border transition-colors ${checked ? 'border-primary/30 bg-primary/5' : 'border-border bg-card'}`}>
      <div className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${checked ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground'}`}>
        {saving ? <Loader2 className="h-5 w-5 animate-spin" /> : <Icon className="h-5 w-5" />}
      </div>
      <div className="flex-1 min-w-0">
        <h4 className="text-sm font-bold">{name}</h4>
        <p className="text-xs text-muted-foreground mt-1">{description}</p>
      </div>
      <Toggle checked={checked} onChange={onChange} disabled={disabled || saving} />
    </div>
  );
}

function ModulesTab({ orgSlug }: { orgSlug: string }) {
  const { data: settings, isLoading } = useInventorySettings(orgSlug);
  const updateModules = useUpdateInventoryModules(orgSlug);
  const updateSettings = useUpdateInventorySettings(orgSlug);
  const user = useAuthStore((s) => s.user);
  const canEdit = userHasPermission(user as unknown as AuthUserProfile, ['inventory.settings.change', 'inventory.settings.manage']) || checkPlatformOwner(user);
  // Same outlet-use_case source of truth the sidebar nav uses (useOutletStore), so this tab
  // hides the same use-case-inapplicable toggles the nav already hides as pages.
  const useCase = useOutletStore((s) => s.outlet?.use_case);

  const [modules, setModules] = useState({
    lots_module_enabled: false,
    recipes_module_enabled: false,
    purchase_orders_enabled: true,
    supplier_management_enabled: true,
  });
  const [hosp, setHosp] = useState({
    enable_room_pricing: false,
    enable_facility_booking: false,
    enable_conference_packages: false,
  });
  const [saving, setSaving] = useState<string | null>(null);

  useEffect(() => {
    if (settings) {
      setModules({
        lots_module_enabled: settings.lots_module_enabled,
        recipes_module_enabled: settings.recipes_module_enabled,
        purchase_orders_enabled: settings.purchase_orders_enabled,
        supplier_management_enabled: settings.supplier_management_enabled,
      });
      setHosp({
        enable_room_pricing: settings.enable_room_pricing,
        enable_facility_booking: settings.enable_facility_booking,
        enable_conference_packages: settings.enable_conference_packages,
      });
    }
  }, [settings]);

  const toggle = (key: keyof typeof modules) => async (value: boolean) => {
    setModules((m) => ({ ...m, [key]: value }));
    setSaving(key);
    try {
      await updateModules.mutateAsync({ [key]: value });
    } catch {
      setModules((m) => ({ ...m, [key]: !value }));
    } finally {
      setSaving(null);
    }
  };

  // Hospitality toggles persist via the settings PUT endpoint (not the modules PATCH).
  const hospToggle = (key: keyof typeof hosp) => async (value: boolean) => {
    setHosp((m) => ({ ...m, [key]: value }));
    setSaving(key);
    try {
      await updateSettings.mutateAsync({ [key]: value });
    } catch {
      setHosp((m) => ({ ...m, [key]: !value }));
    } finally {
      setSaving(null);
    }
  };

  if (isLoading) return (
    <div className="h-40 flex items-center justify-center text-muted-foreground"><Loader2 className="h-6 w-6 animate-spin" /></div>
  );

  return (
    <div className="space-y-4">
      {!canEdit && (
        <div className="flex items-center gap-2 p-3 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700/30 text-amber-800 dark:text-amber-300 text-sm">
          <Lock className="h-4 w-4 shrink-0" />
          Module configuration requires admin permissions.
        </div>
      )}
      <ModuleCard
        icon={Layers}
        name="Lots & Batches"
        description="Enable lot/batch number tracking for full traceability from receipt to sale."
        checked={modules.lots_module_enabled}
        onChange={toggle('lots_module_enabled')}
        disabled={!canEdit}
        saving={saving === 'lots_module_enabled'}
      />
      {hasModule('recipes', useCase) && (
        <ModuleCard
          icon={ChefHat}
          name="Recipes / Bill of Materials"
          description="Define recipes and BOMs so production/sales automatically consume component stock."
          checked={modules.recipes_module_enabled}
          onChange={toggle('recipes_module_enabled')}
          disabled={!canEdit}
          saving={saving === 'recipes_module_enabled'}
        />
      )}
      <ModuleCard
        icon={Package}
        name="Purchase Orders"
        description="Manage and issue purchase orders to suppliers directly from the inventory system."
        checked={modules.purchase_orders_enabled}
        onChange={toggle('purchase_orders_enabled')}
        disabled={!canEdit}
        saving={saving === 'purchase_orders_enabled'}
      />
      <ModuleCard
        icon={Truck}
        name="Supplier Management"
        description="Maintain a supplier directory with contacts, pricing, and performance tracking."
        checked={modules.supplier_management_enabled}
        onChange={toggle('supplier_management_enabled')}
        disabled={!canEdit}
        saving={saving === 'supplier_management_enabled'}
      />

      {/* Hospitality-only (hotel rooms / conference halls / DDR-RDR event packages): hidden for
          every other use_case — pure-retail/pharmacy/etc. tenants never had a use for these, per
          catalogScopeFor(...).itemUseCases in use-case-nomenclature.ts, where HOSPITALITY_ROOM /
          HOSPITALITY_FACILITY / CONFERENCE appear only under 'hospitality'. */}
      {hasModule('hospitality_settings', useCase) && (
        <>
          <div className="pt-2 pb-1">
            <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Hospitality</h3>
          </div>
          <ModuleCard
            icon={Building2}
            name="Room Pricing"
            description="Enable hotel room-type SERVICE items with nightly rate plans and occupancy-based pricing."
            checked={hosp.enable_room_pricing}
            onChange={hospToggle('enable_room_pricing')}
            disabled={!canEdit}
            saving={saving === 'enable_room_pricing'}
          />
          <ModuleCard
            icon={CalendarDays}
            name="Facility Booking"
            description="Enable facility/conference-hall SERVICE items with session-based rates."
            checked={hosp.enable_facility_booking}
            onChange={hospToggle('enable_facility_booking')}
            disabled={!canEdit}
            saving={saving === 'enable_facility_booking'}
          />
          <ModuleCard
            icon={BookOpen}
            name="Conference Packages"
            description="Enable conference/event bundle packages (DDR/RDR) with meals included."
            checked={hosp.enable_conference_packages}
            onChange={hospToggle('enable_conference_packages')}
            disabled={!canEdit}
            saving={saving === 'enable_conference_packages'}
          />
        </>
      )}
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// Integrations tab
// ══════════════════════════════════════════════════════════════════════════════

const AUTH_API_URL_DEFAULT = process.env.NEXT_PUBLIC_AUTH_API_URL || 'https://sso.codevertexafrica.com';
const INV_API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://inventoryapi.codevertexafrica.com';

function IntegrationsTab() {
  const [authApiUrl, setAuthApiUrl] = useState(AUTH_API_URL_DEFAULT);
  const [allowedOrigins, setAllowedOrigins] = useState('');
  const [testStatus, setTestStatus] = useState<'idle' | 'loading' | 'ok' | 'fail'>('idle');
  const [saving, setSaving] = useState(false);

  const testConnection = async () => {
    setTestStatus('loading');
    try {
      const res = await fetch(`${authApiUrl}/healthz`);
      setTestStatus(res.ok ? 'ok' : 'fail');
    } catch { setTestStatus('fail'); }
  };

  const handleSave = async () => {
    if (!allowedOrigins.trim()) { toast.success('No changes to save'); return; }
    setSaving(true);
    try {
      await apiClient.put('/api/v1/admin/config/allowed_origins', { config_value: allowedOrigins, config_type: 'string' });
      toast.success('Saved');
    } catch (e) { toast.error(await apiErrorMessage(e, 'Failed to save')); }
    finally { setSaving(false); }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Link2 className="h-4 w-4 text-primary" />
            <span className="font-bold text-sm">S2S Auth</span>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <label className={labelClass}>Auth-API URL</label>
            <div className="flex gap-3">
              <input value={authApiUrl} onChange={(e) => setAuthApiUrl(e.target.value)} className={`${inputClass} flex-1`} />
              <Button type="button" size="sm" onClick={testConnection} disabled={testStatus === 'loading'}>
                {testStatus === 'loading' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Test'}
              </Button>
            </div>
            {testStatus === 'ok' && <p className="text-xs text-green-600">Connection successful</p>}
            {testStatus === 'fail' && <p className="text-xs text-red-600">Connection failed</p>}
          </div>
          <div className="space-y-2">
            <label className={labelClass}>Inventory API URL</label>
            <input value={INV_API_URL} readOnly className={`${inputClass} opacity-60 cursor-not-allowed`} />
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-primary" />
            <span className="font-bold text-sm">CORS</span>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <label className={labelClass}>Allowed Origins</label>
            <input value={allowedOrigins} onChange={(e) => setAllowedOrigins(e.target.value)} placeholder="https://app.example.com" className={inputClass} />
            <p className="text-xs text-muted-foreground">Comma-separated list of allowed CORS origins.</p>
          </div>
          <Button size="sm" onClick={handleSave} disabled={saving} className="gap-2">
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            {saving ? 'Saving…' : 'Save'}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// Documents tab — per-doc-type numbering (prefix / date / padding)
// ══════════════════════════════════════════════════════════════════════════════

// Suggested prefixes pre-filled ONLY when a tenant switches a doc type to the "Prefixed" format.
// The platform default is pure numeric (no prefix, no date) — hints, not defaults.
const SEQ_SUGGESTED_PREFIX: Record<string, string> = {
  purchase_order: 'PO', grn: 'GRN', rfq: 'RFQ', requisition: 'REQ',
  purchase_return: 'PRET', stock_transfer: 'TRF', stock_adjustment: 'ADJ', event_ticket: 'TKT',
};

function DocumentSequenceRow({ orgSlug, seq }: { orgSlug: string; seq: DocumentSequence }) {
  const update = useUpdateDocumentSequence(orgSlug);
  const suggested = SEQ_SUGGESTED_PREFIX[seq.doc_type] ?? '';
  // Item SKU is the one doc type where "Prefixed" doesn't inject a literal string into the
  // value — it switches to the legacy category+type-coded format (e.g. GEN-GDS-001), where the
  // prefix varies per item. The Prefix field here is just the on/off switch for that.
  const isItemSku = seq.doc_type === 'item_sku';
  // 'numeric' → pure sequential number (000001); 'prefixed' → prefix/date/separator style.
  const [format, setFormat] = useState<'numeric' | 'prefixed'>(seq.prefix || seq.date_format ? 'prefixed' : 'numeric');
  const [prefix, setPrefix] = useState(seq.prefix);
  const [separator, setSeparator] = useState(seq.separator || '-');
  const [dateFormat, setDateFormat] = useState(seq.date_format ?? '');
  const [padding, setPadding] = useState(String(seq.padding));

  const selectNumeric = () => { setFormat('numeric'); setPrefix(''); setDateFormat(''); };
  const selectPrefixed = () => {
    setFormat('prefixed');
    setPrefix((p) => p || suggested || (isItemSku ? 'ON' : ''));
    if (!isItemSku) setDateFormat((d) => d || 'YYMMDD');
  };

  // Live local preview mirrors the backend formatter — except item_sku's prefixed mode, whose
  // real output (category+type-coded, per item) can't be previewed from tenant-wide config.
  const preview = (() => {
    if (isItemSku && format === 'prefixed') return 'varies by category';
    const parts: string[] = [];
    if (format === 'prefixed' && prefix.trim()) parts.push(prefix.trim());
    const now = new Date();
    const yy = String(now.getFullYear()).slice(2);
    const yyyy = String(now.getFullYear());
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    const dateMap: Record<string, string> = { YYMMDD: `${yy}${mm}${dd}`, YYYYMMDD: `${yyyy}${mm}${dd}`, MMYY: `${mm}${yy}`, YYYY: yyyy };
    if (format === 'prefixed' && dateFormat && dateMap[dateFormat]) parts.push(dateMap[dateFormat]);
    const n = (seq.current_val + 1).toString().padStart(Math.max(1, parseInt(padding, 10) || 1), '0');
    parts.push(n);
    return parts.join(separator || '-');
  })();

  function save() {
    const numeric = format === 'numeric';
    update.mutate(
      { docType: seq.doc_type, data: { prefix: numeric ? '' : prefix.trim(), separator: separator || '-', date_format: numeric ? '' : dateFormat, padding: parseInt(padding, 10) || 6, reset_freq: seq.reset_freq } },
      { onSuccess: () => toast.success(`${DOC_TYPE_LABELS[seq.doc_type] ?? seq.doc_type} numbering updated`), onError: async (e) => toast.error(await apiErrorMessage(e, 'Failed to update numbering')) },
    );
  }

  const toggleBtn = (mode: 'numeric' | 'prefixed', label: string, onClick: () => void) => (
    <button type="button" onClick={onClick}
      className={`px-3 py-1 rounded text-sm ${format === mode ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
      {label}
    </button>
  );

  return (
    <div className="rounded-lg border border-border p-4 space-y-3">
      <div className="flex items-center justify-between">
        <span className="font-bold text-sm">{DOC_TYPE_LABELS[seq.doc_type] ?? seq.doc_type}</span>
        <span className="text-xs font-mono text-muted-foreground">Next: <span className="font-bold text-foreground">{preview}</span></span>
      </div>
      <div className="inline-flex rounded-md border border-border bg-background p-0.5">
        {toggleBtn('numeric', 'Numeric', selectNumeric)}
        {toggleBtn('prefixed', 'Prefixed', selectPrefixed)}
      </div>
      {isItemSku && format === 'prefixed' && (
        <p className="text-xs text-muted-foreground">
          New SKUs will use the category+type-coded format instead (e.g. <span className="font-mono">GEN-GDS-001</span>) — the prefix below just switches this on, it isn&apos;t part of the generated code itself.
        </p>
      )}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {format === 'prefixed' && (
          <>
            <div>
              <label className={labelClass}>{isItemSku ? 'Category-coded' : 'Prefix'}</label>
              <input className={inputClass} value={prefix} onChange={(e) => setPrefix(e.target.value.toUpperCase())} placeholder={suggested || (isItemSku ? 'ON' : 'PO')} />
            </div>
            {!isItemSku && (
              <>
                <div>
                  <label className={labelClass}>Separator</label>
                  <input className={inputClass} value={separator} maxLength={3} onChange={(e) => setSeparator(e.target.value)} placeholder="-" />
                </div>
                <div>
                  <label className={labelClass}>Date format</label>
                  <select className={inputClass} value={dateFormat} onChange={(e) => setDateFormat(e.target.value)}>
                    {DATE_FORMATS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
                  </select>
                </div>
              </>
            )}
          </>
        )}
        {!(isItemSku && format === 'prefixed') && (
          <div>
            <label className={labelClass}>Padding</label>
            <input className={inputClass} type="number" min={1} max={12} value={padding} onChange={(e) => setPadding(e.target.value)} />
          </div>
        )}
      </div>
      <div className="flex justify-end">
        <Button size="sm" onClick={save} disabled={update.isPending}>
          <Save className="h-4 w-4 mr-1.5" /> {update.isPending ? 'Saving…' : 'Save'}
        </Button>
      </div>
    </div>
  );
}

function DocumentsTab({ orgSlug }: { orgSlug: string }) {
  const { data: sequences, isLoading } = useDocumentSequences(orgSlug);
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <FileText className="h-4 w-4 text-primary" />
          <span className="font-bold text-sm">Document Numbering</span>
        </div>
        <p className="text-xs text-muted-foreground mt-1">Choose pure numeric numbering (the default, e.g. 000001) or a prefixed/dated format (e.g. PO-260625-000001) per document type. Changes apply to newly created documents.</p>
      </CardHeader>
      <CardContent className="space-y-3">
        {isLoading ? (
          <div className="flex items-center gap-2 text-muted-foreground text-sm py-6"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</div>
        ) : (sequences ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground py-6 text-center">No document sequences configured yet.</p>
        ) : (
          (sequences ?? []).map((s) => <DocumentSequenceRow key={s.doc_type} orgSlug={orgSlug} seq={s} />)
        )}
      </CardContent>
    </Card>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// Printing tab — print-agent status/download + local printer detection. Promotes what used to
// be an inline banner buried inside the "Print Labels" dialog into a persistent settings page,
// so staff can install/verify the agent and pick a default printer BEFORE they need to print.
// ══════════════════════════════════════════════════════════════════════════════

// pos-service hosts the print-agent installer + its download redirect (public, no auth — a plain
// browser <a> navigation, so no CORS/cross-origin auth is needed here). No equivalent exists in
// inventory-api because the agent itself is shared platform-wide, not per-service — see
// inventory-api/docs/barcode-labels.md's "Direct USB printing" section.
const POS_API_BASE = process.env.NEXT_PUBLIC_POS_API_URL ?? 'https://posapi.codevertexafrica.com';
const AGENT_DOWNLOAD_URL = `${POS_API_BASE}/api/v1/pos/print-agent/download?os=windows`;

function PrintingTab({ orgSlug }: { orgSlug: string }) {
  const [reachable, setReachable] = useState(false);
  const [version, setVersion] = useState<string | undefined>();
  const [printers, setPrinters] = useState<string[]>([]);
  const [selectedPrinter, setSelectedPrinter] = useState(() => getLabelPrintPrefs().printerName ?? '');
  const [detecting, setDetecting] = useState(false);

  // Tenant-level label-print defaults (label_print_defaults on TenantInventoryConfig) — the
  // server-side fallback PrintLabelsDialog/BarcodeDialog use when the operator hasn't chosen a
  // format/template for the current print. This field has always existed server-side; it just
  // had no Settings UI to edit it (the only "remembered default" was the client-only
  // localStorage prefs above, which resets per-browser/per-device).
  const { data: settings, isLoading: settingsLoading } = useInventorySettings(orgSlug);
  const updateSettings = useUpdateInventorySettings(orgSlug);
  const [labelDefaults, setLabelDefaults] = useState<{ format: LabelFormat | ''; template: string; rotate: boolean }>({
    format: '', template: '', rotate: false,
  });
  useEffect(() => {
    if (settings?.label_print_defaults) {
      const d = settings.label_print_defaults;
      setLabelDefaults({ format: d.format ?? '', template: d.template ?? '', rotate: !!d.rotate });
    }
  }, [settings]);
  function saveLabelDefaults() {
    updateSettings.mutate(
      {
        label_print_defaults: {
          format: labelDefaults.format || undefined,
          template: labelDefaults.template || undefined,
          rotate: labelDefaults.rotate,
        },
      },
      {
        onSuccess: () => toast.success('Label print defaults saved'),
        onError: async (e) => toast.error(await apiErrorMessage(e, 'Failed to save label print defaults')),
      },
    );
  }

  async function detect() {
    setDetecting(true);
    try {
      const [info, list] = await Promise.all([getAgentInfo(), listLocalPrinters()]);
      setReachable(info.reachable);
      setVersion(info.version);
      setPrinters(list);
      setSelectedPrinter((prev) => prev || list[0] || '');
    } finally {
      setDetecting(false);
    }
  }

  useEffect(() => { void detect(); }, []);

  // Saving the selected printer here is what "connect" means for direct-USB printing — no
  // pairing step exists (or is needed): the print dialogs already read this same saved
  // preference (see lib/inventory/label-print-prefs.ts) so picking it here is enough to make
  // both the bulk and single-item "Print via Local Agent" actions default to it.
  function saveSelectedPrinter(name: string) {
    setSelectedPrinter(name);
    setLabelPrintPrefs({ ...getLabelPrintPrefs(), printerName: name });
    toast.success(`${name} set as the default label printer`);
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Usb className="h-4 w-4 text-primary" />
              <span className="font-bold text-sm">Background Printing (Print Agent)</span>
            </div>
            {reachable ? (
              <Badge variant="success">Agent running{version ? ` v${version}` : ''}</Badge>
            ) : (
              <Badge variant="outline">Agent not detected</Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            A small Windows service that runs on this terminal so labels print directly via USB —
            bypassing the print dialog entirely (no paper-preset guessing, no rotated labels).
            It&apos;s shared platform-wide: if it&apos;s already installed/running for POS on this
            machine, it works here too with no separate install.
          </p>
        </CardHeader>
        <CardContent className="space-y-2">
          <div className="flex items-center gap-2 flex-wrap">
            <a href={AGENT_DOWNLOAD_URL} className="inline-flex">
              <Button variant="outline" className="gap-1.5"><Download className="h-4 w-4" /> Download print agent</Button>
            </a>
            <Button variant="outline" className="gap-1.5" onClick={detect} disabled={detecting}>
              <RefreshCw className={`h-4 w-4 ${detecting ? 'animate-spin' : ''}`} /> {detecting ? 'Checking…' : 'Refresh status'}
            </Button>
            {!reachable && (
              <a
                href={`${AGENT_BASE}/health`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground underline underline-offset-2"
              >
                <ExternalLink className="h-3.5 w-3.5" /> Open agent directly (diagnostic)
              </a>
            )}
          </div>
          {!reachable && (
            <p className="text-xs text-muted-foreground bg-accent/30 rounded-lg px-3 py-2">
              If the diagnostic link above loads JSON (e.g. <code className="text-[11px]">{'{"ok":true,...}'}</code>) but
              this still says &quot;Agent not detected&quot;, the agent is fine — your browser is blocking this
              site&apos;s local network access. Click the padlock icon in the address bar → Site permissions →
              set <span className="font-medium text-foreground">Local network</span> to Allow, reload, then
              Refresh status again. If the link doesn&apos;t load at all, the agent isn&apos;t running — check
              the &quot;Codevertex POS Print Agent&quot; Windows service (services.msc).
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <span className="font-bold text-sm">Local Printers</span>
            <Button variant="outline" className="gap-1.5" onClick={detect} disabled={detecting}>
              <RefreshCw className={`h-4 w-4 ${detecting ? 'animate-spin' : ''}`} /> Detect Printers
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {!reachable ? (
            <p className="text-sm text-muted-foreground">
              Install/start the print agent above, then click Detect Printers.
            </p>
          ) : printers.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Print agent detected, but no installed printers found. Install the printer&apos;s Windows driver first, then Detect Printers again.
            </p>
          ) : (
            <div className="space-y-2">
              <label className={labelClass}>Default label printer</label>
              <select
                value={selectedPrinter}
                onChange={(e) => saveSelectedPrinter(e.target.value)}
                className={inputClass}
              >
                {printers.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground">
                Used by &quot;Print via Local Agent&quot; on the Print Labels dialog and the item-detail Barcode action.
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Printer className="h-4 w-4 text-primary" />
            <span className="font-bold text-sm">Label Print Defaults</span>
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            The default label format/template every device on this tenant falls back to when nobody has
            picked one for the current print — Print Labels (bulk) and the item-detail Barcode action
            both read this.
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          {settingsLoading ? (
            <div className="h-20 flex items-center justify-center text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" /></div>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className={labelClass}>Format</label>
                  <select
                    value={labelDefaults.format}
                    onChange={(e) => setLabelDefaults((d) => ({ ...d, format: e.target.value as LabelFormat | '' }))}
                    className={inputClass}
                  >
                    <option value="">No default — always ask</option>
                    <option value="avery_a4">Avery A4 sheet</option>
                    <option value="thermal_zpl">Thermal — ZPL (Zebra)</option>
                    <option value="thermal_tspl">Thermal — TSPL (Xprinter/TSC)</option>
                    <option value="dymo">DYMO</option>
                  </select>
                </div>
                <div className="space-y-2">
                  <label className={labelClass}>Template</label>
                  <select
                    value={labelDefaults.template}
                    onChange={(e) => setLabelDefaults((d) => ({ ...d, template: e.target.value }))}
                    className={inputClass}
                    disabled={labelDefaults.format === '' || labelDefaults.format === 'avery_a4' || labelDefaults.format === 'dymo'}
                  >
                    <option value="">Use the format&apos;s default</option>
                    {(['2x1', '3x2', '4x2', '4x6', '1row_40x30', '2row_38x30', '3row_25x40', '4row_18x30', '1row_29x62', 'custom'] as LabelTemplateName[]).map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={labelDefaults.rotate}
                  onChange={(e) => setLabelDefaults((d) => ({ ...d, rotate: e.target.checked }))}
                  className="rounded"
                />
                Rotate 90° by default (label roll mounted with the long edge along the feed)
              </label>
              <div className="flex justify-end">
                <Button size="sm" onClick={saveLabelDefaults} disabled={updateSettings.isPending}>
                  {updateSettings.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : <Save className="h-3.5 w-3.5 mr-1.5" />}
                  {updateSettings.isPending ? 'Saving…' : 'Save'}
                </Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// Platform tab
// ══════════════════════════════════════════════════════════════════════════════

function PlatformTab() {
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-primary" />
            <span className="font-bold text-sm">Platform Configuration</span>
          </div>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            Platform-level defaults that apply to all tenants (unless overridden per tenant).
            These settings require platform admin access.
          </p>
        </CardContent>
      </Card>
      <PlatformScreensaverCard />
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// Tax & Compliance tab
// ══════════════════════════════════════════════════════════════════════════════

function TaxComplianceTab({ orgSlug }: { orgSlug: string }) {
  const { data: settings, isLoading } = useInventorySettings(orgSlug);
  const update = useUpdateInventorySettings(orgSlug);
  const user = useAuthStore((s) => s.user);
  const canEdit = userHasPermission(user as unknown as AuthUserProfile, ['inventory.settings.change', 'inventory.settings.manage']) || checkPlatformOwner(user);

  const [form, setForm] = useState({ pricesInclusiveOfTax: false, defaultTaxCode: '' });

  const [syncedSettings, setSyncedSettings] = useState<typeof settings>(undefined);
  if (settings && settings !== syncedSettings) {
    setSyncedSettings(settings);
    setForm({
      pricesInclusiveOfTax: settings.prices_inclusive_of_tax,
      defaultTaxCode: settings.default_tax_code ?? '',
    });
  }

  // A new default tax code replaces the code on every item (hand-set ones included), so the
  // save is confirmed first.
  const [confirmTaxDefault, setConfirmTaxDefault] = useState(false);
  const automaticCode = settings?.automatic_tax_code ?? '';
  const taxDefaultChanged = !!settings && form.defaultTaxCode.trim().toUpperCase() !== (settings.default_tax_code ?? '').toUpperCase();
  const appliedCodeLabel = form.defaultTaxCode.trim() || (automaticCode ? `${automaticCode} (automatic)` : 'the automatic code');

  const save = () => {
    update.mutate(
      {
        prices_inclusive_of_tax: form.pricesInclusiveOfTax,
        default_tax_code: form.defaultTaxCode.trim(),
      },
      {
        onSuccess: (data) => {
          setConfirmTaxDefault(false);
          const job = data.tax_code_job;
          if (job && job.items > 0) {
            if (job.job_id) registerPendingJob(job.job_id, labelForJobType('item_tax_codes'));
            toast.info(`Updating the tax code on ${job.items.toLocaleString()} item(s) to ${job.code} in the background.`);
          }
        },
      },
    );
  };
  const handleSave = () => (taxDefaultChanged ? setConfirmTaxDefault(true) : save());

  if (isLoading) return (
    <div className="h-40 flex items-center justify-center text-muted-foreground"><Loader2 className="h-6 w-6 animate-spin" /></div>
  );

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Percent className="h-4 w-4 text-primary" />
            <span className="font-bold text-sm">Tax &amp; Compliance</span>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="flex items-center justify-between p-4 rounded-xl bg-accent/10 border border-border">
            <div className="pr-4">
              <h4 className="text-sm font-bold">Prices are inclusive of tax (VAT)</h4>
              <p className="text-xs text-muted-foreground mt-0.5">
                When enabled, item selling prices are treated as VAT-inclusive and the tax portion is
                computed backwards from the price. Applies to new and existing items across POS and online
                ordering. Leave off to add VAT on top of net prices.
              </p>
            </div>
            <Toggle
              checked={form.pricesInclusiveOfTax}
              onChange={(v) => setForm((f) => ({ ...f, pricesInclusiveOfTax: v }))}
              disabled={!canEdit}
            />
          </div>

          <div className="space-y-2 max-w-xs">
            <label className={labelClass}>Default Tax Code</label>
            <TaxCodeCombobox
              orgSlug={orgSlug}
              value={form.defaultTaxCode}
              onChange={(code) => setForm((f) => ({ ...f, defaultTaxCode: code }))}
              disabled={!canEdit}
              placeholder={automaticCode ? `Automatic (${automaticCode})` : 'Automatic'}
            />
            <p className="text-xs text-muted-foreground">
              Leave on Automatic and every item uses D (Non-VAT) until the business is VAT-registered and
              charging VAT, then B (VAT 16%). When VAT is switched on or off, items whose code was set
              automatically move to the new band in the background; codes set on single items stay.
              {settings?.vat_active != null && (
                <> This business is currently <span className="font-medium text-foreground">{settings.vat_active ? 'charging VAT' : 'not charging VAT'}</span>.</>
              )}
            </p>
            <p className="text-xs text-muted-foreground">
              Choosing a code here applies it to every item, replacing codes set on single items.
            </p>
          </div>

          <div className="flex items-center justify-end gap-3">
            {!canEdit && (
              <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                <Lock className="h-3 w-3" /> View only
              </p>
            )}
            <Button onClick={handleSave} disabled={!canEdit || update.isPending} className="gap-2 px-8 shadow-lg shadow-primary/10">
              {update.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {update.isPending ? 'Saving…' : 'Save'}
            </Button>
          </div>
        </CardContent>
      </Card>
      <ConfirmDialog
        open={confirmTaxDefault}
        variant="danger"
        title="Apply this tax code to every item?"
        description={`Every item in the catalog will be set to ${appliedCodeLabel}, including items whose code was set by hand. POS and online ordering pick up the change as it runs in the background.`}
        confirmLabel={update.isPending ? 'Saving…' : 'Apply to all items'}
        onConfirm={save}
        onCancel={() => setConfirmTaxDefault(false)}
      />
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// My signature (the signed-in user's own, kept by auth-api and shared by every app)
// ══════════════════════════════════════════════════════════════════════════════

function SignatureTab() {
  return (
    <Card>
      <CardHeader>
        <h2 className="text-lg font-bold">My signature</h2>
        <p className="text-sm text-muted-foreground">
          Printed on the documents you approve. It is saved on your account, so every Codevertex app uses the same one.
          Approvals you already made keep the signature they were signed with.
        </p>
      </CardHeader>
      <CardContent>
        <MySignatureCard />
      </CardContent>
    </Card>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// Root page
// ══════════════════════════════════════════════════════════════════════════════

export default function SettingsPage() {
  const params = useParams();
  const orgSlug = params?.orgSlug as string;
  const [activeTab, setActiveTab] = useState<Tab>('general');
  const user = useAuthStore((s) => s.user);
  // Owner-only: derived from the server profile (is_platform_owner / superuser / server
  // tenant slug), never the URL orgSlug, so a tenant admin can't see the Platform tab.
  const isPlatformOwner = checkPlatformOwner(user);

  const visibleTabs = TABS.filter((t) => t.id !== 'platform' || isPlatformOwner);

  return (
    <div className="p-4 sm:p-8 space-y-6">
      <div>
        <h1 className="text-2xl font-black tracking-tight">Inventory Settings</h1>
        <p className="text-muted-foreground mt-1 text-sm">Manage stock thresholds, notifications, modules, and integrations.</p>
      </div>

      <div className="flex gap-1 p-1 rounded-2xl bg-muted/50 border border-border overflow-x-auto scrollbar-hide">
        {visibleTabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold whitespace-nowrap transition-all
                ${active ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {tab.label}
            </button>
          );
        })}
      </div>

      <div>
        {activeTab === 'general' && <GeneralTab orgSlug={orgSlug} />}
        {activeTab === 'stock' && <StockTab orgSlug={orgSlug} />}
        {activeTab === 'modules' && <ModulesTab orgSlug={orgSlug} />}
        {activeTab === 'tax' && <TaxComplianceTab orgSlug={orgSlug} />}
        {activeTab === 'documents' && <DocumentsTab orgSlug={orgSlug} />}
        {activeTab === 'printing' && <PrintingTab orgSlug={orgSlug} />}
        {activeTab === 'integrations' && <IntegrationsTab />}
        {activeTab === 'signature' && <SignatureTab />}
        {activeTab === 'platform' && isPlatformOwner && <PlatformTab />}
      </div>
    </div>
  );
}
