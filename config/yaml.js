const yaml = require("js-yaml");

// Keep the extra tags from js-yaml v4 without switching to YAML 1.1 scalars.
const schema = yaml.CORE_SCHEMA.withTags(
  yaml.timestampTag,
  yaml.mergeTag,
  yaml.binaryTag,
  yaml.omapTag,
  yaml.pairsTag,
  yaml.setTag,
);

const load = (source) => yaml.load(source, {schema});

module.exports = {load, dump: yaml.dump};
