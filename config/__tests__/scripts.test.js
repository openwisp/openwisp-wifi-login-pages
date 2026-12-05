/**
 * The ES5 test regenerates configs, so it must not run with the unit tests.
 * The development servers must also share one completed setup.
 */
const {execSync} = require("child_process");
const {scripts} = require("../../package.json");

describe("test and development scripts", () => {
  it.each(["test", "coverage"])("%s excludes browser and ES5 tests", (name) => {
    const tests = execSync(`yarn --silent ${name} --listTests --runInBand`, {
      encoding: "utf8",
    });
    expect(tests).not.toContain("/browser-test/");
    expect(tests).not.toContain("/es5-compliance.test.js");
  });

  it("runs setup once before starting both development servers", () => {
    expect(scripts.start).toBe(
      'yarn setup && concurrently "yarn server-ready" "yarn client-ready"',
    );
    expect(scripts["server-ready"]).not.toContain("yarn setup");
    expect(scripts["client-ready"]).not.toContain("yarn setup");
  });

  it("preserves existing Node options when starting the client", () => {
    expect(scripts["client-ready"]).toMatch(
      /\$\{NODE_OPTIONS:\+ \$NODE_OPTIONS\}/,
    );
  });
});
