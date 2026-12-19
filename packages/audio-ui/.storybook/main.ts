// This file has been automatically migrated to valid ESM format by Storybook.
import { createRequire } from "node:module";
import * as path from 'path';
import { join, dirname } from 'path';
import type { StorybookConfig } from '@storybook/react-webpack5';
import type { Configuration as WebpackConfig } from 'webpack';
import webpack from 'webpack';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(new URL(import.meta.url).pathname);

const production = process.env.NODE_ENV === 'production';

/**
 * This function is used to resolve the absolute path of a package.
 * It is needed in projects that use Yarn PnP or are set up within a monorepo.
 */
function getAbsolutePath(value: string) {
    return dirname(require.resolve(join(value, 'package.json')))
}

// The CanvasKit binary must match the version Skia depends on, not the one hoisted to this package
const canvasKitVersion: string = createRequire(
    require.resolve('@shopify/react-native-skia/package.json')
)('canvaskit-wasm/package.json').version

/** @type { import('@storybook/react-webpack5').StorybookConfig } */
const config: StorybookConfig = {
    stories: ['../src/**/*.mdx', '../src/**/*.stories.@(js|jsx|mjs|ts|tsx)'],
    staticDirs: ['../assets/'],
    managerHead: (head) => `
        ${head}
        ${production ? '<base href="/audiolab/expo-audio-ui-storybook/" />' : ''}
    `,
    addons: [
        getAbsolutePath('@storybook/addon-webpack5-compiler-swc'),
        getAbsolutePath('@storybook/addon-links'),
        // getAbsolutePath('@storybook/addon-interactions'),
        // getAbsolutePath('storybook/actions'),
        {
            name: getAbsolutePath("@storybook/addon-react-native-web"),
            options: {
                modulesToTranspile: ['react-native-reanimated', '@gorhom/bottom-sheet'],
                babelPlugins: [
                '@babel/plugin-proposal-export-namespace-from',
                ],
            },
        }
    ],
    framework: {
        name: getAbsolutePath('@storybook/react-webpack5'),
        options: {},
    },
    webpackFinal: async (config: WebpackConfig) => {
        // Fix for canvaskit-wasm trying to import Node.js modules
        config.resolve = {
            ...config.resolve,
            fallback: {
                ...config.resolve?.fallback,
                fs: false,
                path: false,
                async_hooks: false,
            },
            alias: {
                ...config.resolve?.alias,
                // Ensure we're using the same React instance
                'react': path.resolve(__dirname, '../node_modules/react'),
                'react-dom': path.resolve(__dirname, '../node_modules/react-dom'),
                // Add react-native-web alias
                'react-native$': 'react-native-web',
                // React Native 0.87 removed this file, which Skia's web build still imports
                'react-native/Libraries/Image/AssetRegistry': 'react-native-web/dist/modules/AssetRegistry',
            },
        };
        
        // Add DefinePlugin to define Expo environment variables
        config.plugins = config.plugins || [];
        config.plugins.push(
            // expo-font imports node:async_hooks for its server-only context, and webpack rejects node: URIs
            new webpack.NormalModuleReplacementPlugin(/^node:async_hooks$/, (resource) => {
                resource.request = 'async_hooks';
            }),
            new webpack.NormalModuleReplacementPlugin(
                /react-native-skia\/lib\/module\/skia\/Skia\.web\.js$/,
                path.resolve(__dirname, 'skia.web.js')
            ),
            new webpack.DefinePlugin({
                'process.env.EXPO_OS': JSON.stringify('web'),
                'process.env.CANVASKIT_VERSION': JSON.stringify(canvasKitVersion),
                '__DEV__': JSON.stringify(!production),
            })
        );
        
        return config;
    },
}
export default config
