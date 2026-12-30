import { apiClient } from './client';

/* ── Types (aligned to inventory-api modifiers module) ─────────────── */

export interface ModifierOption {
    id?: string;
    group_id?: string;
    name: string;
    /** Inventory item SKU deducted when this option is sold (a linked accompaniment /
     *  add-on). A linked RECIPE item deducts its own BOM ingredients. */
    sku?: string;
    price_adjustment: number;
    /** How much of `sku` ONE selection consumes (default 1 natural unit). */
    deduction_qty?: number;
    deduction_unit?: string;
    is_default: boolean;
    is_active: boolean;
    display_order?: number;
}

export interface ModifierGroup {
    id: string;
    item_id: string;
    item_name?: string;
    item_sku?: string;
    name: string;
    /** What the group is for: preparation, accompaniment, choice, extra or removal. */
    kind?: string;
    /** The company's name for the kind, e.g. "Cooking style". */
    kind_label?: string;
    /** False when the kind was read from the group's name because nobody chose one. */
    kind_chosen?: boolean;
    /** Words printed in front of the chosen options, e.g. "With". */
    line_label?: string;
    min_selections: number;
    max_selections: number;
    is_required: boolean;
    display_order?: number;
    options: ModifierOption[];
    created_at?: string;
    updated_at?: string;
}

/** A kind of modifier group with the company's own words for it. */
export interface ModifierKind {
    code: string;
    label: string;
    /** Printed in front of the chosen options on dockets, bills and receipts. */
    line_prefix: string;
    help?: string;
}

/** A ready-made group that can be added to many dishes at once. */
export interface ModifierSet {
    code: string;
    name: string;
    kind: string;
    is_required: boolean;
    min_selections: number;
    max_selections: number;
    options: {
        name: string;
        sku?: string;
        price_adjustment?: number;
        deduction_qty?: number;
        deduction_unit?: string;
        is_default?: boolean;
    }[];
}

export interface ModifierSetup {
    kinds: ModifierKind[];
    sets: ModifierSet[];
}

/** What to save. A list that is sent replaces the company's own; an empty one goes back to the
 *  standard list. */
export interface ModifierSetupChange {
    kinds?: Pick<ModifierKind, 'code' | 'label' | 'line_prefix'>[];
    sets?: ModifierSet[];
}

export interface ModifierOptionPayload {
    /** Keeps a saved option; without it the name decides which option is meant. */
    id?: string;
    name: string;
    sku?: string;
    price_adjustment: number;
    deduction_qty?: number;
    deduction_unit?: string;
    is_default: boolean;
    is_active: boolean;
    display_order?: number;
}

export interface ModifierGroupPayload {
    name: string;
    kind?: string;
    min_selections: number;
    max_selections: number;
    is_required: boolean;
    /** The group's full option list. Saved options that are not in it are removed. */
    options: ModifierOptionPayload[];
}

export interface AttachedDish {
    item_id: string;
    name?: string;
    sku?: string;
    reason?: string;
}

export interface AttachGroupResult {
    added: AttachedDish[];
    /** Dishes left as they were, with the reason. */
    skipped: AttachedDish[];
}

export interface ModifierGroupListParams {
    search?: string;
    page?: number;
    limit?: number;
}

export interface PaginatedModifierGroups {
    data: ModifierGroup[];
    total: number;
    page: number;
    limit: number;
    hasMore: boolean;
}

/* ── API Functions ─────────────────────────────────────────────────── */

export function fetchModifierGroups(orgSlug: string, params?: ModifierGroupListParams, signal?: AbortSignal): Promise<PaginatedModifierGroups> {
    return apiClient.get<PaginatedModifierGroups>(`/api/v1/${orgSlug}/inventory/modifier-groups`, params, { signal });
}

export function fetchModifierGroup(orgSlug: string, id: string) {
    return apiClient.get<ModifierGroup>(`/api/v1/${orgSlug}/inventory/modifier-groups/${id}`);
}

/** Adds one group to one or many dishes. A dish that has a group of that name keeps its own. */
export function attachModifierGroup(orgSlug: string, itemIds: string[], group: ModifierGroupPayload) {
    return apiClient.post<AttachGroupResult>(`/api/v1/${orgSlug}/inventory/modifier-groups/attach`, { item_ids: itemIds, group });
}

export function updateModifierGroup(orgSlug: string, id: string, data: ModifierGroupPayload) {
    return apiClient.put<ModifierGroup>(`/api/v1/${orgSlug}/inventory/modifier-groups/${id}`, data);
}

export function deleteModifierGroup(orgSlug: string, id: string) {
    return apiClient.delete<void>(`/api/v1/${orgSlug}/inventory/modifier-groups/${id}`);
}

export function fetchModifierSetup(orgSlug: string) {
    return apiClient.get<ModifierSetup>(`/api/v1/${orgSlug}/inventory/modifier-setup`);
}

export function saveModifierSetup(orgSlug: string, change: ModifierSetupChange) {
    return apiClient.put<ModifierSetup>(`/api/v1/${orgSlug}/inventory/modifier-setup`, change);
}
