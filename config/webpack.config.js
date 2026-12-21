const BundleAnalyzerPlugin =
  require("webpack-bundle-analyzer").BundleAnalyzerPlugin;
const CompressionPlugin = require("compression-webpack-plugin");
const BrotliPlugin = require("brotli-webpack-plugin");
const CopyPlugin = require("copy-webpack-plugin");
const {CleanWebpackPlugin} = require("clean-webpack-plugin");
const HtmlWebpackPlugin = require("html-webpack-plugin");
const path = require("path");
const TerserPlugin = require("terser-webpack-plugin");
const setup = require("./setup");
const browserTargets = require("./babel-browsers");
const MiniCssExtractPlugin = require("mini-css-extract-plugin");
const CssMinimizerPlugin = require("css-minimizer-webpack-plugin");
const CURRENT_WORKING_DIR = process.cwd();
const DEFAULT_PORT = 8080;
const DEFAULT_SERVER_URL = "http://localhost:3030";

/**
 * Dev-only: re-runs setup when organizations/ changes, so the generated files
 * the server and assets need stay up to date.
 */
class OrganizationsWatchPlugin {
  apply(compiler) {
    const organizationsDir = path.resolve(CURRENT_WORKING_DIR, "organizations");
    const organizationsFile = path.join(setup.clientDir, "organizations.json");
    const isInOrganizations = (filePath) => {
      const rel = path.relative(organizationsDir, filePath);
      // "" is the directory itself (new organization); outside starts with "../"
      return (
        rel !== ".." &&
        !rel.startsWith(`..${path.sep}`) &&
        !path.isAbsolute(rel)
      );
    };
    // the shared defaults apply to every organization
    const isConfigSource = (filePath) =>
      isInOrganizations(filePath) || filePath === setup.defaultConfigFile;
    compiler.hooks.watchRun.tap("OrganizationsWatchPlugin", (comp) => {
      const changed = [
        ...(comp.modifiedFiles || []),
        ...(comp.removedFiles || []),
      ];
      if (!changed.some(isConfigSource)) return;
      let errors;
      try {
        ({errors} = setup.writeConfigurations({skipOnError: true}));
      } catch (err) {
        // a throw here would stop webpack from watching
        console.error(
          "[OrganizationsWatchPlugin] could not update generated files:",
          err,
        );
        return;
      }
      if (errors.length) {
        console.warn(
          "[OrganizationsWatchPlugin] organizations/ has errors, generated files were not updated.",
        );
        return;
      }
      // written after the watcher's snapshot: make webpack re-read them
      const generated = [
        setup.clientConfigsDir,
        organizationsFile,
        path.join(setup.clientDir, "assets"),
      ];
      const isGenerated = (p) =>
        generated.some((g) => p === g || p.startsWith(`${g}${path.sep}`));
      const forget = (map) =>
        map && new Map([...map].filter(([p]) => !isGenerated(p)));
      comp.fileTimestamps = forget(comp.fileTimestamps);
      comp.contextTimestamps = forget(comp.contextTimestamps);
      if (comp.inputFileSystem.purge) comp.inputFileSystem.purge(generated);
    });
  }
}

let minimizers = [];

