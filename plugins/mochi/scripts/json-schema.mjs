// A JSON Schema validator for the keywords that the mochi contract schemas
// use, so that the scripts need no package. validate() throws on a schema
// with any other keyword, so that a keyword is never skipped in silence.
const ANNOTATIONS = new Set(['$schema', '$id', 'title', 'description', '$defs']);
const KEYWORDS = new Set(['type', 'required', 'properties', 'additionalProperties', 'enum', 'const', 'items', 'minItems', 'minLength', 'pattern', '$ref']);

const typeOf = (value) => (value === null ? 'null' : Array.isArray(value) ? 'array' : Number.isInteger(value) ? 'integer' : typeof value);
const fits = (value, type) => typeOf(value) === type || (type === 'number' && typeOf(value) === 'integer');

// Each keyword that the validator does not know, as a path in the schema.
export const unknownKeywords = (schema, path = '#') => {
  if (typeof schema !== 'object' || schema === null) return [];
  const own = Object.keys(schema)
    .filter((key) => !KEYWORDS.has(key) && !ANNOTATIONS.has(key))
    .map((key) => `${path}/${key}`);
  const nested = [
    ...Object.entries(schema.properties ?? {}).map(([key, sub]) => [sub, `${path}/properties/${key}`]),
    ...Object.entries(schema.$defs ?? {}).map(([key, sub]) => [sub, `${path}/$defs/${key}`]),
    [schema.items, `${path}/items`],
    [typeof schema.additionalProperties === 'object' ? schema.additionalProperties : undefined, `${path}/additionalProperties`],
  ];
  return [...own, ...nested.filter(([sub]) => sub).flatMap(([sub, at]) => unknownKeywords(sub, at))];
};

// Each problem of value against schema, as "<path>: <problem>"; none when it is valid.
export const validate = (value, schema, root = schema, path = '$') => {
  if (path === '$') {
    const unknown = unknownKeywords(root);
    if (unknown.length) throw new Error(`the schema has keywords that the validator does not know: ${unknown.join(', ')}`);
  }
  if (schema.$ref) {
    const name = schema.$ref.match(/^#\/\$defs\/([\w-]+)$/)?.[1];
    if (!name || !root.$defs?.[name]) throw new Error(`unsupported $ref ${schema.$ref}`);
    return validate(value, root.$defs[name], root, path);
  }
  const problems = [];
  if (schema.type) {
    const types = [schema.type].flat();
    if (!types.some((type) => fits(value, type))) return [`${path}: must be ${types.join(' or ')}, not ${typeOf(value)}`];
  }
  if ('const' in schema && value !== schema.const) problems.push(`${path}: must be ${JSON.stringify(schema.const)}`);
  if (schema.enum && !schema.enum.includes(value)) problems.push(`${path}: must be one of ${schema.enum.map((item) => JSON.stringify(item)).join(', ')}`);
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) problems.push(`${path}: must not be empty`);
    if (schema.pattern && !new RegExp(schema.pattern, 'u').test(value)) problems.push(`${path}: must match ${schema.pattern}`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) problems.push(`${path}: must have at least ${schema.minItems} item${schema.minItems === 1 ? '' : 's'}`);
    if (schema.items) value.forEach((item, index) => problems.push(...validate(item, schema.items, root, `${path}[${index}]`)));
  }
  if (typeOf(value) === 'object') {
    for (const key of schema.required ?? []) if (!Object.hasOwn(value, key)) problems.push(`${path}: needs "${key}"`);
    for (const [key, item] of Object.entries(value)) {
      const sub = Object.hasOwn(schema.properties ?? {}, key) ? schema.properties[key] : schema.additionalProperties;
      if (sub === false) problems.push(`${path}: has an unknown field "${key}"`);
      else if (typeof sub === 'object') problems.push(...validate(item, sub, root, `${path}.${key}`));
    }
  }
  return problems;
};
