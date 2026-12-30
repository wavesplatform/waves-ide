import { getContainer } from './run';
import type { TSeedTypes } from '@waves/waves-transactions';
import augment, { IAugmentOptions } from '@waves/js-test-env/augment';
import { Console } from '..';
import bindKeeper from '@utils/bindKeeper';
import envFuncsSchema from '@src/json-data/envFunctions.json';
import { transactionExplorerUrl } from '@utils';

export const updateIFrameEnv = (env: any) => {
    try {
        const iframeWindow = getContainer().contentWindow;
        iframeWindow['env'] = env;
    } catch (e) {
        console.error(e);
    }
};

export const bindAPItoIFrame = (console: Console, frame: any) => {
    try {
        const iframeWindow = frame.contentWindow;
        bindKeeper(iframeWindow);
        iframeWindow.deploy = getDeployFunc(iframeWindow);
        iframeWindow.help = getHelpFunc(iframeWindow);
        augment(iframeWindow, {broadcastWrapper: broadcastWrapper(console)});
    } catch (e) {
        console.error(e);
    }
};


const getDeployFunc = (iframeWindow: any) =>
    async (params?: { fee?: number, senderPublicKey?: string, script?: string }, seed?: TSeedTypes) => {
        let txParams = {additionalFee: 400000, script: iframeWindow.compile(iframeWindow.contract(), 3), ...params};

        const setScriptTx = iframeWindow['setScript'](txParams, seed);
        return iframeWindow['broadcast'](setScriptTx);
    };

const getHelpFunc = (iframeWindow: any) => (func?: Function) => {
    let aliases = Object.keys(iframeWindow)
        .filter(key => typeof func === 'undefined' || func === iframeWindow[key]);

    return (envFuncsSchema).filter(({name}) => aliases.includes(name))
        .sort((a, b) => (b.name === 'help' || a.name > b.name) ? 1 : -1);
};

const broadcastWrapper = (console: Console): NonNullable<IAugmentOptions['broadcastWrapper']> => f =>
    async (tx, apiBaseParam, requestOptions) => {
        const res = await f(tx, apiBaseParam, requestOptions);
        if (!apiBaseParam || !('id' in res) || typeof res.id !== 'string') return res;

        try {
            const href = await transactionExplorerUrl(apiBaseParam, res.id);
            if (href) console.push({
                html: true,
                value: `<a rel="noopener noreferrer" href="${href}" target="_blank">View transaction in Waves Explorer</a>`,
                type: 'log',
            });
        } catch (error) {
            window.console.warn('Could not create transaction link', error);
        }
        return res;
    };
