const {execFileSync} = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const yaml = require("../yaml");

describe("organization YAML", () => {
  it.each(["", "  # No overrides\n", "{}"])(
    "keeps the variant and inherits its base settings for %j",
    (source) => {
      const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "wifi-yaml-"));
      try {
        const org = path.join(cwd, "organizations", "default");
        fs.mkdirSync(path.join(org, "client_assets"), {recursive: true});
        fs.mkdirSync(path.join(org, "server_assets"));
        fs.mkdirSync(path.join(cwd, "client"));
        fs.mkdirSync(path.join(cwd, "server"));
        fs.writeFileSync(
          path.join(org, "default.yml"),
          "slug: default\nserver:\n  timeout: 42\n",
        );
        fs.writeFileSync(path.join(org, "variant.yml"), source);
        execFileSync(process.execPath, [require.resolve("../setup")], {cwd});
        const configs = JSON.parse(
          fs.readFileSync(path.join(cwd, "server/config.json"), "utf8"),
        );
        expect(configs).toContainEqual(
          expect.objectContaining({slug: "default-variant", timeout: 42}),
        );
      } finally {
        fs.rmSync(cwd, {recursive: true, force: true});
      }
    },
  );

  it.each(["broken: [", "a: 1\n---\nb: 2"])(
    "rejects invalid input %j",
    (source) => {
      expect(() => yaml.load(source)).toThrow();
    },
  );

  it("inherits settings from a merge key and respects explicit overrides", () => {
    const config = yaml.load(`
defaults: &defaults
  remember_me: true
  title: Default
client:
  <<: *defaults
  title: Guest
`);
    expect(config.client).toEqual({remember_me: true, title: "Guest"});
  });

  it("preserves timestamps without treating yes and no as booleans", () => {
    const config = yaml.load("date: 2026-01-01\nlabels: [yes, no]");
    expect(config.date).toEqual(new Date("2026-01-01T00:00:00Z"));
    expect(config.labels).toEqual(["yes", "no"]);
  });
});
