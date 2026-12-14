'use client';

/**
 * Approver signatures (2026-12-14).
 *
 * auth-api keeps one saved signature per user, shared by every Codevertex app. When someone
 * approves, inventory-api keeps a fixed copy of that saved signature on the approval and prints it
 * on the documents. Here I only make sure the approver has one: the approve dialogs show it ("this
 * signature will be attached") or ask for it once and save it to the account before approving.
 * An approval is never blocked by it: without a signature it goes ahead and the line prints blank.
 *
 * A PIN desk session holds an inventory terminal token, not an auth-api token, so none of this
 * shows there.
 */

import { useCallback, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
    SavedSignatureField,
    SignatureRequestPrompt,
    useMySignature,
    type SignatureApiConfig,
    type SignatureCaptureValue,
} from '@bengo-hub/shared-ui-lib/signature';
import { Button } from '@/components/ui/base';
import { apiClient } from '@/lib/api/client';
import { isTerminalSession } from '@/lib/auth/session-kind';
import { usePermissions, P } from '@/hooks/usePermissions';
import { useAuthStore } from '@/store/auth';

const AUTH_API_BASE =
    process.env.NEXT_PUBLIC_AUTH_API_URL || process.env.NEXT_PUBLIC_SSO_URL || 'https://sso.codevertexafrica.com';

/** The shared signature components' config for the signed-in user, or null on a PIN desk or when
 *  signed out. */
export function useSignatureApi(): SignatureApiConfig | null {
    const userId = useAuthStore((s) => s.user?.id ?? null);
    const accessToken = useAuthStore((s) => s.session?.accessToken ?? null);
    const terminal = isTerminalSession(accessToken);
    return useMemo(() => {
        if (!userId || terminal) return null;
        return {
            authApiBase: AUTH_API_BASE,
            // The API client holds the live token in both the stored and the cookie session.
            getAccessToken: () => apiClient.getAccessToken(),
            userKey: userId,
        };
    }, [userId, terminal]);
}

// Placeholder config so the hook order stays fixed when signatures are not available; the queries
// stay disabled.
const DISABLED_API: SignatureApiConfig = { authApiBase: AUTH_API_BASE, getAccessToken: () => null };

export interface ApprovalSignatureState {
    api: SignatureApiConfig | null;
    value: SignatureCaptureValue | null;
    setValue: (v: SignatureCaptureValue | null) => void;
    /** Saves a newly drawn or uploaded signature to the account (when the approver chose to) so
     *  inventory-api can attach it. Never throws: a failed save only warns. */
    commit: () => Promise<void>;
    reset: () => void;
}

/** State for one approve dialog. Call commit() just before sending the approval. */
export function useApprovalSignature(): ApprovalSignatureState {
    const api = useSignatureApi();
    const [value, setValue] = useState<SignatureCaptureValue | null>(null);
    const { save } = useMySignature({ ...(api ?? DISABLED_API), enabled: !!api, withImage: false });

    const commit = useCallback(async () => {
        if (!api || !value?.dataUrl || !value.saveToProfile) return;
        try {
            await save(value.dataUrl);
        } catch {
            toast.warning('Your signature could not be saved, so this approval goes ahead without it.');
        }
    }, [api, value, save]);

    const reset = useCallback(() => setValue(null), []);
    return { api, value, setValue, commit, reset };
}

/** The signature block of an approve dialog: the saved signature that will be attached, or a pad to
 *  sign once. Renders nothing on a PIN desk. */
export function ApprovalSignatureField({ signature, disabled }: { signature: ApprovalSignatureState; disabled?: boolean }) {
    if (!signature.api) return null;
    return (
        <div className="space-y-1.5">
            <SavedSignatureField
                {...signature.api}
                mode="capture"
                label="Your signature"
                defaultSaveToProfile
                disabled={disabled}
                onChange={signature.setValue}
            />
            <p className="text-xs text-muted-foreground">
                The signature saved on your account is attached to this approval and printed on its documents.
                Without one the approval still goes ahead and the signature line is left blank.
            </p>
        </div>
    );
}

/**
 * For pages whose Approve is a single button (requisitions, purchase returns, stock counts, asset
 * transfers). run(approve) approves straight away when the user already has a saved signature (it
 * is attached), or when the lookup is not available. Without one it first opens a small dialog to
 * sign once; the approval then goes ahead with or without a signature. Render `dialog` once on the
 * page.
 */
export function useSignOnce() {
    const api = useSignatureApi();
    const { exists, isLoading, error } = useMySignature({ ...(api ?? DISABLED_API), enabled: !!api, withImage: false });
    const signature = useApprovalSignature();
    const [pending, setPending] = useState<(() => void) | null>(null);
    const [busy, setBusy] = useState(false);

    // run is stable and reads the latest lookup through a ref, so pages may capture it in memoised
    // table columns.
    const latest = useRef({ api, isLoading, error, exists });
    latest.current = { api, isLoading, error, exists };
    const run = useCallback((approve: () => void) => {
        const s = latest.current;
        if (!s.api || s.isLoading || s.error || s.exists) {
            approve();
            return;
        }
        setPending(() => approve);
    }, []);

    const close = () => {
        setPending(null);
        signature.reset();
    };

    const dialog = pending ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
            <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" onClick={busy ? undefined : close} />
            <div className="relative z-50 w-full max-w-md mx-4 rounded-xl border border-border bg-card shadow-lg p-6 space-y-4">
                <h2 className="text-lg font-semibold">Sign this approval</h2>
                <p className="text-sm text-muted-foreground">
                    You have no saved signature yet. Sign once and it is saved to your account for every approval after this one.
                </p>
                <ApprovalSignatureField signature={signature} disabled={busy} />
                <div className="flex gap-3 pt-2">
                    <Button type="button" variant="outline" className="flex-1" disabled={busy} onClick={close}>
                        Cancel
                    </Button>
                    <Button
                        type="button"
                        className="flex-1"
                        disabled={busy}
                        onClick={async () => {
                            const approve = pending;
                            setBusy(true);
                            try {
                                await signature.commit();
                            } finally {
                                setBusy(false);
                                close();
                            }
                            approve();
                        }}
                    >
                        Approve
                    </Button>
                </div>
            </div>
        </div>
    ) : null;

    return { run, dialog, hasSignature: !!api && exists };
}

/** Asks approvers once for a signature. Mounted in the app shell. */
export function ApproverSignaturePrompt() {
    const api = useSignatureApi();
    const { canAny } = usePermissions();
    const isApprover = canAny([P.APPROVALS_CHANGE, P.APPROVALS_MANAGE, P.STOCK_COUNT_APPROVE]);
    if (!api) return null;
    return (
        <SignatureRequestPrompt
            {...api}
            enabled={isApprover}
            description="Your signature is printed on the documents you approve. Save it once and every Codevertex app uses it."
        />
    );
}

/** Profile card: view, replace or delete the saved signature. */
export function MySignatureCard() {
    const api = useSignatureApi();
    if (!api) {
        return (
            <p className="text-sm text-muted-foreground">
                Sign in with your own account (not a PIN desk) to manage your signature.
            </p>
        );
    }
    return (
        <SavedSignatureField
            {...api}
            mode="manage"
            onSaved={() => toast.success('Signature saved')}
            onDeleted={() => toast.success('Signature deleted')}
            onError={(message) => toast.error(message)}
        />
    );
}
