const yaml = require("../yaml");

describe("organization YAML", () => {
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
