/* eslint-disable no-restricted-syntax */
/* eslint-disable no-console */
const fs = require("fs");
const fse = require("fs-extra");
const path = require("path");
const yaml = require("js-yaml");
const _ = require("lodash");

const rootDir = process.cwd();
const organizationsDir = path.join(rootDir, "organizations");
const internalConfigDir = path.join(path.join(rootDir, "internals"), "config");
const clientDir = path.join(rootDir, "client");
const serverDir = path.join(rootDir, "server");
const clientConfigsDir = path.join(clientDir, "configs");
const extraJSFilesDir = path.join(organizationsDir, "js");

const defaultConfigFile = path.join(internalConfigDir, "default.yml");

// eslint-disable-next-line consistent-return
const customizer = (objValue, srcValue) => {
  if (_.isArray(objValue) && _.isArray(srcValue)) return srcValue;
};

const merge = (origObj, srcObj) => _.mergeWith(origObj, srcObj, customizer);

const removeNullKeys = (obj) => {
  const object = obj;
  Object.entries(object).forEach(([k, v]) => {
    if (v && typeof v === "object") {
      removeNullKeys(v);
    }
    if ((v && typeof v === "object" && !Object.keys(v).length) || v === null) {
      if (Array.isArray(object)) {
        object.splice(k, 1);
      } else if (!_.isEqual(object[k], {})) {
        delete object[k];
      }
    }
  });
  return object;
};

const removeDefaultConfig = () => {
  const organizationsFile = path.join(clientDir, "organizations.json");
  const config = `${path.join(clientConfigsDir, "default")}.json`;

  if (fs.existsSync(config)) fs.rmSync(config, {recursive: true});

  if (fs.existsSync(organizationsFile)) {
    const organization = JSON.parse(fs.readFileSync(organizationsFile));
    fs.writeFileSync(
      organizationsFile,
      JSON.stringify(
        organization.filter((org) => org.slug !== "default"),
        null,
        2,
      ),
    );
  }

  const serverConfigFile = path.join(serverDir, "config.json");
  if (fs.existsSync(serverConfigFile)) {
    const serverConfig = JSON.parse(fs.readFileSync(serverConfigFile));
    fs.writeFileSync(
      serverConfigFile,
      JSON.stringify(
        serverConfig.filter((org) => org.slug !== "default"),
        null,
        2,
      ),
    );
  }
};

// filename makes YAML errors name the broken file
const loadYaml = (filePath) =>
  yaml.load(fs.readFileSync(filePath, "utf-8"), {filename: filePath});

const getConfig = (filePath) => {
  let defaultConfig = {};
  if (fs.existsSync(defaultConfigFile))
    defaultConfig = removeNullKeys(loadYaml(defaultConfigFile));
  const config = loadYaml(filePath);
  return removeNullKeys(merge(defaultConfig, config));
};

const getModalContent = (
  config,
  modalKey,
  modalName,
  configDirPath,
  warn = console.warn,
) => {
  const content = config.client[modalKey];
  if (content) {
    for (const key of Object.keys(content)) {
      if (
        path.extname(`${configDirPath}/server_assets/${content[key]}`) === ".md"
      ) {
        if (!fs.existsSync(`${configDirPath}/server_assets/${content[key]}`)) {
          content[key] = "";
          warn(
            `no such file or directory '${configDirPath}/server_assets/${content[key]}'. ${modalName} content key '${key}' is set null.`,
          );
        }
      } else {
        warn(
          `'${content[key]}' is not a markdown file. ${modalName} content key '${key}' is set null.`,
        );
        content[key] = "";
      }
    }
  }
  return content;
};

const createConfig = (data, configDirPath, result, radiusSlug = null) => {
  try {
    const config = data;
    // convert markdown to html
    if (config.client && config.client.privacy_policy) {
      config.client.privacy_policy = getModalContent(
        config,
        "privacy_policy",
        "Privacy policy's",
        configDirPath,
        result.warn,
      );
    }
    if (config.client && config.client.terms_and_conditions) {
      config.client.terms_and_conditions = getModalContent(
        config,
        "terms_and_conditions",
        "Terms and conditions",
        configDirPath,
        result.warn,
      );
    }
    // extract client config from object
    const clientConfig = {
      name: config.name,
      slug: config.slug,
      settings: config.settings,
      ...config.client,
    };

    // extract server config from object
    const serverConfig = {
      name: config.name,
      slug: config.slug,
      settings: config.settings,
      ...config.server,
    };

    if (radiusSlug) {
      serverConfig.custom = true;
      serverConfig.radiusSlug = radiusSlug;
    }

    result.clientConfigs.push(clientConfig);
    result.serverConfigs.push(serverConfig);
    result.organizations.push({slug: config.slug});
    result.assetDirs.push({slug: config.slug, configDirPath});
  } catch (err) {
    result.log(err);
    result.errors.push(err);
  }
};

