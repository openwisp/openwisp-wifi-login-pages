const {execFileSync} = require("child_process");
const fs = require("fs");
const path = require("path");

module.exports = ({rootDir}) => {
  const ttag = path.join(__dirname, "../node_modules/.bin/ttag");
  const source = path.join(rootDir, "i18n/en.po");
  const output = path.join(rootDir, "client/test-translation.json");
  const translation = JSON.parse(
    execFileSync(ttag, ["po2json", source], {encoding: "utf8"}),
  );
  translation.headers = Object.fromEntries(
    Object.entries(translation.headers).map(([key, value]) => [
      key.toLowerCase(),
      value,
    ]),
  );
  const temporary = `${output}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(temporary, `${JSON.stringify(translation, null, 2)}\n`);
    fs.renameSync(temporary, output);
  } finally {
    fs.rmSync(temporary, {force: true});
  }
};

if (require.main === module) {
  module.exports({rootDir: path.join(__dirname, "..")});
}
