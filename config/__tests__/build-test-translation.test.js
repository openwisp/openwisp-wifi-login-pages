/** @jest-environment node */
const fs = require("fs");
const os = require("os");
const path = require("path");
const build = require("../build-test-translation");

it("generates the English test catalog and refreshes it after a PO edit", () => {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "owlp-i18n-"));
  const source = path.join(rootDir, "i18n/en.po");
  const output = path.join(rootDir, "client/test-translation.json");
  try {
    fs.mkdirSync(path.join(rootDir, "i18n"));
    fs.mkdirSync(path.join(rootDir, "client"));
    fs.copyFileSync(path.join(__dirname, "../../i18n/en.po"), source);
    build({rootDir});
    const {charset, headers, translations} = JSON.parse(
      fs.readFileSync(output, "utf8"),
    );
    expect(charset).toBe("utf-8");
    expect(headers).toEqual({
      "content-type": "text/plain; charset=utf-8",
      "plural-forms": "nplurals = 2; plural = (n != 1);",
      language: "en",
      "mime-version": "1.0",
      "content-transfer-encoding": "8bit",
    });
    expect(translations[""].PWD_LBL).toEqual({
      msgid: "PWD_LBL",
      msgstr: ["Password"],
    });
    expect(translations[""].PLEASE_LOGIN).toEqual({
      msgid: "PLEASE_LOGIN",
      msgstr: ["Please log in"],
    });
    const updated = "Sign in to continue";
    const po = fs
      .readFileSync(source, "utf8")
      .replace(
        /(msgid "PLEASE_LOGIN"\r?\nmsgstr )"Please log in"/,
        `$1"${updated}"`,
      );
    fs.writeFileSync(source, po);
    build({rootDir});
    const regenerated = JSON.parse(fs.readFileSync(output, "utf8"));
    expect(regenerated.translations[""].PLEASE_LOGIN.msgstr).toEqual([updated]);
  } finally {
    fs.rmSync(rootDir, {recursive: true, force: true});
  }
});

describe("test catalog generation failures", () => {
  const catalog = '{"translations": {}}\n';
  let rootDir;
  let client;
  let output;

  beforeEach(() => {
    rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "owlp-i18n-"));
    client = path.join(rootDir, "client");
    output = path.join(client, "test-translation.json");
    fs.mkdirSync(client);
    fs.writeFileSync(output, catalog);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    fs.rmSync(rootDir, {recursive: true, force: true});
  });

  it("propagates a PO conversion failure and preserves the existing catalog", () => {
    expect(() => build({rootDir})).toThrow(/Command failed: .*ttag po2json /);
    expect(fs.readFileSync(output, "utf8")).toBe(catalog);
    expect(fs.readdirSync(client)).toEqual([path.basename(output)]);
  });

  it("propagates a rename failure and removes the temporary catalog", () => {
    fs.mkdirSync(path.join(rootDir, "i18n"));
    fs.copyFileSync(
      path.join(__dirname, "../../i18n/en.po"),
      path.join(rootDir, "i18n/en.po"),
    );
    const error = new Error("Could not replace the catalog");
    jest.spyOn(fs, "renameSync").mockImplementationOnce((temporary) => {
      expect(fs.statSync(temporary).size).toBeGreaterThan(0);
      throw error;
    });

    expect(() => build({rootDir})).toThrow(error);
    expect(fs.readFileSync(output, "utf8")).toBe(catalog);
    expect(fs.readdirSync(client)).toEqual([path.basename(output)]);
  });
});
