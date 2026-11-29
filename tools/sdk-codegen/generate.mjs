// SPDX-License-Identifier: Apache-2.0

/**
 * Generates the TypeScript API types of @larixy/sdk from a pinned
 * OpenAPI 3.1 document (the one the Larixy API serves at
 * GET /v1/openapi.json).
 *
 * Usage:
 *   node tools/sdk-codegen/generate.mjs [--input <openapi.json>] [--out <dir>]
 *
 * Defaults: input = tools/sdk-codegen/openapi.snapshot.json,
 * out = packages/sdk/src/types. The generated files are committed;
 * re-run this after refreshing the snapshot and commit the diff.
 * The gateway types are NOT generated: they are handwritten in
 * packages/sdk/src/types/gateway.ts.
 */
import {readFileSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '..', '..');

function argValue(flag, fallback) {
	const idx = process.argv.indexOf(flag);
	return idx >= 0 ? process.argv[idx + 1] : fallback;
}

const inputPath = argValue('--input', join(here, 'openapi.snapshot.json'));
const outDir = argValue('--out', join(repoRoot, 'packages', 'sdk', 'src', 'types'));

const doc = JSON.parse(readFileSync(inputPath, 'utf8'));
const schemas = doc.components?.schemas ?? {};

// Snowflake schemas collapse onto the SDK's branded Snowflake type:
// identifiers are always handled as strings (they exceed
// Number.MAX_SAFE_INTEGER), even where the API also accepts a number.
const SNOWFLAKE_SCHEMAS = new Set(['SnowflakeType', 'SnowflakeStringType']);

const IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

// '' inside api.generated.ts (same file), 'Api.' inside
// operations.generated.ts (components are imported as a namespace).
let refPrefix = '';

function refName(ref) {
	const name = ref.replace('#/components/schemas/', '');
	return SNOWFLAKE_SCHEMAS.has(name) ? 'Snowflake' : `${refPrefix}${name}`;
}

function literal(value) {
	if (typeof value === 'string') return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
	if (value === null) return 'null';
	return String(value);
}

function jsdoc(text, indent) {
	if (!text) return '';
	const clean = String(text).replace(/\*\//g, '* /').split('\n').map((line) => line.trim()).filter(Boolean);
	if (clean.length === 0) return '';
	const body = clean.map((line) => `${indent} * ${line}`).join('\n');
	return `${indent}/**\n${body}\n${indent} */\n`;
}

function schemaToType(schema, indent) {
	if (!schema || typeof schema !== 'object') return 'unknown';
	if (schema.$ref) return refName(schema.$ref);
	if (schema.const !== undefined) return literal(schema.const);
	if (Array.isArray(schema.enum)) return schema.enum.map(literal).join(' | ');
	if (Array.isArray(schema.allOf)) {
		const parts = schema.allOf.map((part) => schemaToType(part, indent));
		return parts.length === 1 ? parts[0] : parts.join(' & ');
	}
	const union = schema.anyOf ?? schema.oneOf;
	if (Array.isArray(union)) {
		const parts = union.map((part) => schemaToType(part, indent));
		return parts.join(' | ');
	}
	if (Array.isArray(schema.type)) {
		const parts = schema.type.map((t) => schemaToType({...schema, type: t}, indent));
		return [...new Set(parts)].join(' | ');
	}
	switch (schema.type) {
		case 'string':
			return 'string';
		case 'integer':
		case 'number':
			return 'number';
		case 'boolean':
			return 'boolean';
		case 'null':
			return 'null';
		case 'array': {
			const items = schema.items ? schemaToType(schema.items, indent) : 'unknown';
			return items.includes(' | ') || items.includes(' & ') ? `Array<${items}>` : `${items}[]`;
		}
		case 'object':
			return objectToType(schema, indent);
		default:
			return 'unknown';
	}
}

function objectToType(schema, indent) {
	const props = schema.properties ?? {};
	const names = Object.keys(props);
	const required = new Set(schema.required ?? []);
	if (names.length === 0) {
		if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
			return `Record<string, ${schemaToType(schema.additionalProperties, indent)}>`;
		}
		return 'Record<string, unknown>';
	}
	const inner = `${indent}\t`;
	const lines = names.map((name) => {
		const prop = props[name];
		const doc = jsdoc(prop.description, inner);
		const key = IDENT.test(name) ? name : `'${name}'`;
		const optional = required.has(name) ? '' : '?';
		return `${doc}${inner}${key}${optional}: ${schemaToType(prop, inner)};`;
	});
	// additionalProperties next to named properties is ignored on
	// purpose: the named contract is what SDK users program against,
	// and intersecting Record<string, unknown> would poison it.
	return `{\n${lines.join('\n')}\n${indent}}`;
}

