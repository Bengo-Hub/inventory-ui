'use client';

import { Button, Card, CardContent, CardHeader, Input } from '@/components/ui/base';
import { ModifierGroupDialog } from '@/components/inventory/ModifierGroupDialog';
import { ModifierSetupDialog } from '@/components/inventory/ModifierSetupDialog';
import {
    useAttachModifierGroup,
    useDeleteModifierGroup,
    useModifierGroups,
    useModifierSetup,
    useSaveModifierSetup,
    useUpdateModifierGroup,
} from '@/hooks/use-modifiers';
import { usePermissions, P } from '@/hooks/usePermissions';
import type { AttachGroupResult, ModifierGroup, ModifierGroupPayload } from '@/lib/api/modifiers';
import { setsWithGroup, type GroupDraft } from '@/lib/modifier-draft';
import { DataTable } from '@bengo-hub/shared-ui-lib/data-table';
import { useDebouncedSearch } from '@bengo-hub/shared-ui-lib/search';
import { buildModifierColumns, ModifierOptionsPanel } from './modifier-columns';
import { Plus, Search, Settings2 } from 'lucide-react';
import { useParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { useResetPageOnChange } from '@/hooks/use-reset-page-on-change';
import { toast } from 'sonner';
import { apiErrorMessage } from '@/lib/api/error-message';

function ConfirmDeleteDialog({
    group,
    onConfirm,
    onCancel,
    isPending,
}: {
    group: ModifierGroup;
    onConfirm: () => void;
    onCancel: () => void;
    isPending: boolean;
}) {
    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
            <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" onClick={onCancel} />
            <div className="relative z-50 bg-background rounded-xl shadow-2xl p-6 max-w-sm w-full mx-4 space-y-4">
                <h3 className="font-semibold text-lg">Delete modifier group</h3>
                <p className="text-sm text-muted-foreground">
                    Delete <span className="font-medium text-foreground">{group.name}</span>
                    {group.item_name && <> from <span className="font-medium text-foreground">{group.item_name}</span></>}?
                    Its options go with it. This cannot be undone.
                </p>
                <div className="flex gap-3 pt-2">
                    <Button variant="outline" className="flex-1" onClick={onCancel} disabled={isPending}>Cancel</Button>
                    <Button variant="destructive" className="flex-1" onClick={onConfirm} disabled={isPending}>
                        {isPending ? 'Deleting...' : 'Delete'}
                    </Button>
                </div>
            </div>
        </div>
    );
}

/** Says how many dishes got the group and names the ones that kept their own. */
function reportAttached(result: AttachGroupResult) {
    const count = (n: number) => `${n} ${n === 1 ? 'dish' : 'dishes'}`;
    if (result.added.length > 0) toast.success(`Added to ${count(result.added.length)}`);
    if (result.skipped.length > 0) {
        const names = result.skipped.slice(0, 5).map((s) => s.name || s.sku || 'One dish').join(', ');
        const more = result.skipped.length > 5 ? ` and ${result.skipped.length - 5} more` : '';
        toast.warning(`${names}${more} left as before: ${result.skipped[0].reason || 'not added'}`);
    }
}

type OpenDialog = { editing: ModifierGroup | null; copyFrom: ModifierGroup | null };

