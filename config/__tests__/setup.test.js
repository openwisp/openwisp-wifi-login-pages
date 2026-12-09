/**
 * @jest-environment node
 *
 * Each test runs in a throwaway project, as setup.js resolves paths from
 * process.cwd().
 */
const fs = require("fs");
const os = require("os");
const path = require("path");

const originalCwd = process.cwd();
let tmpDir;

const writeFile = (relPath, content) => {
  const filePath = path.join(tmpDir, relPath);
  fs.mkdirSync(path.dirname(filePath), {recursive: true});
  fs.writeFileSync(filePath, content);
};
const readJSON = (relPath) =>
  JSON.parse(fs.readFileSync(path.join(tmpDir, relPath), "utf-8"));
const exists = (relPath) => fs.existsSync(path.join(tmpDir, relPath));

const addOrg = (slug, name = slug) => {
  writeFile(
    `organizations/${slug}/${slug}.yml`,
    `name: "${name}"\nslug: "${slug}"\nclient:\n  title: "${name} title"\n`,
  );
  writeFile(`organizations/${slug}/client_assets/logo.svg`, "<svg/>");
  writeFile(`organizations/${slug}/server_assets/info.md`, "# info");
};

// setup.js writes on load: require it after preparing the project
const loadSetup = () => {
  let setup;
  jest.isolateModules(() => {
    // eslint-disable-next-line global-require
    setup = require("../setup");
  });
  return setup;
};

beforeEach(() => {
  tmpDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "owlp-")));
  ["client", "server", "internals/config"].forEach((dir) =>
    fs.mkdirSync(path.join(tmpDir, dir), {recursive: true}),
  );
  process.chdir(tmpDir);
  jest.spyOn(console, "log").mockImplementation(() => {});
  jest.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  process.chdir(originalCwd);
  fs.rmSync(tmpDir, {recursive: true, force: true});
  jest.restoreAllMocks();
});

