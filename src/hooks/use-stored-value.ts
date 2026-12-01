import { useSyncExternalStore } from 'react';

type StorageArea = 'local' | 'session';

function subscribe(onChange: () => void) {
    window.addEventListener('storage', onChange);
    return () => window.removeEventListener('storage', onChange);
}

function read(area: StorageArea, key: string): string | null {
    try {
        return (area === 'local' ? localStorage : sessionStorage).getItem(key);
    } catch {
        return null;
    }
}

/**
 * A browser storage value read as an external store. The server render and hydration see
 * `serverValue` (null by default), then the client value, the same two passes as reading storage
 * in a mount effect, without a setState inside an effect. Writes from other tabs re-render the
 * reader; a write in this tab shows on the reader's next render.
 */
export function useStoredValue(area: StorageArea, key: string, serverValue: string | null = null): string | null {
    return useSyncExternalStore(subscribe, () => read(area, key), () => serverValue);
}
