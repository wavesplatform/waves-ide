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

    // These are built separately and copied into the app distribution.
    const standaloneLimits = new Map([
        ['editor.bundle.js', 2500],
        ['ts.worker.bundle.js', 3500],
        ['css.worker.bundle.js', 640],
        ['html.worker.bundle.js', 440],
        ['json.worker.bundle.js', 220],
        ['editor.worker.bundle.js', 100],
        ['ride-language.bundle.js', 64],
        [rideBundle, 2900],
        ['mocha.js', 180]
    ]);

    return {
        entry: {app: './src/index.tsx'},
        mode: production ? 'production' : 'development',
        output: {
            // The independently bundled Monaco runtime shares this page.
            uniqueName: 'wavesIdeApp',
            filename: '[name].[contenthash].bundle.js',
            publicPath: '/',
            path: path.resolve(__dirname, 'dist'),
            clean: true
        },
        performance: {
            maxAssetSize: 640 * 1024,
            maxEntrypointSize: 3 * 1024 * 1024,
            assetFilter: name => !standaloneLimits.has(name) && !name.endsWith('.map')
        },
        optimization: production ? {
            runtimeChunk: 'single',
            splitChunks: {
                cacheGroups: {
                    vendors: {
                        test: /[\\/]node_modules[\\/]/,
                        chunks: 'initial',
                        name: 'vendors',
                        // Split by source size before minification.
                        minSize: 128 * 1024,
                        maxSize: 1536 * 1024,
                        priority: 10
                    }
                }
            }
        } : {},
        plugins: [
            new CopyPlugin({patterns: [
                {from: 'build'},
                {from: 'src/assets', to: 'assets'},
                {from: require.resolve('@waves/ride-js/dist/ride.min.js'), to: rideBundle}
            ]}),
            new webpack.ProvidePlugin({Buffer: ['buffer', 'Buffer']}),
            new ForkTsCheckerWebpackPlugin(),
            ...(production ? [new MiniCssExtractPlugin({filename: '[name].[contenthash].css'})] : []),
            ...(env.bundleAnalyze ? [new BundleAnalyzerPlugin()] : []),
            compiler => {
                compiler.hooks.thisCompilation.tap('IdeAssets', compilation => {
                    if (production) compilation.hooks.processAssets.tap({
                        name: 'StandaloneSizeLimits',
                        stage: webpack.Compilation.PROCESS_ASSETS_STAGE_REPORT
                    }, () => {
                        for (const [name, limit] of standaloneLimits) {
                            const asset = compilation.getAsset(name);
                            if (!asset) continue;
                            const size = asset.source.size() / 1024;
                            if (size > limit) compilation.warnings.push(new Error(
                                `${name} is ${Math.ceil(size)} KiB, above its ${limit} KiB budget`
                            ));
                        }
                    });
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
                                .map(f => `<script defer src="${f}"></script>`).join('\n'));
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
                    options: {transpileOnly: true, compilerOptions: {module: 'preserve'}}
                },
                {
                    test: /\.less$/,
                    use: [
                        production ? MiniCssExtractPlugin.loader : 'style-loader',
                        {
                            loader: 'css-loader',
                            options: {
                                modules: {
                                    namedExport: false,
                                    exportLocalsConvention: 'camel-case',
                                    localIdentName: '[folder]__[local]--[hash:base64:5]'
                                }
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
