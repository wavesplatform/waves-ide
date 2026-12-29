const webpack = require('webpack');
const CopyPlugin = require('copy-webpack-plugin');
const path = require('path');
const fs = require('fs');
const ForkTsCheckerWebpackPlugin = require('fork-ts-checker-webpack-plugin');
const { BundleAnalyzerPlugin } = require('webpack-bundle-analyzer');
const MiniCssExtractPlugin = require('mini-css-extract-plugin');

module.exports = (env = {}) => {
    const production = !!env.prod;
    const rideBundle = 'vendor/@waves/ride-js/dist/ride.min.js';

    return {
        entry: {app: './src/index.tsx'},
        mode: production ? 'production' : 'development',
        output: {
            filename: '[name].[contenthash].bundle.js',
            publicPath: '/',
            path: path.resolve(__dirname, 'dist'),
            clean: true
        },
        plugins: [
            new CopyPlugin({patterns: [
                {from: 'build'},
                {from: 'src/assets', to: 'assets'},
                {from: 'node_modules/@waves/ride-js/dist/ride.min.js', to: rideBundle}
            ]}),
            new webpack.ProvidePlugin({Buffer: ['buffer', 'Buffer']}),
            new ForkTsCheckerWebpackPlugin(),
            ...(production ? [new MiniCssExtractPlugin({filename: '[name].[contenthash].css'})] : []),
            ...(env.bundleAnalyze ? [new BundleAnalyzerPlugin()] : []),
            compiler => {
                compiler.hooks.thisCompilation.tap('IndexHtml', compilation => {
                    const template = path.resolve(__dirname, 'template.html');
                    compilation.fileDependencies.add(template);
                    compilation.hooks.processAssets.tap({
                        name: 'IndexHtml',
                        stage: webpack.Compilation.PROCESS_ASSETS_STAGE_SUMMARIZE
                    }, () => {
                        const files = compilation.entrypoints.get('app').getFiles();
                        const html = fs.readFileSync(template, 'utf8')
                            .replace(/<!-- production -->([\s\S]*?)<!-- end production -->/, production ? '$1' : '')
                            .replace('<!-- styles -->', files.filter(f => f.endsWith('.css'))
                                .map(f => `<link rel="stylesheet" href="${f}">`).join('\n'))
                            .replace('<!-- scripts -->', [rideBundle, ...files.filter(f => f.endsWith('.js'))]
                                .map(f => `<script src="${f}"></script>`).join('\n'));
                        compilation.emitAsset('index.html', new webpack.sources.RawSource(html));
                    });
                });
            }
        ],
        devtool: production ? false : 'eval',
        resolve: {
            extensions: ['.ts', '.tsx', '.js', '.json', '.jsx', '.css'],
            alias: {
                '@components': path.resolve(__dirname, './src/components'),
                '@services': path.resolve(__dirname, './src/services'),
                '@src': path.resolve(__dirname, './src'),
                '@stores': path.resolve(__dirname, './src/stores'),
                '@utils': path.resolve(__dirname, './src/utils')
            }
        },
        module: {
            rules: [
                {
                    test: /\.(png|jpg|svg|gif)$/,
                    type: 'asset',
                    parser: {dataUrlCondition: {maxSize: 1000}},
                    generator: {filename: 'assets/img/[name][ext]'}
                },
                {
                    test: /\.tsx?$/,
                    exclude: /node_modules/,
                    loader: 'ts-loader',
                    options: {transpileOnly: true}
                },
                {
                    test: /\.less$/,
                    use: [
                        production ? MiniCssExtractPlugin.loader : 'style-loader',
                        {
                            loader: 'css-loader',
                            options: {
                                modules: {namedExport: false, localIdentName: '[folder]__[local]--[hash:base64:5]'}
                            }
                        },
                        'less-loader'
                    ]
                },
                {
                    test: /\.css$/,
                    use: [
                        'style-loader',
                        {loader: 'css-loader', options: {importLoaders: 1}},
                        {loader: 'postcss-loader', options: {
                            postcssOptions: {plugins: [require('postcss-flexbugs-fixes')]}
                        }}
                    ]
                }
            ]
        },
        externals: {
            '@waves/ride-js': 'RideJS',
            'monaco-editor': 'monaco',
            'monaco-editor/esm/vs/editor/editor.api': 'monaco'
        },
        devServer: {
            hot: true,
            historyApiFallback: true,
            proxy: [{context: ['/api'], target: 'http://localhost:3000'}]
        }
    };
};
