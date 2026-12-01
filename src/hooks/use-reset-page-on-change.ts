import { useState } from 'react';

/**
 * Sends a paged list back to page 1 whenever one of its filters changes.
 *
 * React's "adjusting some state when a prop changes" pattern: the last seen filter values live in
 * state and the reset happens during render, so the list never renders a frame on a stale page.
 * Filters are compared by value (JSON), so a date range object rebuilt with the same dates does
 * not reset the page.
 */
export function useResetPageOnChange(setPage: (page: number) => void, filters: readonly unknown[]): void {
    const key = JSON.stringify(filters);
    const [seenKey, setSeenKey] = useState(key);
    if (seenKey !== key) {
        setSeenKey(key);
        setPage(1);
    }
}
