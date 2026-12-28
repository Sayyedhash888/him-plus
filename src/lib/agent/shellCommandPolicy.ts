/**
 * Conservative, shell-aware command inspection for Auto mode.
 *
 * This is an approval heuristic, not a sandbox. It understands quoting and
 * command separators so harmless strings such as `echo "git push --force"` do
 * not trigger, while commands hidden behind pipes, substitutions, aliases, or
 * PowerShell's EncodedCommand still require review. Constructs that execute
 * opaque code are escalated instead of guessed safe.
 */

export interface ShellCommandAssessment {
  requiresApproval: boolean;
  reason: string;
}

interface Token {
  value: string;
  quoted: boolean;
}

interface Segment {
  tokens: Token[];
  operatorBefore: '|' | ';' | '&' | '';
}

interface ParseResult {
  segments: Segment[];
  error?: string;
}

const SAFE: ShellCommandAssessment = { requiresApproval: false, reason: '' };

function needsApproval(reason: string): ShellCommandAssessment {
  return { requiresApproval: true, reason };
}

/** Split only on operators outside quotes; quoted whitespace stays in one token. */
function parseCommand(command: string): ParseResult {
  const segments: Segment[] = [];
  let tokens: Token[] = [];
  let value = '';
  let quoted = false;
  let tokenStarted = false;
  let quote: '"' | "'" | null = null;
  let operatorBefore: Segment['operatorBefore'] = '';
  let justEndedToken = false;

  const pushToken = () => {
    if (!tokenStarted && !value) return;
    tokens.push({ value, quoted });
    value = '';
    quoted = false;
    tokenStarted = false;
    justEndedToken = false;
  };
  const pushSegment = (operator: Segment['operatorBefore']) => {
    pushToken();
    if (tokens.length > 0) segments.push({ tokens, operatorBefore });
    tokens = [];
    operatorBefore = operator;
  };

  for (let index = 0; index < command.length; index += 1) {
    const char = command[index];
    if (quote) {
      if (char === quote) {
        quote = null;
        justEndedToken = true;
      } else {
        // POSIX backslash escaping inside double quotes. PowerShell's backtick
        // is deliberately not decoded here; opaque escapes are escalated below.
        if (char === '\\' && quote === '"' && index + 1 < command.length) {
          const next = command[index + 1];
          if (next === '"' || next === '\\' || next === '$' || next === '`') {
            value += next;
            index += 1;
            continue;
          }
        }
        value += char;
      }
      tokenStarted = true;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      quoted = true;
      tokenStarted = true;
      justEndedToken = false;
      continue;
    }
    if (/\s/.test(char)) {
      if (char === '\n' || char === '\r') pushSegment(';');
      else pushToken();
      continue;
    }
    if (char === '#' && !tokenStarted) {
      // A comment starts only at a token boundary, not in foo#bar.
      while (index < command.length && command[index] !== '\n') index += 1;
      pushSegment(';');
      continue;
    }
    if (char === ';' || char === '|' || char === '&') {
      const doubled = command[index + 1] === char;
      if (doubled) index += 1;
      pushSegment(char === '|' ? '|' : char === '&' ? '&' : ';');
      continue;
    }
    if (char === '`') return { segments, error: 'backtick execution or escaping is opaque' };
    if (char === '\\' && index + 1 < command.length) {
      value += command[index + 1];
      tokenStarted = true;
      index += 1;
      justEndedToken = false;
      continue;
    }
    // Reject token concatenation tricks that the simple lexer cannot model
    // faithfully (e.g. "rm"-rf) rather than treating them as a benign command.
    if (justEndedToken && !/\s/.test(char)) {
      return { segments, error: 'quoted token concatenation is ambiguous' };
    }
    value += char;
    tokenStarted = true;
    justEndedToken = false;
  }
  if (quote) return { segments, error: 'unbalanced quotes' };
  pushSegment('');
  return { segments };
}

function executable(token: string): string {
  const normalized = token.replaceAll('\\', '/');
  const base = normalized.slice(normalized.lastIndexOf('/') + 1).toLowerCase();
  return base.replace(/\.(exe|com|cmd|bat)$/i, '');
}

function hasOption(tokens: Token[], shortName: string, longName?: string): boolean {
  return tokens.some((token) => {
    const value = token.value.toLowerCase();
    if (longName && (value === longName || value.startsWith(`${longName}=`))) return true;
    if (!shortName || !/^-[a-z]+$/.test(value)) return false;
    return value.slice(1).includes(shortName.toLowerCase());
  });
}

function gitSubcommand(tokens: Token[]): { name: string; args: Token[] } {
  let index = 1;
  while (index < tokens.length) {
    const value = tokens[index].value;
    if (value === '-C' || value === '-c' || value === '--git-dir' || value === '--work-tree') {
      index += 2;
      continue;
    }
    if (
      value.startsWith('--git-dir=') ||
      value.startsWith('--work-tree=') ||
      value === '--no-pager' ||
      value === '--paginate' ||
      value === '--no-replace-objects' ||
      value === '--literal-pathspecs'
    ) {
      index += 1;
      continue;
    }
    break;
  }
  return { name: tokens[index]?.value.toLowerCase() || '', args: tokens.slice(index + 1) };
}

