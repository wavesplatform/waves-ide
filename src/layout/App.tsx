import React, { useEffect } from 'react';
import { Redirect, Route, Router } from 'react-router-dom';
import { inject, observer } from 'mobx-react';
import { History } from 'history';
import Footer from './Footer';
import Main from './Main';
import Bottom from './Bottom';
import SidePanel from './SidePanel';
import { FILE_TYPE, FilesStore, SettingsStore, NewsStore } from '@stores';
import styles from './styles.less';
import { version } from '@waves/ride-js';
import { isDepricatedHost } from '@utils/hosts';

const TransactionSigningDialog = React.lazy(() => import('./Dialogs/TransactionSigning'));
const SettingsDialog = React.lazy(() => import('./Dialogs/SettingsDialog'));
const ImportAccountDialog = React.lazy(() => import('./Dialogs/ImportAccountDialog'));
const MigrationDialog = React.lazy(() => import('@src/layout/Dialogs/MigrationDialog'));
const ImportStateDialog = React.lazy(() => import('@src/layout/Dialogs/ImportStateDialog'));
const NewsPanel = React.lazy(() => import('@components/NewsPanel'));

interface IInjectedProps {
    history: History
    filesStore?: FilesStore
    settingsStore?: SettingsStore
    newsStore?: NewsStore
}

@inject('filesStore', 'settingsStore', 'newsStore')
@observer
export default class App extends React.Component<IInjectedProps> {
    private handleExternalCommand(e: any) {
        const data = e.data;
        if (data.command === 'CREATE_NEW_CONTRACT') {
            this.props.filesStore!.createFile({
                type: data.fileType || FILE_TYPE.RIDE,
                content: data.code,
                name: data.label
            }).then(() => e.source.postMessage({command: data.command, status: 'OK'}, e.origin));
        }
    }

    componentDidMount() {
        // Bind external command
        window.addEventListener('message', this.handleExternalCommand.bind(this));

        console.log(`RIDE compiler version: ${version}`);
    }

    componentWillUnmount() {
        window.removeEventListener('message', this.handleExternalCommand.bind(this));
    }

    render() {
        const { newsStore } = this.props

        return (
            <ThemeHandler theme={this.props.settingsStore!.theme}>
                <Router history={this.props.history}>
                    <div className={styles.layout}>
                        <div className={styles.sideAndMain}>
                            <SidePanel storeKey="explorer" resizeSide="right" closedSize={24} minSize={225}/>
                            <Main/>
                        </div>
                        <Bottom storeKey="repl" resizeSide="top" closedSize={48} minSize={200}/>
                        <Footer/>

                        <React.Suspense fallback={null}>
                            {isDepricatedHost && <MigrationDialog/>}
                            {newsStore?.isNewsPanelVisible && <NewsPanel/>}
                            <Route path="/settings" component={SettingsDialog}/>
                            <Route path="/importState" render={props => this.props.settingsStore!.importStorageData
                                ? <ImportStateDialog {...props}/>
                                : <Redirect to="/"/>}/>
                            <Route path="/signer" component={TransactionSigningDialog}/>
                            <Route path="/importAccount" component={ImportAccountDialog}/>
                        </React.Suspense>
                    </div>
                </Router>
            </ThemeHandler>
        );
    }
}

interface IThemeHandlerProps {
    theme: string
}

const ThemeHandler: React.FC<IThemeHandlerProps> = (props) => {
    useEffect(() => document.documentElement.setAttribute('data-theme', props.theme));
    return <>{props.children}</>;
};

