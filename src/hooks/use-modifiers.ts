'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
    attachModifierGroup,
    fetchModifierGroups,
    fetchModifierGroup,
    fetchModifierSetup,
    saveModifierSetup,
    updateModifierGroup,
    deleteModifierGroup,
    type ModifierGroup,
    type ModifierGroupPayload,
    type ModifierGroupListParams,
    type ModifierSetup,
    type ModifierSetupChange,
    type PaginatedModifierGroups,
} from '@/lib/api/modifiers';

const MODIFIERS_KEY = 'modifier-groups';
const SETUP_KEY = 'modifier-setup';

const EMPTY_MODIFIER_GROUPS: PaginatedModifierGroups = { data: [], total: 0, page: 1, limit: 20, hasMore: false };

export function useModifierGroups(orgSlug: string, params?: ModifierGroupListParams) {
    return useQuery<PaginatedModifierGroups>({
        queryKey: [MODIFIERS_KEY, orgSlug, params],
        queryFn: ({ signal }) => fetchModifierGroups(orgSlug, params, signal),
        enabled: !!orgSlug,
        // Keep the previous page while a new search loads; empty only on the first load.
        placeholderData: (previous) => previous ?? EMPTY_MODIFIER_GROUPS,
    });
}

export function useModifierGroup(orgSlug: string, id: string) {
    return useQuery<ModifierGroup>({
        queryKey: [MODIFIERS_KEY, orgSlug, id],
        queryFn: () => fetchModifierGroup(orgSlug, id),
        enabled: !!orgSlug && !!id,
    });
}

export function useAttachModifierGroup(orgSlug: string) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ itemIds, group }: { itemIds: string[]; group: ModifierGroupPayload }) =>
            attachModifierGroup(orgSlug, itemIds, group),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: [MODIFIERS_KEY] });
        },
    });
}

export function useUpdateModifierGroup(orgSlug: string) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ id, data }: { id: string; data: ModifierGroupPayload }) =>
            updateModifierGroup(orgSlug, id, data),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: [MODIFIERS_KEY] });
        },
    });
}

export function useDeleteModifierGroup(orgSlug: string) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (id: string) => deleteModifierGroup(orgSlug, id),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: [MODIFIERS_KEY] });
        },
    });
}

/** The kinds of groups with the company's words, and its ready-made groups. */
export function useModifierSetup(orgSlug: string) {
    return useQuery<ModifierSetup>({
        queryKey: [SETUP_KEY, orgSlug],
        queryFn: () => fetchModifierSetup(orgSlug),
        enabled: !!orgSlug,
        staleTime: 5 * 60_000,
    });
}

export function useSaveModifierSetup(orgSlug: string) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (change: ModifierSetupChange) => saveModifierSetup(orgSlug, change),
        onSuccess: (setup) => {
            queryClient.setQueryData([SETUP_KEY, orgSlug], setup);
            // The list shows the names of the kinds.
            queryClient.invalidateQueries({ queryKey: [MODIFIERS_KEY] });
        },
    });
}