function decodeEncodedPowerShell(tokens: Token[]): string | null | undefined {
  if (!['powershell', 'pwsh'].includes(executable(tokens[0]?.value || ''))) return undefined;
  for (let index = 1; index < tokens.length; index += 1) {
    const option = tokens[index].value.toLowerCase();
    if (!/^-(e|en|enc|enco|encod|encode|encoded|encodedc|encodedco|encodedcom|encodedcomm|encodedcomma|encodedcomman|encodedcommand)$/.test(option)) {
      continue;
    }
    const encoded = tokens[index + 1]?.value;
    if (!encoded || !/^[a-z0-9+/=\s]+$/i.test(encoded)) return null;
    try {
      const compact = encoded.replace(/\s+/g, '');
      const buffer = Buffer.from(compact, 'base64');
      if (buffer.length === 0 || buffer.toString('base64').replace(/=+$/, '') !== compact.replace(/=+$/, '')) {
        return null;
      }
      const utf16 = buffer.toString('utf16le').replace(/\0/g, '');
      // PowerShell EncodedCommand is UTF-16LE. Reject undecodable/binary input
      // instead of allowing an opaque payload through Auto mode.
      if (/^[\x09\x0a\x0d\x20-\x7e\u00a0-\uffff]*$/.test(utf16) && /[a-z]/i.test(utf16)) {
        return utf16;
      }
      const utf8 = buffer.toString('utf8');
      return /^[\x09\x0a\x0d\x20-\x7e\u00a0-\uffff]*$/.test(utf8) ? utf8 : null;
    } catch {
      return null;
    }
  }
  return undefined;
}

function nestedShellCommand(tokens: Token[]): string | null | undefined {
  const exe = executable(tokens[0]?.value || '');
  if (['bash', 'sh', 'zsh', 'dash', 'ksh'].includes(exe)) {
    const index = tokens.findIndex((token) => token.value === '-c');
    if (index >= 0) return tokens[index + 1]?.value || null;
  }
  if (exe === 'cmd') {
    const index = tokens.findIndex((token) => /^\/[ck]$/i.test(token.value));
    if (index >= 0) return tokens.slice(index + 1).map((token) => token.value).join(' ') || null;
  }
  if (['powershell', 'pwsh'].includes(exe)) {
    const index = tokens.findIndex((token) => /^-(c|co|com|comm|comma|comman|command)$/i.test(token.value));
    if (index >= 0) return tokens.slice(index + 1).map((token) => token.value).join(' ') || null;
  }
  return undefined;
}

function expandsOpaqueCode(tokens: Token[]): boolean {
  const exe = executable(tokens[0]?.value || '');
  const options = new Set(tokens.slice(1).map((token) => token.value.toLowerCase()));
  if (['python', 'python3', 'python2'].includes(exe) || /^python\d+(\.\d+)?$/.test(exe)) {
    return options.has('-c');
  }
  if (exe === 'node' || exe === 'nodejs') return options.has('-e') || options.has('--eval');
  if (exe === 'ruby' || exe === 'perl') return options.has('-e');
  if (exe === 'php') return options.has('-r');
  if (exe === 'osascript') return options.has('-e');
  return ['invoke-expression', 'iex'].includes(exe);
}

function inspectGit(tokens: Token[]): ShellCommandAssessment {
  const { name, args } = gitSubcommand(tokens);
  if (name === 'reset' && hasOption(args, '', '--hard')) return needsApproval('git reset --hard');
  if (name === 'clean' && hasOption(args, 'f', '--force')) return needsApproval('git clean --force');
  if (name === 'push') {
    if (
      hasOption(args, 'f', '--force') ||
      args.some((token) => token.value === '--force-with-lease' || token.value === '--force-if-includes') ||
      args.some((token) => /^\+[^-]/.test(token.value))
    ) {
      return needsApproval('forceful git push');
    }
  }
  return SAFE;
}

