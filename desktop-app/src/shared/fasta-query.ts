export type FastaBooleanTerm = {
  value: string;
  quoted: boolean;
};

export type FastaBooleanQuery = {
  groups: FastaBooleanTerm[][];
};

type Token =
  | { type: "term"; value: string; quoted: boolean }
  | { type: "and" | "or"; delimiter: boolean };

function syntaxError(message: string): never {
  throw new Error(`Invalid FASTA search query: ${message}`);
}

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let index = 0;
  while (index < input.length) {
    const character = input[index]!;
    if (character === "," || character === ";" || character === "\n") {
      tokens.push({ type: "or", delimiter: true });
      index += 1;
      continue;
    }
    if (/\s/.test(character)) {
      index += 1;
      continue;
    }
    if (character === '"') {
      index += 1;
      let value = "";
      let closed = false;
      while (index < input.length) {
        const current = input[index]!;
        if (current === "\\" && input[index + 1] === '"') {
          value += '"';
          index += 2;
          continue;
        }
        if (current === '"') {
          closed = true;
          index += 1;
          break;
        }
        value += current;
        index += 1;
      }
      if (!closed) syntaxError("a quoted phrase is missing its closing quote.");
      const trimmed = value.trim();
      if (!trimmed) syntaxError("quoted phrases cannot be empty.");
      tokens.push({ type: "term", value: trimmed, quoted: true });
      continue;
    }
    const start = index;
    while (index < input.length && !/[\s,;\n"]/.test(input[index]!)) index += 1;
    const value = input.slice(start, index);
    if (/^and$/i.test(value)) tokens.push({ type: "and", delimiter: false });
    else if (/^or$/i.test(value)) tokens.push({ type: "or", delimiter: false });
    else tokens.push({ type: "term", value, quoted: false });
  }
  return tokens;
}

export function parseFastaBooleanQuery(
  input: string,
  sequenceField = false,
): FastaBooleanQuery {
  const tokens = tokenize(input);
  if (!tokens.length) return { groups: [] };
  const groups: FastaBooleanTerm[][] = [];
  let group: FastaBooleanTerm[] = [];
  let expectingTerm = true;
  let previousOperator: { type: "and" | "or"; delimiter: boolean } | undefined;
  for (const token of tokens) {
    if (token.type === "term") {
      const normalized = sequenceField
        ? token.value.replace(/\s+/g, "").toLocaleLowerCase()
        : token.value.toLocaleLowerCase();
      if (sequenceField && !/^[a-z]+$/i.test(normalized))
        throw new Error(
          "Sequence searches may contain amino-acid letters only. Boolean AND/OR and quoted sequences are supported; wildcards are not.",
        );
      group.push({ value: normalized, quoted: token.quoted });
      expectingTerm = false;
      previousOperator = undefined;
      continue;
    }
    if (token.type === "and") {
      if (expectingTerm)
        syntaxError(
          previousOperator
            ? `two operators appear together (${previousOperator.type.toUpperCase()} ${token.type.toUpperCase()}).`
            : "AND cannot appear at the beginning of a query.",
        );
      expectingTerm = true;
      previousOperator = { type: "and", delimiter: false };
      continue;
    }
    if (expectingTerm) {
      if (token.delimiter) continue;
      if (!previousOperator)
        syntaxError("OR cannot appear at the beginning of a query.");
      syntaxError(
        previousOperator.type === "and"
          ? "AND cannot be followed by OR."
          : "two OR operators appear together.",
      );
    }
    if (group.length) groups.push(group);
    group = [];
    expectingTerm = true;
    previousOperator = { type: "or", delimiter: token.delimiter };
  }
  if (expectingTerm && previousOperator && !previousOperator.delimiter)
    syntaxError(
      `${previousOperator.type.toUpperCase()} must be followed by a term.`,
    );
  if (group.length) groups.push(group);
  return { groups };
}

function isPhraseBoundary(character: string | undefined) {
  return character == null || !/[a-z0-9_-]/i.test(character);
}

export function fastaBooleanQueryMatches(
  query: FastaBooleanQuery,
  values: string[],
  sequenceField = false,
) {
  if (!query.groups.length) return true;
  const normalizedValues = values.map((value) => value.toLocaleLowerCase());
  const termMatches = (term: FastaBooleanTerm) =>
    normalizedValues.some((value) => {
      if (!term.quoted || sequenceField) return value.includes(term.value);
      let index = value.indexOf(term.value);
      while (index >= 0) {
        const before = value[index - 1];
        const after = value[index + term.value.length];
        if (isPhraseBoundary(before) && isPhraseBoundary(after)) return true;
        index = value.indexOf(term.value, index + 1);
      }
      return false;
    });
  return query.groups.some((group) => group.every(termMatches));
}