describe("writeConfigurations", () => {
  it("generates client configs, server config and assets", () => {
    addOrg("alpha");
    addOrg("beta");
    loadSetup();

    expect(readJSON("client/organizations.json")).toEqual([
      {slug: "alpha"},
      {slug: "beta"},
    ]);
    expect(readJSON("client/configs/alpha.json").title).toBe("alpha title");
    expect(readJSON("server/config.json").map((c) => c.slug)).toEqual([
      "alpha",
      "beta",
    ]);
    expect(exists("client/assets/alpha/logo.svg")).toBe(true);
    expect(exists("server/assets/beta/info.md")).toBe(true);
  });

  it("picks up edits and drops deleted organizations", () => {
    addOrg("alpha");
    addOrg("beta");
    const setup = loadSetup();

    addOrg("alpha", "renamed");
    fs.rmSync(path.join(tmpDir, "organizations/beta"), {recursive: true});
    const {errors} = setup.writeConfigurations();

    expect(errors).toEqual([]);
    expect(readJSON("client/configs/alpha.json").name).toBe("renamed");
    expect(exists("client/configs/beta.json")).toBe(false);
    expect(readJSON("client/organizations.json")).toEqual([{slug: "alpha"}]);
    expect(readJSON("server/config.json").map((c) => c.slug)).toEqual([
      "alpha",
    ]);
    // copied assets are never deleted, as on master
    expect(exists("client/assets/beta/logo.svg")).toBe(true);
  });

  it("only rewrites generated files whose content changes", () => {
    addOrg("alpha");
    addOrg("beta");
    const setup = loadSetup();
    const generated = [
      "client/configs/alpha.json",
      "client/configs/beta.json",
      "client/organizations.json",
      "server/config.json",
    ];
    const past = new Date("2000-01-01");
    generated.forEach((file) =>
      fs.utimesSync(path.join(tmpDir, file), past, past),
    );
    const rewritten = () =>
      generated.filter(
        (file) =>
          fs.statSync(path.join(tmpDir, file)).mtimeMs !== past.getTime(),
      );
    // client-only change
    writeFile(
      "organizations/beta/beta.yml",
      'name: "beta"\nslug: "beta"\nclient:\n  title: "new title"\n',
    );

    setup.writeConfigurations();

    expect(rewritten()).toEqual(["client/configs/beta.json"]);
    expect(readJSON("client/configs/beta.json").title).toBe("new title");
  });

  it("replaces changed generated files atomically", () => {
    addOrg("alpha");
    const setup = loadSetup();
    addOrg("alpha", "renamed");
    const write = jest.spyOn(fs, "writeFileSync");

    setup.writeConfigurations();

    const config = path.join(tmpDir, "client/configs/alpha.json");
    expect(write.mock.calls.map(([file]) => file)).not.toContain(config);
    expect(readJSON("client/configs/alpha.json").name).toBe("renamed");
    expect(fs.readdirSync(path.join(tmpDir, "client/configs"))).toEqual([
      "alpha.json",
    ]);
  });

  it("only copies assets that are new or changed", () => {
    addOrg("alpha");
    const setup = loadSetup();
    const source = path.join(
      tmpDir,
      "organizations/alpha/client_assets/logo.svg",
    );
    const copy = path.join(tmpDir, "client/assets/alpha/logo.svg");
    const past = new Date("2000-01-01");
    fs.utimesSync(copy, past, past);

    setup.writeConfigurations();
    expect(fs.statSync(copy).mtimeMs).toBe(past.getTime());

    // same size and time: only the content differs
    fs.writeFileSync(source, "<SVG/>");
    fs.utimesSync(source, past, past);
    setup.writeConfigurations();
    expect(fs.readFileSync(copy, "utf-8")).toBe("<SVG/>");
  });

  it("ignores hidden files left by editors next to an organization", () => {
    addOrg("alpha");
    // Emacs lock link
    fs.symlinkSync(
      "user@host.1234",
      path.join(tmpDir, "organizations/alpha/.#alpha.yml"),
    );
    // macOS metadata file
    writeFile("organizations/alpha/._alpha.yml", "\u0000\u0005\u0016\u0007");
    const setup = loadSetup();

    expect(setup.writeConfigurations().errors).toEqual([]);
    expect(readJSON("client/organizations.json")).toEqual([{slug: "alpha"}]);
  });

  it("writes nothing with skipOnError when a YAML is invalid", () => {
    addOrg("alpha");
    addOrg("beta");
    const setup = loadSetup();

    writeFile("organizations/beta/beta.yml", "name: [unclosed\n");
    addOrg("alpha", "renamed");
    const {errors} = setup.writeConfigurations({skipOnError: true});

    expect(errors).toHaveLength(1);
    // last good output is kept as it was
    expect(readJSON("client/configs/alpha.json").name).toBe("alpha");
    expect(readJSON("client/organizations.json")).toEqual([
      {slug: "alpha"},
      {slug: "beta"},
    ]);
  });
});