module.exports = (env, argv) => {
  // Use user-specified port; if none was given, fall back to the default
  // If the default port is already in use, webpack will automatically use
  // the next available port
  let clientP = process.env.CLIENT;
  let plugins = [
    new CleanWebpackPlugin(),
    new HtmlWebpackPlugin({
      filename: "index.html",
      custom: setup.getExtraJsScripts(),
      template: path.resolve(CURRENT_WORKING_DIR, "public/index.html"),
    }),
    new CopyPlugin({
      patterns: [
        {
          from: path.resolve(CURRENT_WORKING_DIR, "client/assets"),
          to: path.resolve(CURRENT_WORKING_DIR, "dist/assets"),
        },
        {
          from: path.resolve(CURRENT_WORKING_DIR, "organizations/js/*.js"),
          to: path.resolve(CURRENT_WORKING_DIR, "dist/[name][ext]"),
          context: path.resolve(CURRENT_WORKING_DIR, "organizations/js"),
          noErrorOnMissing: true,
        },
      ],
    }),
    new CompressionPlugin({
      filename: "[path][base].gz",
      test: /\.(js|css|html|svg|json)$/,
      minRatio: 0.9,
    }),
  ];

  // dev only: rebuild when organizations/ changes
  const rules = [];
  if (argv.mode === "development") {
    plugins.push(new OrganizationsWatchPlugin());
    rules.push({
      test: /\.json$/,
      include: [
        path.resolve(CURRENT_WORKING_DIR, "client/configs"),
        path.resolve(CURRENT_WORKING_DIR, "client/organizations.json"),
      ],
      use: [path.resolve(__dirname, "organization-config-loader.js")],
    });
  }

  let cssLoaders = ["style-loader", "css-loader"];

  if (process.env.STATS)
    plugins.push(
      new BundleAnalyzerPlugin({
        analyzerMode: "disabled",
        generateStatsFile: true,
      }),
    );

  if (argv.mode === "production") {
    cssLoaders = [MiniCssExtractPlugin.loader, "css-loader"];
    minimizers = [
      new CssMinimizerPlugin(),
      new TerserPlugin({
        terserOptions: {
          ecma: 5,
          compress: {
            ecma: 5,
          },
          format: {
            ecma: 5,
          },
        },
      }),
    ];
    setup.removeDefaultConfig();
    plugins.push(
      new MiniCssExtractPlugin({
        filename: "[name].[contenthash].css",
        ignoreOrder: true,
      }),
    );
    plugins.push(
      new BrotliPlugin({
        asset: "[path].br[query]",
        test: /\.(js|css|html|svg|json)$/,
        minRatio: 0.7,
      }),
    );
  }

  // The url the server is running on; if none was given, fall back to the default
  let serverUrl;
  if (process.env.SERVER != undefined) {
    serverUrl = `http://localhost:${process.env.SERVER}`;
  } else {
    console.warn(
      `No server url specified. Expecting server to run on ${DEFAULT_SERVER_URL}`,
    );
    serverUrl = DEFAULT_SERVER_URL;
  }

  return {
    target: ["web", "es5"],
    // also watch organization folders linked into organizations/
    ...(argv.mode === "development" && {
      watchOptions: {followSymlinks: true},
    }),
    cache: {
      type: "filesystem",
    },
    context: path.resolve(CURRENT_WORKING_DIR, "client"),
    entry: {
      main: "./index.js",
    },
    output: {
      filename:
        argv.mode === "development" ? "[name].js" : "[name].[contenthash].js",
      chunkFilename: "[name].[contenthash].chunk.js",
      path: path.resolve(CURRENT_WORKING_DIR, "dist"),
      publicPath: "/",
      pathinfo: false,
      environment: {
        arrowFunction: false,
        const: false,
        destructuring: false,
        forOf: false,
        module: false,
      },
    },
    devtool:
      argv.mode === "development" ? "cheap-module-source-map" : "source-map",
    resolve: {
      extensions: ["*", ".js", ".jsx"],
    },
    module: {
      rules: [
        {
          test: /\.(js|jsx)$/,
          exclude: /node_modules/,
          use: ["babel-loader"],
        },
        {
          test: /\.m?jsx?$/,
          include: /node_modules/,
          use: [
            {
              loader: "babel-loader",
              options: {
                configFile: false,
                presets: [
                  [
                    "@babel/preset-env",
                    {targets: browserTargets, modules: false},
                  ],
                ],
              },
            },
          ],
        },
        {
          test: /\.css$/,
          use: cssLoaders,
        },
        {
          test: /\.(eot|svg|ttf|woff|woff2)$/,
          type: "asset",
        },
        ...rules,
      ],
    },
    plugins: plugins,
    devServer: {
      port: clientP,
      static: {
        publicPath: "/",
        directory: path.join(CURRENT_WORKING_DIR, "public"),
        watch: true,
      },
      compress: true,
      client: {
        overlay: {
          errors: true,
          warnings: false,
        },
        progress: true,
      },
      open: false,
      historyApiFallback: true,
      proxy: [{context: ["/api"], target: serverUrl}],
      hot: true,
    },
    optimization: {
      runtimeChunk: "single",
      minimizer: minimizers,
      minimize: true,
      splitChunks: {
        chunks: "all",
        minSize: 30000,
        minChunks: 1,
        maxAsyncRequests: 5,
        maxInitialRequests: 3,
        automaticNameDelimiter: "~",
        name: false,
        cacheGroups: {
          defaultVendors: {
            test: /[\\/]node_modules[\\/]/,
            priority: -10,
          },
          default: {
            minChunks: 2,
            priority: -20,
            reuseExistingChunk: true,
          },
        },
      },
    },
    resolve: {
      fallback: {
        fs: false,
      },
    },
  };
};
