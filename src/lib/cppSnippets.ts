export const CPP_MINIMAL_SNIPPET = `#include <iostream>

int main(){
  $0
  return 0;
}`;

export const CPP_ADVANCED_SNIPPET = `#include <cstdlib>
#include <exception>
#include <iostream>
#include <span>
#include <string_view>
#include <vector>

namespace app {

int run(std::span<const std::string_view> args) {
    // Application entry logic goes here
    $0
    return EXIT_SUCCESS;
}

} // namespace app

int main(int argc, char* argv[]) {
    // 1. Optimize stdio if not syncing with C printf/scanf
    std::ios_base::sync_with_stdio(false);
    std::cin.tie(nullptr);

    try {
        // 2. Wrap raw C-style argv into safe, non-owning C++20 views
        std::vector<std::string_view> args;
        args.reserve(static_cast<std::size_t>(argc));
        for (int i = 0; i < argc; ++i) {
            args.emplace_back(argv[i]);
        }

        // 3. Delegate immediately out of global main()
        return app::run(args);

    } catch (const std::exception& e) {
        std::cerr << "[FATAL] Unhandled exception: " << e.what() << '\\n';
        return EXIT_FAILURE;
    } catch (...) {
        std::cerr << "[FATAL] Unknown unhandled exception.\\n";
        return EXIT_FAILURE;
    }
}`;

export interface CppAbbrevMatch {
  trigger: '!' | '!!' | '!!!';
  bangCount: number;
  startColumn: number;
  exact: boolean;
  snippet: string | null;
}

export interface CppCompletionSpec {
  label: '!' | '!!!';
  detail: string;
  documentation: string;
  filterText: string;
  sortText: string;
  preselect: boolean;
  insertText: string;
  startLineNumber: number;
  startColumn: number;
  endLineNumber: number;
  endColumn: number;
}

/**
 * Matches standalone `!`, `!!`, or `!!!` abbreviations at the start of a line
 * (after optional indentation) so operators like `!=` or `!flag` never trigger.
 */
export function matchCppAbbrev(
  lineBeforeCursor: string,
  lineAfterCursor = '',
): CppAbbrevMatch | null {
  if (lineAfterCursor.trim() !== '') return null;
  const matched = /^(\s*)(!{1,3})$/.exec(lineBeforeCursor);
  if (!matched) return null;
  const trigger = matched[2] as '!' | '!!' | '!!!';
  const bangCount = trigger.length;
  const startColumn = matched[1].length + 1;
  if (bangCount === 1) {
    return { trigger, bangCount, startColumn, exact: true, snippet: CPP_MINIMAL_SNIPPET };
  }
  if (bangCount === 3) {
    return { trigger, bangCount, startColumn, exact: true, snippet: CPP_ADVANCED_SNIPPET };
  }
  return { trigger, bangCount, startColumn, exact: false, snippet: null };
}

export function cppCompletionSpecs(
  lineBeforeCursor: string,
  lineNumber: number,
  column: number,
  lineAfterCursor = '',
): CppCompletionSpec[] {
  const match = matchCppAbbrev(lineBeforeCursor, lineAfterCursor);
  if (!match) return [];

  const minimalSpec: CppCompletionSpec = {
    label: '!',
    detail: 'C++ minimal boilerplate (#include <iostream> + main)',
    documentation: CPP_MINIMAL_SNIPPET.replace('$0', ''),
    filterText: '!',
    sortText: '0000',
    preselect: match.bangCount === 1,
    insertText: CPP_MINIMAL_SNIPPET,
    startLineNumber: lineNumber,
    startColumn: match.startColumn,
    endLineNumber: lineNumber,
    endColumn: column,
  };

  const advancedSpec: CppCompletionSpec = {
    label: '!!!',
    detail: 'C++20 application boilerplate (std::span args, fast stdio, try/catch)',
    documentation: CPP_ADVANCED_SNIPPET.replace('$0', ''),
    filterText: match.trigger,
    sortText: match.bangCount >= 2 ? '0000' : '0001',
    preselect: match.bangCount >= 2,
    insertText: CPP_ADVANCED_SNIPPET,
    startLineNumber: lineNumber,
    startColumn: match.startColumn,
    endLineNumber: lineNumber,
    endColumn: column,
  };

  return match.bangCount === 1 ? [minimalSpec, advancedSpec] : [advancedSpec];
}