describe("organization-config-loader", () => {
  // load before editing organizations/: loading setup.js rewrites the copies
  const loadLoader = () => {
    let loader;
    jest.isolateModules(() => {
      // eslint-disable-next-line global-require
      loader = require("../organization-config-loader");
    });
    // new build per call
    return (resource) => {
      const context = {
        resourcePath: path.join(tmpDir, resource),
        _compilation: {},
        contextDependencies: [],
        dependencies: [],
        errors: [],
        warnings: [],
        emitError(err) {
          this.errors.push(err);
        },
        emitWarning(err) {
          this.warnings.push(err);
        },
        addContextDependency(dep) {
          this.contextDependencies.push(dep);
        },
        addDependency(dep) {
          this.dependencies.push(dep);
        },
      };
      const output = loader.call(
        context,
        fs.readFileSync(path.join(tmpDir, resource), "utf-8"),
      );
      return {context, output};
    };
  };

  it("builds config content from organizations/, not the generated copy", () => {
    addOrg("alpha");
    const runLoader = loadLoader();
    addOrg("alpha", "fresh");
    // the generated copy on disk is stale
    expect(readJSON("client/configs/alpha.json").name).toBe("alpha");

    const {context, output} = runLoader("client/configs/alpha.json");

    expect(JSON.parse(output).name).toBe("fresh");
    expect(context.contextDependencies).toEqual([
      path.join(tmpDir, "organizations"),
    ]);
    expect(context.dependencies).toEqual([
      path.join(tmpDir, "internals/config/default.yml"),
    ]);
  });

  it("builds organizations.json from organizations/", () => {
    addOrg("alpha");
    const runLoader = loadLoader();
    addOrg("beta");
    // the generated copy on disk is stale
    expect(readJSON("client/organizations.json")).toEqual([{slug: "alpha"}]);

    const {output} = runLoader("client/organizations.json");

    expect(JSON.parse(output)).toEqual([{slug: "alpha"}, {slug: "beta"}]);
  });

  it("keeps the last good output and reports a warning when a YAML is invalid", () => {
    addOrg("alpha");
    addOrg("beta");
    const runLoader = loadLoader();
    addOrg("alpha", "fresh");
    writeFile("organizations/beta/beta.yml", "name: [unclosed\n");

    const logged = jest.spyOn(console, "log").mockImplementation(() => {});
    logged.mockClear();
    const config = runLoader("client/configs/alpha.json");
    const list = runLoader("client/organizations.json");

    // every organization keeps its last good output
    expect(JSON.parse(config.output).name).toBe("alpha");
    expect(JSON.parse(list.output)).toEqual([{slug: "alpha"}, {slug: "beta"}]);
    // a warning: an error would stop page reloads
    expect(config.context.errors).toEqual([]);
    expect(config.context.warnings).toHaveLength(1);
    expect(config.context.warnings[0].name).toBe("YAMLException");
    expect(config.context.warnings[0].message).toContain("beta.yml");
    // not printed again
    expect(logged).not.toHaveBeenCalled();
  });
});

describe("OrganizationsWatchPlugin", () => {
  // the plugin's watchRun handler
  const loadWatchRun = () => {
    writeFile("organizations/js/.keep", "");
    let setup;
    let watchRun;
    jest.isolateModules(() => {
      // eslint-disable-next-line global-require
      setup = require("../setup");
      // eslint-disable-next-line global-require
      const config = require("../webpack.config")({}, {mode: "development"});
      const plugin = config.plugins.find(
        (p) => p.constructor.name === "OrganizationsWatchPlugin",
      );
      plugin.apply({
        hooks: {
          watchRun: {
            tap: (name, fn) => {
              watchRun = fn;
            },
          },
        },
      });
    });
    return {setup, watchRun};
  };
  const compiler = (changed) => ({
    modifiedFiles: new Set(changed.map((p) => path.join(tmpDir, p))),
    removedFiles: new Set(),
    fileTimestamps: new Map(),
    contextTimestamps: new Map(),
    inputFileSystem: {purge: jest.fn()},
  });

  it("regenerates files when the shared defaults change", () => {
    writeFile("internals/config/default.yml", "server:\n  timeout: 1\n");
    addOrg("alpha");
    const {watchRun} = loadWatchRun();
    writeFile("internals/config/default.yml", "server:\n  timeout: 2\n");

    watchRun(compiler(["internals/config/default.yml"]));

    expect(readJSON("server/config.json")[0].timeout).toBe(2);
  });

  it("ignores changes outside the configuration sources", () => {
    addOrg("alpha");
    const {setup, watchRun} = loadWatchRun();
    const write = jest.spyOn(setup, "writeConfigurations");

    watchRun(compiler(["client/app.js"]));

    expect(write).not.toHaveBeenCalled();
  });

  it("does not throw when updating the generated files fails", () => {
    addOrg("alpha");
    const {setup, watchRun} = loadWatchRun();
    const logError = jest.spyOn(console, "error").mockImplementation(() => {});
    jest.spyOn(setup, "writeConfigurations").mockImplementation(() => {
      throw new Error("ENOSPC: no space left on device");
    });

    expect(() =>
      watchRun(compiler(["organizations/alpha/alpha.yml"])),
    ).not.toThrow();
    expect(logError).toHaveBeenCalledWith(
      expect.stringContaining("could not update generated files"),
      expect.objectContaining({message: expect.stringContaining("ENOSPC")}),
    );
  });
});
