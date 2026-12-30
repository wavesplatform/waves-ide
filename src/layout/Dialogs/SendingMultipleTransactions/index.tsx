import React, { useState } from 'react';
import Button from '@components/Button';
import styles from '@src/layout/Dialogs/SendingMultipleTransactions/styles.less';
import Dialog from '@src/components/Dialog';
import Checkbox from '@components/Checkbox';
import { broadcastBatch, SignedTx } from '@utils/nodeRequests';
import { SuccessMessage } from '@src/layout/Dialogs/TransactionSigning/SuccessMessage';
import { inject, observer } from 'mobx-react';
import { NotificationsStore, SettingsStore, Node } from '@stores';

interface IProps {
    transactions: SignedTx[],
    visible: boolean,
    handleClose: () => void,
    networkOptions: {
        nodeRequestOptions: RequestInit | undefined,
        defaultNode: Node
    },
    notificationsStore?: NotificationsStore,
    settingsStore?: SettingsStore
}

interface IState {
    selectedTxs: Record<string, SignedTx>;
    publishing: boolean;
}

@inject('notificationsStore')
@observer
export class SendingMultipleTransactions extends React.Component<IProps, IState> {
    state: IState = {
        selectedTxs: {},
        publishing: false
    };

    private handleSelectTx = (tx: SignedTx) => {
        const selectedTxs = {...this.state.selectedTxs};
        if (selectedTxs[tx.id]) delete selectedTxs[tx.id];
        else selectedTxs[tx.id] = tx;
        this.setState({selectedTxs});
    };

    showMessage = (data: JSX.Element | string, opts = {}) =>
        this.props.notificationsStore!.notify(data, {closable: true, duration: 10, ...opts});


    sendTxs = async () => {
        if (this.state.publishing) return;
        const {defaultNode, nodeRequestOptions} = this.props.networkOptions;
        this.setState({publishing: true});
        try {
            const {ids, errors} = await broadcastBatch(defaultNode.url, Object.values(this.state.selectedTxs), nodeRequestOptions);
            if (ids.length) this.showMessage(<SuccessMessage id={ids} node={defaultNode}/>, {type: 'success'});
            errors.forEach(message => this.showMessage(message, {type: 'error'}));
        } finally {
            this.setState({publishing: false});
        }
    };

    render() {
        return <Dialog
            width={760}
            title="Select transactions for publish"
            footer={<>
                <Button className={styles.btn} onClick={this.props.handleClose}>Cancel</Button>
                <Button
                    className={styles.btn}
                    disabled={this.state.publishing || !Object.keys(this.state.selectedTxs).length}
                    onClick={this.sendTxs}
                    type="action-blue">
                    Publish
                </Button>
            </>}
            onClose={this.props.handleClose}
            visible={this.props.visible}
            className={styles.root}
        >
            <div className={styles.content}>
                {this.props.transactions.map((transaction, i) => <TransactionItem transaction={transaction}
                                                                                  index={i}
                                                                                  handleSelectTx={this.handleSelectTx}
                                                                                  key={transaction.id}/>)}
            </div>
        </Dialog>;
    }
}

interface ITransactionProps {
    transaction: SignedTx;
    index: number;
    handleSelectTx: (tx: SignedTx) => void;
}

const TransactionItem: React.FC<ITransactionProps> = (props) => {
    const {transaction, index, handleSelectTx} = props;
    const [isSelected, setIsSelected] = useState(false);

    const handleSelect = () => {
        setIsSelected(!isSelected);
        handleSelectTx(transaction);
    };

    return <div className={styles.transaction_item}>
        <div className={styles.transaction_index}>
            {index + 1}
        </div>
        <Checkbox selected={isSelected} onSelect={handleSelect}/>
        <div className={styles.transaction_id} onClick={handleSelect}>
            {transaction.id}
        </div>
    </div>;
};
