'use client';

import { Button, Card, CardContent, CardHeader, Input } from '@/components/ui/base';
import { InfoHint } from '@/components/ui/info-hint';
import { CategoryCombobox } from '@/components/inventory/CategoryCombobox';
import { DuplicateNameWarning } from '@/components/inventory/DuplicateNameWarning';
import { FoodCostBudgetBar } from '@/components/inventory/FoodCostBudgetBar';
import { RECIPE_GRID_HEADER, RecipeIngredientRow, ingredientCostForSubmit, ingredientLineForSubmit, recipeLineCost, type IngredientRowValue } from '@/components/inventory/RecipeIngredientRow';
import { ModifierGroupFields } from '@/components/inventory/ModifierGroupFields';
import { useModifierSetup } from '@/hooks/use-modifiers';
import { dishGroupInput, emptyGroup, groupProblem, type GroupDraft } from '@/lib/modifier-draft';
import { useDuplicateNameWarning } from '@/hooks/useDuplicateNameWarning';
import { apiClient } from '@/lib/api/client';
import { itemsApi, type Item, type MenuItemCompositeRequest } from '@/lib/api/items';
import { useUnits } from '@/hooks/useUnits';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Check, Plus } from 'lucide-react';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { useDebouncedValue } from '@bengo-hub/shared-ui-lib/search';
import { toast } from 'sonner';
import { DECIMAL_STEP, parseDecimal } from '@/lib/utils';

const STEPS = ['Basic Info', 'Ingredients', 'Modifiers'] as const;

function StepIndicator({ current }: { current: number }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
      {STEPS.map((label, i) => (
        <div key={i} className="flex items-center gap-2">
          <div className={`flex h-7 w-7 items-center justify-center rounded-full border-2 text-xs font-semibold transition-colors ${
            i < current  ? 'bg-primary border-primary text-primary-foreground' :
            i === current ? 'border-primary text-primary' :
                            'border-border text-muted-foreground'
          }`}>
            {i < current ? <Check className="h-3.5 w-3.5" /> : i + 1}
          </div>
          <span className={`text-sm ${i === current ? 'font-semibold text-foreground' : 'text-muted-foreground'}`}>{label}</span>
          {i < STEPS.length - 1 && <div className="hidden sm:block h-px w-8 bg-border" />}
        </div>
      ))}
    </div>
  );
}

// ── Step 1 ─────────────────────────────────────────────────────────────────────

interface Step1Data {
  name:         string;
  sku:          string;
  categoryName: string;
  description:  string;
  sellingPrice: string;
  servings:     string;
  targetMargin: string;
  /** Reusable menu component: other recipes may consume this item (sub-recipe). */
  usableInRecipes: boolean;
  /** Content of one portion (e.g. 300 ml pot of tea) — lets other recipes use ml/g lines. */
  contentQty:  string;
  contentUom:  string;
}

