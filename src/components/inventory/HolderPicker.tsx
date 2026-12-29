'use client';

import { useHolders } from '@/hooks/useAssets';
import { assetsApi, type HolderOption } from '@/lib/api/assets';
import { SearchableCombobox } from '@bengo-hub/shared-ui-lib/combobox';

interface Props {
    org: string;
    /** Employee id, or the value of one of `extra`. */
    value: string;
    onChange: (id: string) => void;
    /** Choices that are not a person, listed first (e.g. "Nobody, back in the store"). */
    extra?: { value: string; label: string }[];
    placeholder?: string;
}

const toOption = (h: HolderOption) => ({ value: h.id, label: h.name, hint: h.employee_number });

/**
 * Picks the member of staff who holds an asset. The staff list belongs to HR, so without HR in the
 * plan only the extra choices are left; a screen hides its field with `useHolders().data?.available`.
 */
export function HolderPicker({ org, value, onChange, extra = [], placeholder = 'Nobody' }: Props) {
    const { data, isError } = useHolders(org);
    return (
        <SearchableCombobox
            options={[...extra, ...(data?.data ?? []).map(toOption)]}
            value={value}
            onChange={(v) => onChange(v)}
            onRemoteSearch={async (q, ctx) => (await assetsApi.holders(org, { q }, ctx?.signal)).data.map(toOption)}
            placeholder={placeholder}
            searchPlaceholder="Search staff by name or number…"
            emptyText={isError ? 'The staff list did not load.' : 'No staff found.'}
            errorText="The staff list did not load."
            clearable
        />
    );
}
