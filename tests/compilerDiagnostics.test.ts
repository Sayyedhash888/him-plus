import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCompilerDiagnostics } from '../src/lib/compilerDiagnostics.ts';

test('parses g++ error and warning lines with Windows paths and <stdin>', () => {
  const output = [
    '<stdin>: In function \'int main()\':',
    "<stdin>:17:42: error: expected ';' before '}' token",
    'D:\\C++ Programming\\05_string_methods.cpp:12:5: warning: unused variable \'x\' [-Wunused-variable]',
    '<stdin>:17:42: note: suggested alternative',
  ].join('\n');

  const problems = parseCompilerDiagnostics(output, {
    fallbackPath: 'D:/C++ Programming/05_string_methods.cpp',
  });

  assert.deepEqual(problems, [
    {
      path: 'D:/C++ Programming/05_string_methods.cpp',
      line: 17,
      column: 42,
      message: "expected ';' before '}' token",
      severity: 1,
      source: 'g++',
    },
    {
      path: 'D:/C++ Programming/05_string_methods.cpp',
      line: 12,
      column: 5,
      message: "unused variable 'x' [-Wunused-variable]",
      severity: 2,
      source: 'g++',
    },
  ]);
});

test('parses MSVC cl.exe error lines', () => {
  const output =
    "D:\\C++ Programming\\main.cpp(17,42): error C2143: syntax error: missing ';' before '}'";
  const problems = parseCompilerDiagnostics(output);
  assert.deepEqual(problems, [
    {
      path: 'D:/C++ Programming/main.cpp',
      line: 17,
      column: 42,
      message: "syntax error: missing ';' before '}'",
      severity: 1,
      source: 'msvc',
    },
  ]);
});

test('parses Python traceback file and line', () => {
  const output = [
    'Traceback (most recent call last):',
    '  File "D:\\Projects\\app.py", line 9, in <module>',
    '    print(unknown_var)',
    "NameError: name 'unknown_var' is not defined",
  ].join('\n');
  const problems = parseCompilerDiagnostics(output);
  assert.deepEqual(problems, [
    {
      path: 'D:/Projects/app.py',
      line: 9,
      column: 1,
      message: "NameError: name 'unknown_var' is not defined",
      severity: 1,
      source: 'python',
    },
  ]);
});
