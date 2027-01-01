// Use this loader for organization configs because js-yaml v5 no longer
// resolves merge keys and timestamps by default and rejects empty variants.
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

const load = (source) => {
  const documents = yaml.loadAll(source, {schema});
  // An empty or comment-only variant inherits the base configuration.
  if (documents.length === 0) return {};
  if (documents.length > 1)
    throw new yaml.YAMLException("Expected a single configuration document");
  return documents[0];
};

module.exports = {load, dump: yaml.dump};