function emitComponent(name, schema) {
	if (SNOWFLAKE_SCHEMAS.has(name)) {
		return `${jsdoc(schema.description, '')}export type ${name} = Snowflake;\n`;
	}
	const doc = jsdoc(schema.description, '');
	const isPlainObject =
		schema.type === 'object' &&
		schema.properties &&
		Object.keys(schema.properties).length > 0 &&
		!schema.allOf &&
		!schema.anyOf &&
		!schema.oneOf;
	if (isPlainObject) {
		return `${doc}export interface ${name} ${objectToType(schema, '')}\n`;
	}
	return `${doc}export type ${name} = ${schemaToType(schema, '')};\n`;
}

function pascalCase(operationId) {
	return operationId
		.split(/[_\-\s]+/)
		.filter(Boolean)
		.map((part) => part.charAt(0).toUpperCase() + part.slice(1))
		.join('');
}

function emitOperation(operationId, operation) {
	const base = pascalCase(operationId);
	const out = [];
	const params = operation.parameters ?? [];
	const byIn = (where) => params.filter((p) => p.in === where && !p.$ref);
	const paramInterface = (suffix, list, forceRequired) => {
		if (list.length === 0) return;
		const lines = list.map((p) => {
			const doc = jsdoc(p.description, '\t');
			const key = IDENT.test(p.name) ? p.name : `'${p.name}'`;
			const optional = forceRequired || p.required ? '' : '?';
			return `${doc}\t${key}${optional}: ${schemaToType(p.schema ?? {}, '\t')};`;
		});
		out.push(`export interface ${base}${suffix} {\n${lines.join('\n')}\n}\n`);
	};
	paramInterface('PathParams', byIn('path'), true);
	paramInterface('QueryParams', byIn('query'), false);

	const body = operation.requestBody?.content ?? {};
	if (body['application/json']?.schema) {
		out.push(`${jsdoc(operation.summary, '')}export type ${base}Request = ${schemaToType(body['application/json'].schema, '')};\n`);
	} else if (body['multipart/form-data']) {
		out.push(`/** Multipart upload; see the uploads guide for the field contract. */\nexport type ${base}Request = FormData;\n`);
	}

	const responses = operation.responses ?? {};
	const successCodes = Object.keys(responses).filter((code) => /^2\d\d$/.test(code)).sort();
	const responseTypes = [];
	for (const code of successCodes) {
		const content = responses[code]?.content ?? {};
		const schema = content['application/json']?.schema;
		if (schema) responseTypes.push(schemaToType(schema, ''));
	}
	if (responseTypes.length > 0) {
		out.push(`export type ${base}Response = ${[...new Set(responseTypes)].join(' | ')};\n`);
	} else if (successCodes.length > 0) {
		out.push(`export type ${base}Response = void;\n`);
	}
	return out;
}

// --- components file ---
const header = `// SPDX-License-Identifier: Apache-2.0

// GENERATED by tools/sdk-codegen from the pinned OpenAPI snapshot.
// Do not edit by hand; refresh the snapshot and re-run the generator.

import type {Snowflake} from './index';
`;

const componentChunks = [header];
for (const [name, schema] of Object.entries(schemas)) {
	componentChunks.push(emitComponent(name, schema));
}
writeFileSync(join(outDir, 'api.generated.ts'), componentChunks.join('\n'));
console.log(`api.generated.ts: ${Object.keys(schemas).length} schemas`);

// --- operations file ---
const opChunks = [
	`// SPDX-License-Identifier: Apache-2.0

// GENERATED by tools/sdk-codegen from the pinned OpenAPI snapshot.
// Do not edit by hand; refresh the snapshot and re-run the generator.

import type * as Api from './api.generated';
import type {Snowflake} from './index';
`,
];
// Operation types reference component schemas through the Api namespace
// only when the schema is a bare $ref; inline shapes are emitted inline.
let opCount = 0;
const operations = [];
for (const [path, item] of Object.entries(doc.paths ?? {})) {
	for (const [method, operation] of Object.entries(item)) {
		if (operation && typeof operation === 'object' && operation.operationId) {
			operations.push({path, method, operation});
		}
	}
}
operations.sort((a, b) => a.operation.operationId.localeCompare(b.operation.operationId));
refPrefix = 'Api.';
for (const {operation} of operations) {
	opChunks.push(...emitOperation(operation.operationId, operation));
	opCount += 1;
}
writeFileSync(join(outDir, 'operations.generated.ts'), opChunks.join('\n'));
console.log(`operations.generated.ts: ${opCount} operations`);