// Copy only new or changed files (by content), so watchers don't rebuild
const isOutdated = (src, dest) => {
  try {
    const source = fs.statSync(src);
    if (source.isDirectory()) return true;
    const copy = fs.statSync(dest);
    return (
      copy.size !== source.size ||
      !fs.readFileSync(src).equals(fs.readFileSync(dest))
    );
  } catch (err) {
    // no copy yet, or an unreadable source (e.g. a broken link): copy it
    return true;
  }
};
const copyOptions = {overwrite: true, filter: isOutdated};

const copyAssets = ({slug, configDirPath}) => {
  try {
    // copy client assets
    fse.copySync(
      path.join(configDirPath, "client_assets"),
      path.resolve(clientDir, "assets", slug),
      copyOptions,
    );
    // copy server assets
    fse.copySync(
      path.join(configDirPath, "server_assets"),
      path.resolve(serverDir, "assets", slug),
      copyOptions,
    );
  } catch (err) {
    console.log(err);
  }
};

// Reads organizations/ without writing anything.
// quiet: return problems without printing them (the loader reports them)
const collectConfigurations = ({quiet = false} = {}) => {
  const silent = () => {};
  const result = {
    clientConfigs: [],
    serverConfigs: [],
    organizations: [],
    assetDirs: [],
    errors: [],
    log: quiet ? silent : console.log,
    warn: quiet ? silent : console.warn,
  };
  // loop through all the config files
  fs.readdirSync(organizationsDir).forEach((file) => {
    const configDirPath = path.join(organizationsDir, file);
    const configPath = path.join(configDirPath, `${file}.yml`);
    if (fs.existsSync(configPath)) {
      // read document, or log exception on error
      try {
        const config = getConfig(configPath);
        createConfig(config, configDirPath, result);
        // variants configurations
        fs.readdirSync(configDirPath).forEach((customFile) => {
          if (
            path.extname(customFile) === ".yml" &&
            customFile !== `${file}.yml` &&
            // skip files left by editors or macOS (".#a.yml", "._a.yml")
            !customFile.startsWith(".")
          ) {
            try {
              const customConfig = removeNullKeys(
                merge(
                  getConfig(configPath),
                  loadYaml(path.join(configDirPath, customFile)),
                ),
              );
              if (config.slug === customConfig.slug) {
                // for same radius organization
                customConfig.slug = `${file}-${path.basename(
                  customFile,
                  path.extname(customFile),
                )}`;
                createConfig(customConfig, configDirPath, result, file);
              } else {
                // for new organization
                createConfig(customConfig, configDirPath, result);
              }
            } catch (error) {
              result.log(error);
              result.errors.push(error);
            }
          }
        });
      } catch (error) {
        result.log(error);
        result.errors.push(error);
      }
    }
  });
  return result;
};

// Skip identical files, so webpack and nodemon don't rebuild or restart
const writeIfChanged = (filePath, content) => {
  try {
    if (fs.readFileSync(filePath, "utf-8") === content) return;
  } catch (err) {
    // missing file
  }
  // rename is atomic: readers never see a partially written file
  const tmp = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, content);
  fs.renameSync(tmp, filePath);
};

// skipOnError (watcher): write nothing while any organization fails to load
const writeConfigurations = ({skipOnError = false} = {}) => {
  const {clientConfigs, serverConfigs, organizations, assetDirs, errors} =
    collectConfigurations();
  if (errors.length && skipOnError) return {errors};

  assetDirs.forEach(copyAssets);

  // write client configs and remove those of deleted organizations
  const configFiles = new Map(
    clientConfigs.map((config) => [
      `${path.join(clientConfigsDir, config.slug)}.json`,
      JSON.stringify(config, null, 2),
    ]),
  );
  fs.mkdirSync(clientConfigsDir, {recursive: true});
  fs.readdirSync(clientConfigsDir)
    .map((file) => path.join(clientConfigsDir, file))
    .filter((file) => !configFiles.has(file))
    .forEach((file) => fs.rmSync(file, {recursive: true, force: true}));
  configFiles.forEach((content, file) => writeIfChanged(file, content));

  // write organizations
  writeIfChanged(
    path.join(clientDir, "organizations.json"),
    JSON.stringify(organizations, null, 2),
  );

  // write server configs
  writeIfChanged(
    path.join(serverDir, "config.json"),
    JSON.stringify(serverConfigs, null, 2),
  );
  return {errors};
};

const getExtraJsScripts = () => {
  let customScript = "";
  fs.readdirSync(extraJSFilesDir).forEach((file) => {
    if (path.extname(file) === ".js")
      customScript += `<script src="/${file}"></script>`;
  });
  return customScript;
};

writeConfigurations();

module.exports = {
  clientDir,
  clientConfigsDir,
  defaultConfigFile,
  organizationsDir,
  collectConfigurations,
  removeDefaultConfig,
  writeConfigurations,
  getExtraJsScripts,
};
