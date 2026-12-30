import axios from 'axios';
import { libs } from '@waves/waves-transactions';
import { NETWORKS } from '../constants';

const getNetworkByte = (apiBase: string): Promise<string | undefined> => {
    return axios.get('addresses', {baseURL: apiBase})
        .then(res => {
            const address = res.data[0];

            const byte = libs.marshall.serializePrimitives.BASE58_STRING(address)[1];

            return String.fromCharCode(byte);
        })
        .catch(() => {
            return undefined
        })
};

export async function transactionExplorerUrl(apiBase: string, id: string) {
    const networks = Object.values(NETWORKS);
    const url = new URL(apiBase).href;
    let network = networks.find(n => new URL(n.url).href === url);
    if (!network) {
        const chainId = await getNetworkByte(apiBase);
        network = networks.find(n => n.chainId === chainId);
    }
    return network && network.explorer + '/tx/' + encodeURIComponent(id);
}

export { getNetworkByte };