function Step1({ orgSlug, data, onChange }: { orgSlug: string; data: Step1Data; onChange: (d: Step1Data) => void }) {
  function set(key: keyof Step1Data, val: string | boolean) {
    onChange({ ...data, [key]: val });
  }

  // Duplicate-name warning — debounced server search restricted to RECIPE (menu) items,
  // mirroring ItemFormDialog's item dup-check. Informational only; this wizard has no
  // natural "pick existing instead" target, unlike the inline create-from-search flow.
  const dupSearch = useDebouncedValue(data.name.trim());
  const { data: dupCandidates } = useQuery<Item[]>({
    queryKey: ['item-dup-check', orgSlug, dupSearch, 'RECIPE'],
    queryFn: async ({ signal }) => {
      const res = await apiClient.get<{ data: Item[]; total: number } | Item[]>(
        `/api/v1/${orgSlug}/inventory/items`,
        { search: dupSearch, type: 'RECIPE' },
        { signal },
      );
      return Array.isArray(res) ? res : (res as { data: Item[] }).data ?? [];
    },
    enabled: !!orgSlug && dupSearch.length >= 2,
    placeholderData: [],
    staleTime: 15_000,
  });
  const dupMatches = useDuplicateNameWarning(dupCandidates, data.name);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-2">
          <label className="text-sm font-medium">Menu Item Name *</label>
          <Input placeholder="e.g. Beef Grilled (200g)" value={data.name} onChange={(e) => set('name', e.target.value)} />
        </div>
        <div className="space-y-2">
          <label className="text-sm font-medium">SKU <span className="text-muted-foreground font-normal">(auto-generated if blank)</span></label>
          <Input placeholder="e.g. BEE006" value={data.sku} onChange={(e) => set('sku', e.target.value)} />
        </div>
      </div>

      {dupMatches.length > 0 && (
        <DuplicateNameWarning matches={dupMatches} entityLabel="menu item" renderDetail={(i) => i.sku} />
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-2">
          <label className="text-sm font-medium">Category</label>
          <CategoryCombobox orgSlug={orgSlug} value={data.categoryName} onChange={(name) => set('categoryName', name)} />
        </div>
        <div className="space-y-2">
          <label className="text-sm font-medium">Selling Price (KES) *</label>
          <Input type="number" min={0} step={DECIMAL_STEP} placeholder="e.g. 900" value={data.sellingPrice} onChange={(e) => set('sellingPrice', e.target.value)} />
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-2">
          <label className="text-sm font-medium inline-flex items-center gap-1">Servings (batch yield)
            <InfoHint title="Batch yield">The number of portions the ingredient quantities in Step 2 produce. Enter 1 if you list ingredients for a single serving; enter 10 if the recipe is written for a batch of 10. Cost per portion = batch cost ÷ servings.</InfoHint>
          </label>
          <Input type="number" min={0.1} step={DECIMAL_STEP} placeholder="1" value={data.servings} onChange={(e) => set('servings', e.target.value)} />
          <p className="text-xs text-muted-foreground">How many portions this batch produces (usually 1).</p>
        </div>
        <div className="space-y-2">
          <label className="text-sm font-medium inline-flex items-center gap-1">Target Margin % <span className="text-muted-foreground font-normal">(optional)</span>
            <InfoHint title="Target food-cost margin">The gross margin you aim to keep on this dish. The food-cost bar in Step 2 turns red when ingredient cost eats into this target, warning you to raise the price or trim the recipe. Leave blank to use the tenant default.</InfoHint>
          </label>
          <Input type="number" min={0} max={99} step={DECIMAL_STEP} placeholder="e.g. 30" value={data.targetMargin} onChange={(e) => set('targetMargin', e.target.value)} />
        </div>
      </div>
      <div className="space-y-2">
        <label className="text-sm font-medium">Description <span className="text-muted-foreground font-normal">(optional)</span></label>
        <textarea
          rows={2}
          className="w-full rounded-lg border border-input bg-transparent px-4 py-2 text-sm focus:ring-1 focus:ring-ring focus:outline-none resize-none"
          placeholder="Describe the dish…"
          value={data.description}
          onChange={(e) => set('description', e.target.value)}
        />
      </div>

      {/* Reusable menu component — other recipes may pour/measure this item as an
          ingredient (Black Tea 30 ml inside an Iced Passion Tea). */}
      <div className="space-y-3 rounded-lg border border-border p-3">
        <label className="flex items-start gap-2 text-sm cursor-pointer">
          <input
            type="checkbox"
            checked={data.usableInRecipes}
            onChange={(e) => set('usableInRecipes', e.target.checked)}
            className="rounded mt-0.5"
          />
          <span>
            Usable as an ingredient in other recipes
            <br />
            <span className="text-xs text-muted-foreground font-normal">
              Makes this item pickable in the recipe builder (e.g. Black Tea poured into an Iced Passion Tea).
            </span>
          </span>
        </label>
        {data.usableInRecipes && (
          <div className="space-y-1.5">
            <label className="text-sm font-medium inline-flex items-center gap-1">Content per portion
              <InfoHint title="Content per portion">
                How much ONE portion contains — e.g. a pot of tea holds 300&nbsp;ml. Other recipes can then
                use ml/g lines (30&nbsp;ml = 0.1 portion) and costing/stock deduction stay exact. Leave blank
                if other recipes will reference whole portions.
              </InfoHint>
            </label>
            <div className="flex items-center gap-2">
              <Input
                type="number"
                min={0}
                step="any"
                placeholder="e.g. 300"
                value={data.contentQty}
                onChange={(e) => set('contentQty', e.target.value)}
                className="max-w-35"
              />
              <select
                value={data.contentUom}
                onChange={(e) => set('contentUom', e.target.value)}
                className="h-9 rounded-lg border border-input bg-transparent px-2 text-sm focus:ring-1 focus:ring-ring focus:outline-none"
                disabled={data.contentQty === ''}
              >
                <option value="ml">ml</option>
                <option value="l">L</option>
                <option value="g">g</option>
                <option value="kg">kg</option>
              </select>
              <span className="text-xs text-muted-foreground">per portion</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Step 2 ─────────────────────────────────────────────────────────────────────

function Step2({ orgSlug, ingredients, setIngredients, sellingPrice, servings }: {
  orgSlug:        string;
  ingredients:    IngredientRowValue[];
  setIngredients: (rows: IngredientRowValue[]) => void;
  sellingPrice:   number;
  servings:       number;
}) {
  const { data: units } = useUnits(orgSlug);
  // Sum of per-line costs with each line's qty converted to the ingredient's base unit —
  // must match the row's Line column exactly (100 ml against a per-L cost = 0.1 × cost/L).
  const batchCost = ingredients.reduce((sum, row) => sum + (recipeLineCost(row) ?? 0), 0);

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-border bg-accent/20 p-3 text-sm text-muted-foreground space-y-1.5">
        <p className="flex items-start gap-1.5">
          <strong className="text-foreground">Build the recipe.</strong>
          <span>List every raw ingredient one portion of this dish consumes. Picking an ingredient that isn&apos;t in
          inventory yet will auto-create it. Costs flow from here into the live food-cost bar below.</span>
        </p>
        <p className="text-xs">
          <strong>Initial stock is not set here.</strong> This step defines the <em>recipe</em> (what&apos;s used), not
          how much you have. Add opening stock for each ingredient afterwards on <em>Stock&nbsp;›&nbsp;Adjustments</em>
          (reason &ldquo;Initial Stock Count&rdquo;) or a Stock&nbsp;Take.
        </p>
      </div>

      <div className="space-y-0">
        <div className={`hidden md:grid ${RECIPE_GRID_HEADER} gap-2 py-1 text-xs font-medium text-muted-foreground border-b border-border`}>
          <span>Ingredient</span>
          <span className="inline-flex items-center gap-1">Qty
            <InfoHint title="Quantity per portion">How much of this ingredient one serving uses, expressed in the Unit beside it. Must be greater than 0.</InfoHint>
          </span>
          <span className="inline-flex items-center gap-1">Unit
            <InfoHint title="Unit of measure">Defaults to the ingredient&apos;s stock unit when you pick it. You can choose a smaller/compatible unit for this line (e.g. ml when the oil is stocked in L) — the quantity is automatically converted back to the stock unit when you save, so costing stays correct.</InfoHint>
          </span>
          <span className="inline-flex items-center gap-1">Waste%
            <InfoHint title="Trim / prep loss">Extra percentage lost to peeling, trimming or cooking. Effective qty = Qty × (1 + Waste%/100), so 100 g at 10% waste costs as 110 g.</InfoHint>
          </span>
          <span className="inline-flex items-center gap-1">EP Cost
            <InfoHint title="Cost the way you buy it">Enter the price you pay and the amount it buys — e.g. a 500&nbsp;ml milk packet at KES&nbsp;52.50 is &ldquo;52.50 per 500&nbsp;ml&rdquo;. The per-base-unit cost is derived automatically for the Line total. Prefilled from the ingredient&apos;s purchase pack; edit to model current prices.</InfoHint>
          </span>
          <span className="inline-flex items-center gap-1">Line
            <InfoHint title="Line cost">Auto-calculated: Qty × EP&nbsp;Cost × (1 + Waste%/100). This is what this one ingredient contributes to the batch cost.</InfoHint>
          </span>
          <span />
        </div>
        {ingredients.length === 0 && (
          <p className="py-6 text-center text-sm text-muted-foreground">No ingredients yet — add the first one below.</p>
        )}
        {ingredients.map((row, i) => (
          <RecipeIngredientRow
            key={i}
            orgSlug={orgSlug}
            row={row}
            index={i}
            units={units}
            onChange={(idx, updated) =>
              setIngredients(ingredients.map((r, j) => j === idx ? updated : r))
            }
            onRemove={(idx) =>
              setIngredients(ingredients.filter((_, j) => j !== idx))
            }
          />
        ))}
      </div>

      <button
        type="button"
        onClick={() => setIngredients([...ingredients, {
          ingredient_name: '', ingredient_sku: '', qty: 0, unit: 'g', waste_percent: 0, notes: '',
        }])}
        className="flex items-center gap-1 text-xs text-primary hover:underline"
      >
        <Plus className="h-3 w-3" /> Add Ingredient
      </button>

      {sellingPrice > 0 && (
        <FoodCostBudgetBar
          sellingPrice={sellingPrice}
          batchCost={batchCost}
          servings={servings}
        />
      )}
    </div>
  );
}

// ── Step 3 (Modifiers — optional) ─────────────────────────────────────────────

function Step3({ orgSlug, modifiers, setModifiers }: { orgSlug: string; modifiers: GroupDraft[]; setModifiers: (m: GroupDraft[]) => void }) {
  const { data: setup } = useModifierSetup(orgSlug);

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-border bg-accent/20 p-3 text-sm text-muted-foreground space-y-1.5">
        <p>
          <strong className="text-foreground">What can the customer choose on this dish?</strong>{' '}
          Add one group for each question: how it is cooked (Dry fry, Wet fry), what it is served with (Chips, Ugali),
          extras, or what to leave out. Skip this step for a plain dish.
        </p>
        <p className="text-xs">
          The ingredients of Step&nbsp;2 are used by every sale. What an option takes from stock is used only when it is chosen.
        </p>
      </div>

      {modifiers.map((g, gi) => (
        <div key={gi} className="border border-border rounded-lg p-3 space-y-2">
          <div className="flex justify-end">
            <button type="button" onClick={() => setModifiers(modifiers.filter((_, i) => i !== gi))} className="text-muted-foreground hover:text-destructive text-xs">
              Remove group
            </button>
          </div>
          <ModifierGroupFields
            orgSlug={orgSlug}
            value={g}
            onChange={(next) => setModifiers(modifiers.map((m, i) => (i === gi ? next : m)))}
            kinds={setup?.kinds ?? []}
            sets={g.name || g.options.length > 0 ? undefined : setup?.sets}
          />
        </div>
      ))}

      <button type="button" onClick={() => setModifiers([...modifiers, emptyGroup()])} className="flex items-center gap-1 text-sm text-primary hover:underline">
        <Plus className="h-4 w-4" /> Add Modifier Group
      </button>
    </div>
  );
}

// ── Main wizard page ───────────────────────────────────────────────────────────

export default function NewMenuItemPage() {
  const params = useParams();
  const orgSlug = params?.orgSlug as string;
  const router = useRouter();
  const queryClient = useQueryClient();

  const [step, setStep] = useState(0);
  const [step1, setStep1] = useState<Step1Data>({
    name: '', sku: '', categoryName: '', description: '',
    sellingPrice: '', servings: '1', targetMargin: '',
    usableInRecipes: false, contentQty: '', contentUom: 'ml',
  });
  const [ingredients, setIngredients] = useState<IngredientRowValue[]>([]);
  const [modifiers, setModifiers] = useState<GroupDraft[]>([]);

  const compositeMenu = useMutation({
    mutationFn: (payload: MenuItemCompositeRequest) => itemsApi.createMenuItemComposite(orgSlug, payload),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['items', orgSlug] });
      queryClient.invalidateQueries({ queryKey: ['recipes', orgSlug] });
      if (data.warnings?.length) toast.warning(data.warnings.join('; '));
      toast.success(`"${step1.name}" created successfully`);
      router.push(`/${orgSlug}/catalog`);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const sellingPrice = parseDecimal(step1.sellingPrice);
  const servings     = parseDecimal(step1.servings, 1);

  function canAdvance() {
    if (step === 0) return step1.name.trim().length > 0;
    return true;
  }

  function handleSubmit() {
    if (!step1.name.trim()) {
      toast.error('Menu item name is required');
      setStep(0);
      return;
    }
    if (sellingPrice <= 0) {
      toast.error('Selling price is required');
      setStep(0);
      return;
    }
    // Drop blank ingredient rows (no name and no SKU).
    const cleanIngredients = ingredients.filter(
      (r) => r.ingredient_name.trim() !== '' || r.ingredient_sku.trim() !== '',
    );
    // A recipe line must consume a positive quantity — the API rejects qty <= 0. Catch it here
    // with a precise message instead of letting the whole submit fail server-side.
    const missingQty = cleanIngredients.find((r) => !(r.qty > 0));
    if (missingQty) {
      toast.error(`Enter a quantity greater than 0 for "${missingQty.ingredient_name || missingQty.ingredient_sku}"`);
      setStep(1);
      return;
    }
    const missingUnit = cleanIngredients.find((r) => !r.unit.trim());
    if (missingUnit) {
      toast.error(`Choose a unit for "${missingUnit.ingredient_name || missingUnit.ingredient_sku}"`);
      setStep(1);
      return;
    }
    // A group nobody filled in is left out; one that is half done is pointed out.
    const groups = modifiers.filter((g) => g.name.trim() !== '' || g.options.some((o) => o.name.trim() !== ''));
    const problem = groups.map(groupProblem).find(Boolean);
    if (problem) {
      toast.error(problem);
      setStep(2);
      return;
    }

    const contentQtyNum = step1.contentQty !== '' ? parseFloat(step1.contentQty) || 0 : 0;
    compositeMenu.mutate({
      name:          step1.name.trim(),
      sku:           step1.sku.trim() || undefined,
      category_name: step1.categoryName.trim() || undefined,
      description:   step1.description.trim() || undefined,
      selling_price: sellingPrice,
      servings,
      usable_in_recipes: step1.usableInRecipes,
      unit_content_qty:  step1.usableInRecipes && contentQtyNum > 0 ? contentQtyNum : undefined,
      unit_content_uom:  step1.usableInRecipes && contentQtyNum > 0 ? step1.contentUom : undefined,
      target_margin_percent: step1.targetMargin ? parseDecimal(step1.targetMargin) : undefined,
      // Convert each line to the ingredient's base unit (e.g. 2.5 ml → 0.0025 L) so it stores
      // and costs correctly against the ingredient's per-base-unit cost.
      ingredients:   cleanIngredients.map((r) => {
        const { qty, unit } = ingredientLineForSubmit(r);
        return {
          ingredient_name: r.ingredient_name,
          ingredient_sku:  r.ingredient_sku || undefined,
          qty,
          unit,
          waste_percent:   r.waste_percent || 0,
          notes:           r.notes || undefined,
          // Derived per-base-unit EP cost plus the purchase pack as entered
          // (e.g. 52.50 per 500 ml) so auto-created ingredients record both.
          ...ingredientCostForSubmit(r),
        };
      }),
      modifiers:     groups.length > 0 ? groups.map(dishGroupInput) : undefined,
    });
  }

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-6">
      <div className="flex items-center gap-3">
        <button onClick={() => router.back()} className="text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <h1 className="text-xl font-bold">New Menu Item</h1>
      </div>

      <Card>
        <CardHeader>
          <StepIndicator current={step} />
        </CardHeader>
        <CardContent className="space-y-6">
          {step === 0 && <Step1 orgSlug={orgSlug} data={step1} onChange={setStep1} />}
          {step === 1 && (
            <Step2
              orgSlug={orgSlug}
              ingredients={ingredients}
              setIngredients={setIngredients}
              sellingPrice={sellingPrice}
              servings={servings}
            />
          )}
          {step === 2 && <Step3 orgSlug={orgSlug} modifiers={modifiers} setModifiers={setModifiers} />}

          <div className="flex items-center justify-between pt-2">
            <Button variant="outline" onClick={() => step > 0 ? setStep(step - 1) : router.back()}>
              <ArrowLeft className="h-4 w-4 mr-1.5" />
              {step === 0 ? 'Cancel' : 'Back'}
            </Button>
            {step < STEPS.length - 1 ? (
              <Button onClick={() => setStep(step + 1)} disabled={!canAdvance()}>
                Next <ArrowRight className="h-4 w-4 ml-1.5" />
              </Button>
            ) : (
              <Button onClick={handleSubmit} disabled={compositeMenu.isPending || !canAdvance()}>
                {compositeMenu.isPending ? 'Creating…' : 'Create Menu Item'}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
