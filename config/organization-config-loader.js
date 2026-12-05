/**
 * Dev-only loader for client/organizations.json and client/configs/*.json:
 * builds them from organizations/ instead of the generated copies, and
 * depends on it, so any change there rebuilds them.
 */
const fs = require("fs");
const path = require("path");
const setup = require("./setup");

// read organizations/ once per build
const collected = new WeakMap();

module.exports = function organizationConfigLoader(source) {
  // recursive: covers edits and added or removed organizations
  this.addContextDependency(setup.organizationsDir);
  this.addDependency(setup.defaultConfigFile);
  // linked organization folders are only watched if depended on directly
  fs.readdirSync(setup.organizationsDir)
    .map((name) => path.join(setup.organizationsDir, name))
    .filter((dir) => {
      try {
        return (
          fs.lstatSync(dir).isSymbolicLink() && fs.statSync(dir).isDirectory()
        );
      } catch (err) {
        // removed meanwhile, or a broken link
        return false;
      }
    })
    .forEach((dir) => this.addContextDependency(dir));

  // eslint-disable-next-line no-underscore-dangle
  const key = this._compilation || {};
  if (!collected.has(key))
    collected.set(key, {
      ...setup.collectConfigurations({quiet: true}),
      reported: false,
    });
  const run = collected.get(key);
  const {clientConfigs, organizations, errors} = run;
  if (errors.length) {
    // keep the last good output; warn, as an error would stop page reloads
    if (!run.reported) {
      errors.forEach((err) => this.emitWarning(err));
      run.reported = true;
    }
    return source;
  }

  if (this.resourcePath === path.join(setup.clientDir, "organizations.json"))
    return JSON.stringify(organizations, null, 2);
  const slug = path.basename(this.resourcePath, ".json");
  // last match wins, as in the generated files
  const config = clientConfigs.findLast((c) => c.slug === slug);
  return config ? JSON.stringify(config, null, 2) : source;
};