export default function ModifiersPage() {
    const params = useParams();
    const orgSlug = params?.orgSlug as string;
    const { can } = usePermissions();
    // The box updates on every key; `search` (the debounced term) drives the request.
    const searchBox = useDebouncedSearch();
    const search = searchBox.term;
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(20);
    const [dialog, setDialog] = useState<OpenDialog | null>(null);
    const [setupOpen, setSetupOpen] = useState(false);
    const [pendingDelete, setPendingDelete] = useState<ModifierGroup | null>(null);

    const { data, isLoading, isError, refetch } = useModifierGroups(orgSlug, { search: search || undefined, page, limit: pageSize });
    const { data: setup } = useModifierSetup(orgSlug);
    const attachMutation = useAttachModifierGroup(orgSlug);
    const updateMutation = useUpdateModifierGroup(orgSlug);
    const deleteMutation = useDeleteModifierGroup(orgSlug);
    const setupMutation = useSaveModifierSetup(orgSlug);

    const paginatedItems = data?.data ?? [];
    const totalPages = Math.max(1, Math.ceil((data?.total ?? 0) / pageSize));

    useResetPageOnChange(setPage, [search, pageSize]);

    function handleUpdate(payload: ModifierGroupPayload) {
        if (!dialog?.editing) return;
        updateMutation.mutate(
            { id: dialog.editing.id, data: payload },
            {
                onSuccess: () => { toast.success('Modifier group saved'); setDialog(null); },
                onError: async (e) => { toast.error(await apiErrorMessage(e, 'The group could not be saved')); },
            },
        );
    }

    function handleAttach(itemIds: string[], group: ModifierGroupPayload, keep: GroupDraft | null) {
        attachMutation.mutate(
            { itemIds, group },
            {
                onSuccess: (result) => {
                    reportAttached(result);
                    setDialog(null);
                    if (!keep || !setup) return;
                    setupMutation.mutate(
                        { sets: setsWithGroup(setup.sets, keep) },
                        { onError: async (e) => { toast.error(await apiErrorMessage(e, 'The group was added, but not kept as a ready-made group')); } },
                    );
                },
                onError: async (e) => { toast.error(await apiErrorMessage(e, 'The group could not be added')); },
            },
        );
    }

    function executeDelete() {
        if (!pendingDelete) return;
        deleteMutation.mutate(pendingDelete.id, {
            onSuccess: () => { toast.success('Modifier group deleted'); setPendingDelete(null); },
            onError: async (e) => { toast.error(await apiErrorMessage(e, 'The group could not be deleted')); setPendingDelete(null); },
        });
    }

    const columns = useMemo(
        () =>
            buildModifierColumns({
                onEdit: (group) => setDialog({ editing: group, copyFrom: null }),
                onCopy: (group) => setDialog({ editing: null, copyFrom: group }),
                onDelete: setPendingDelete,
            }),
        [],
    );

    return (
        <div className="p-6 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight">Modifier Groups</h1>
                    <p className="text-muted-foreground mt-1">
                        What a customer can choose on a dish: how it is cooked, what it is served with, extras and what to leave out
                    </p>
                </div>
                <div className="flex gap-2">
                    {setup && can(P.VARIANTS_CHANGE) && (
                        <Button variant="outline" onClick={() => setSetupOpen(true)}>
                            <Settings2 className="h-4 w-4 mr-2" />
                            Names and docket words
                        </Button>
                    )}
                    <Button onClick={() => setDialog({ editing: null, copyFrom: null })}>
                        <Plus className="h-4 w-4 mr-2" />
                        Add Modifier Group
                    </Button>
                </div>
            </div>

            <Card>
                <CardHeader>
                    <div className="relative flex-1">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                        <Input
                            placeholder="Search by group or dish..."
                            {...searchBox.inputProps}
                            className="pl-10"
                        />
                    </div>
                </CardHeader>
                <CardContent className="p-0">
                    <div className="px-2 pb-2">
                        <DataTable<ModifierGroup>
                            columns={columns}
                            rows={paginatedItems}
                            rowKey={(g) => g.id}
                            loading={isLoading}
                            loadingRows={8}
                            error={isError}
                            onRetry={() => refetch()}
                            renderExpanded={(group) => <ModifierOptionsPanel group={group} />}
                            emptyState={
                                <>
                                    <p className="text-muted-foreground">No modifier groups found</p>
                                    <p className="text-xs text-muted-foreground mt-1">
                                        Add a group such as Cooking style to the dishes that offer it
                                    </p>
                                </>
                            }
                            storageKey="modifiers-col-prefs"
                            page={page}
                            totalPages={totalPages}
                            onPageChange={setPage}
                            total={data?.total}
                            pageSize={pageSize}
                            onPageSizeChange={setPageSize}
                        />
                    </div>
                </CardContent>
            </Card>

            {dialog && (
                <ModifierGroupDialog
                    orgSlug={orgSlug}
                    setup={setup}
                    editing={dialog.editing}
                    copyFrom={dialog.copyFrom}
                    isPending={updateMutation.isPending || attachMutation.isPending}
                    onUpdate={handleUpdate}
                    onAttach={handleAttach}
                    onClose={() => setDialog(null)}
                />
            )}

            {setupOpen && setup && (
                <ModifierSetupDialog orgSlug={orgSlug} setup={setup} onClose={() => setSetupOpen(false)} />
            )}

            {pendingDelete && (
                <ConfirmDeleteDialog
                    group={pendingDelete}
                    onConfirm={executeDelete}
                    onCancel={() => setPendingDelete(null)}
                    isPending={deleteMutation.isPending}
                />
            )}
        </div>
    );
}
