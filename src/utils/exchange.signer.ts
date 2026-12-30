import { TTx } from '@waves/waves-transactions';
import { Signer } from '@waves/signer';
import { ProviderWeb } from '@waves.exchange/provider-web';
import { range } from './range';
import { NETWORKS } from '@src/constants';

export async function signViaExchange(tx: TTx, NODE_URL: string, proofN = 0) {
    const signer = new Signer({NODE_URL});
    const clientOrigin = clientOriginMap[NODE_URL];
    if (!clientOrigin) throw 'Unfortunately, Exchange does not support this network at this time.';

    await signer.setProvider(new ProviderWeb(clientOrigin));

    if (tx.type !== 4 && tx.type !== 7 && tx.type !== 11 && tx.type !== 15 && tx.type !== 16) {
        // if (tx.type === 13) {
        const signedTx = await signer.batch([{...tx, proofs: []} as any]).sign() as any;
        if (signedTx && 'proofs' in signedTx && signedTx.proofs.length > 0) {
            const signature = signedTx.proofs[0];
            let newProofs = [...tx.proofs];
            if (proofN + 1 > tx.proofs.length) {
                newProofs.push(...range(0, proofN + 1 - tx.proofs.length).map(_ => ''));
            }
            newProofs[proofN] = signature;
            newProofs = newProofs.map(proof => proof == null ? '' : proof);
            const result = {...signedTx, ...tx, proofs: newProofs};
            return result as any;
        }

    } else {
        throw 'unsupported transaction type';
    }
    throw 'transaction is not signed';
}


const clientOriginMap = {
    [NETWORKS.MAINNET.url]: 'https://wx.network/signer/',
    [NETWORKS.STAGENET.url]: 'https://stagenet.waves.exchange/signer/',
    [NETWORKS.TESTNET.url]: 'https://testnet.wx.network/signer/',
};
