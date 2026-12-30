import { fetchBalance, fetchScriptInfo } from '@waves/node-api-js/cjs/api-node/addresses';
import { broadcast } from '@waves/node-api-js/cjs/api-node/transactions';

export type SignedTx = Parameters<typeof broadcast>[1] & { id: string };

export function nodeErrorMessage(error: unknown): string {
    if (error instanceof Error) return error.message;
    if (typeof error === 'string') return error;
    if (error && typeof error === 'object') {
        const {tx, ...details} = error as Record<string, unknown>;
        return JSON.stringify(details);
    }
    return String(error);
}

export async function broadcastBatch(url: string, transactions: SignedTx[], options?: RequestInit) {
    const results = await Promise.allSettled(transactions.map(async tx => {
        const result = await broadcast(url, tx, options);
        if (!result?.id || 'error' in result) throw result || new Error('Empty broadcast response');
        return result.id;
    }));
    const ids: string[] = [];
    const errors: string[] = [];
    results.forEach((result, index) => {
        if (result.status === 'fulfilled') ids.push(result.value);
        else errors.push(`${transactions[index].id}: ${nodeErrorMessage(result.reason)}`);
    });
    return {ids, errors};
}

export function pollAccounts<T extends {address: string}>(
    accounts: T[], url: string, options: RequestInit,
    update: (account: T, balance: number, scripted: boolean) => void
) {
    const controller = new AbortController();
    const request = {...options, signal: controller.signal};
    let timeout: ReturnType<typeof setTimeout>;

    async function poll() {
        try {
            for (const account of accounts) {
                if (controller.signal.aborted) return;
                try {
                    const [{balance}, {script}] = await Promise.all([
                        fetchBalance(url, account.address, request),
                        fetchScriptInfo(url, account.address, request)
                    ]);
                    // A low-complexity verifier can have zero extra fee.
                    if (!controller.signal.aborted) update(account, Number(balance), Boolean(script));
                } catch (error) {
                    if (!controller.signal.aborted) console.error(error);
                }
            }
        } finally {
            if (!controller.signal.aborted) timeout = setTimeout(poll, 20000);
        }
    }

    poll();
    return () => {
        controller.abort();
        clearTimeout(timeout);
    };
}