function inspectSegment(segment: Segment, previous: Segment | null): ShellCommandAssessment {
  const tokens = segment.tokens;
  const exe = executable(tokens[0]?.value || '');
  const values = tokens.map((token) => token.value);
  const lower = values.map((value) => value.toLowerCase());

  if (expandsOpaqueCode(tokens)) return needsApproval(`${exe} executes opaque inline code`);
  if (['rm'].includes(exe)) {
    if (hasOption(tokens.slice(1), 'r', '--recursive') || hasOption(tokens.slice(1), 'f', '--force')) {
      return needsApproval('recursive or forced removal');
    }
    if (tokens.slice(1).some((token) => /\$\{?[a-z_][a-z0-9_]*\}?/i.test(token.value))) {
      return needsApproval('dynamic rm arguments');
    }
  }
  if (['remove-item', 'ri', 'rd', 'rmdir', 'del', 'erase'].includes(exe)) {
    const recursive = tokens.slice(1).some((token) => /^-(r|re|rec|recu|recur|recurs|recurse)$/i.test(token.value));
    const cmdRecursive = tokens.slice(1).some((token) => /^\/s$/i.test(token.value));
    const recursiveInput = segment.operatorBefore === '|' && previous &&
      ['get-childitem', 'gci', 'ls', 'dir'].includes(executable(previous.tokens[0]?.value || '')) &&
      previous.tokens.some((token) => /^-(r|re|rec|recu|recur|recurs|recurse)$/i.test(token.value));
    if (recursive || cmdRecursive || recursiveInput) return needsApproval('recursive removal');
  }
  if (exe === 'find' && tokens.some((token) => token.value === '-delete')) {
    return needsApproval('find -delete');
  }
  if (['format', 'mkfs', 'mke2fs', 'diskpart', 'shutdown', 'reboot', 'stop-computer', 'restart-computer'].includes(exe) || exe.startsWith('mkfs.')) {
    return needsApproval(`system-destructive command: ${exe}`);
  }
  if (exe === 'dd' && tokens.some((token) => /^i?f=|^of=/i.test(token.value))) {
    return needsApproval('raw disk/image copy');
  }
  if (['chmod', 'chown', 'chgrp'].includes(exe)) {
    const recursive = hasOption(tokens.slice(1), 'r', '--recursive');
    const rootTarget = tokens.some((token) => token.value === '/' || /^[a-z]:\\?$/i.test(token.value));
    if (recursive && rootTarget) return needsApproval('recursive permission change on a drive root');
  }
  if (exe === 'git') return inspectGit(tokens);
  if (!['echo', 'printf', 'write-output', 'write-host'].includes(exe)) {
    const joined = tokens.map((token) => token.value).join(' ');
    if (/\bDROP\s+(TABLE|DATABASE|SCHEMA)\b/i.test(joined) || /\bTRUNCATE\s+TABLE\b/i.test(joined)) {
      return needsApproval('destructive SQL');
    }
  }
  if (tokens.some((token) => />\s*\/dev\/sd[a-z]/i.test(token.value) || /^\/dev\/sd[a-z]$/i.test(token.value) && lower.includes('>'))) {
    return needsApproval('raw device overwrite');
  }
  return SAFE;
}

export function assessShellCommand(command: string, depth = 0): ShellCommandAssessment {
  if (depth > 3) return needsApproval('too many nested command layers');
  if (!command.trim()) return SAFE;
  if (command.includes('\0')) return needsApproval('NUL bytes in a shell command');
  if (/\$\(|\$\{[^}]*\$\{/.test(command)) return needsApproval('nested command substitution');
  const parsed = parseCommand(command);
  if (parsed.error) return needsApproval(parsed.error);

  // Expand simple assignments across separators, including ${IFS} whitespace.
  const variables = new Map<string, string>();
  for (const segment of parsed.segments) {
    for (const token of segment.tokens) {
      token.value = token.value.replace(/\$\{?IFS\}?/gi, ' ');
      token.value = token.value.replace(/\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?/g, (whole, name: string) =>
        variables.has(name) ? variables.get(name)! : whole,
      );
    }
    const first = segment.tokens[0]?.value || '';
    const assignment = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(first);
    if (assignment && segment.tokens.length === 1) {
      variables.set(assignment[1], assignment[2]);
      continue;
    }
  }

  // IFS expansion can introduce a new token boundary. Re-parse once after the
  // simple variable pass, then inspect the resulting executable segments.
  const expanded = parsed.segments.map((segment) => ({
    ...segment,
    tokens: segment.tokens.flatMap((token) => {
      if (token.quoted || !token.value.includes(' ')) return [token];
      return token.value.split(/\s+/).filter(Boolean).map((value) => ({ value, quoted: false }));
    }),
  }));

  for (let index = 0; index < expanded.length; index += 1) {
    const segment = expanded[index];
    const tokens = segment.tokens;
    if (tokens.length === 0) continue;
    // Skip leading environment assignments such as FOO=bar npm test.
    while (tokens.length > 1 && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[0].value)) tokens.shift();
    const encoded = decodeEncodedPowerShell(tokens);
    if (encoded === null) return needsApproval('undecodable PowerShell EncodedCommand');
    if (typeof encoded === 'string') {
      const nested = assessShellCommand(encoded, depth + 1);
      if (nested.requiresApproval) return nested;
      continue;
    }
    const nestedCommand = nestedShellCommand(tokens);
    if (nestedCommand === null) return needsApproval('shell invocation without readable command text');
    if (typeof nestedCommand === 'string') {
      const nested = assessShellCommand(nestedCommand, depth + 1);
      if (nested.requiresApproval) return nested;
      continue;
    }
    const result = inspectSegment(segment, index > 0 ? expanded[index - 1] : null);
    if (result.requiresApproval) return result;
  }
  return SAFE;
}
